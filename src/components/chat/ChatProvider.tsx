import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { router } from 'expo-router'
import { chatInitKey, leavesSignedInAccount } from '../../lib/auth-user'
import * as Crypto from 'expo-crypto'
import { useAuth } from '../../lib/auth-context'
import { bindChatAgent, chatApi, setChatAuthFailedHandler, setChatRunListener } from '../../lib/chat-api'
import type { AgentClient, AgentControls } from '../../agent/client'
import {
  clearAccountDeviceState,
  forgetLastActiveChat,
  readLastActiveChat,
  removeLegacyDeviceProfile,
  writeLastActiveChat,
} from '../../lib/device-store'
import { putProfile } from '../../lib/profile-api'
import type {
  ChatEntry,
  ChatMessage,
  ChatMetadata,
  MCQAnswer,
  SendMessageOpts,
  ToolUseContent,
} from '../../lib/chat-types'
import type { ChatStreamEvent } from '../../lib/chat/stream/events'
import { decodeChatHistory, type ChatHistoryEnvelope } from '../../lib/chat/history-decode'
import { entryFromHistory } from '../../lib/chat/history-entry'
import { makeEmptyEntry, reduceEntry, reduceRunEvent } from '../../lib/chat/reduce-entry'
import { applyIfCurrent, createLoadGenerations } from '../../lib/chat/switch-load'
import { draftKeyFor, putDraft, type ChatDraft } from '../../lib/chat/chat-shell'
import { ChatTurnError } from '../../lib/chat/stream/DirectChatSession'
import { canStop, runningTurnIdOf } from '../../lib/chat/stop-turn'
import { logTurnSettled, takeBusyDraft } from '../../lib/chat/turn-settle'
import { logger } from '../../lib/logger'
import { PRECONNECT_ENABLED } from '../../lib/preconnect-flag'
import { conflictVersion, isVersionConflict, resolveConflict } from '../../lib/chat/resync-409'
import { applyTurnFailure, loadErrorFor, needsReloadBeforeSend, shouldForgetLastChat, shouldLoadOnSwitch } from './chat-failure'

let localIdCounter = 0
function localId() {
  return `local-${Date.now()}-${++localIdCounter}`
}

async function resyncOn409(
  err: unknown,
  chatId: string,
  userId: string,
  token: string | null,
  updateEntry: (chatId: string, mut: (entry: ChatEntry) => ChatEntry) => void,
  turnId: string,
  outboundMessages: ChatMessage[],
): Promise<boolean> {
  if (!isVersionConflict(err)) return false
  try {
    const envelope = await chatApi.get(chatId, userId, conflictVersion(err), token) as unknown as ChatHistoryEnvelope
    const decoded = decodeChatHistory(envelope)
    const decision = resolveConflict([], decoded.messages, turnId, outboundMessages)
    updateEntry(chatId, entry => ({
      ...entry,
      version: decoded.resumeSeq,
      messages: resolveConflict(entry.messages, decoded.messages, turnId, outboundMessages).messages,
      retryTurn: decision.retryTurn,
    }))
    return decision.ok
  } catch {
    return false
  }
}

type ChatAgent = AgentControls & Pick<AgentClient, 'userId'>

interface ChatContextType {
  chats: Map<string, ChatEntry>
  activeChatId: string | null
  activeEntry: ChatEntry
  conversations: ChatMetadata[]
  isInitialized: boolean
  isHistoryOpen: boolean
  setHistoryOpen: (open: boolean) => void
  drafts: ReadonlyMap<string, ChatDraft>
  loadDraft: (key: string) => ChatDraft | undefined
  saveDraft: (key: string, draft: ChatDraft | null) => void
  sendMessage: (content: string, opts?: SendMessageOpts) => Promise<void>
  submitToolUse: (content: ToolUseContent) => Promise<{ ok: boolean }>
  submitMcqAnswers: (toolUseId: string, answers: MCQAnswer[]) => Promise<void>
  retryLastTurn: () => Promise<void>
  stopTurn: () => void
  canStopActive: boolean
  switchConversation: (chatId: string) => Promise<void>
  createConversation: () => void
  endActiveChat: () => void
  agent: ChatAgent | null
}

const ChatContext = createContext<ChatContextType | null>(null)

export function useChatContext() {
  const value = useContext(ChatContext)
  if (!value) throw new Error('useChatContext must be used inside ChatProvider')
  return value
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading, getToken } = useAuth()
  const [chats, setChats] = useState<Map<string, ChatEntry>>(() => new Map())
  const [activeChatId, setActiveChatId] = useState<string | null>(null)
  const activeChatIdRef = useRef<string | null>(null)
  const draftChatIdRef = useRef<string | null>(null)
  const preconnectUserIdRef = useRef<string | null>(null)
  const [conversations, setConversations] = useState<ChatMetadata[]>([])
  const [isInitialized, setIsInitialized] = useState(false)
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const [drafts, setDrafts] = useState<ReadonlyMap<string, ChatDraft>>(() => new Map())
  const [agent, setAgent] = useState<ChatAgent | null>(null)
  const draftsRef = useRef(drafts)
  const seenAuthId = useRef<string | null | undefined>(undefined)
  const getTokenRef = useRef(getToken)
  getTokenRef.current = getToken
  const chatsRef = useRef(chats)
  chatsRef.current = chats
  const loadGenerations = useRef(createLoadGenerations())
  const sendGuard = useRef(false)
  const userId = user?.id ?? null

  useEffect(() => { activeChatIdRef.current = activeChatId }, [activeChatId])

  useEffect(() => {
    setChatAuthFailedHandler(() => { router.replace('/sign-in') })
    return () => setChatAuthFailedHandler(null)
  }, [])

  useEffect(() => {
    setChatRunListener((chatId, event, runId) => { setChats(prev => reduceRunEvent(prev, chatId, event, runId)) })
    return () => setChatRunListener(null)
  }, [])

  useEffect(() => { void removeLegacyDeviceProfile() }, [])

  const currentUserId = useCallback((): string | null => user?.id ?? null, [user?.id])

  const updateEntry = useCallback((chatId: string, mut: (entry: ChatEntry) => ChatEntry) => {
    setChats(prev => {
      const next = new Map(prev)
      next.set(chatId, mut(next.get(chatId) ?? makeEmptyEntry()))
      return next
    })
  }, [])

  const setEntry = useCallback((chatId: string, entry: ChatEntry) => {
    setChats(prev => {
      const next = new Map(prev)
      next.set(chatId, entry)
      return next
    })
  }, [])

  useEffect(() => {
    if (authLoading) return
    let cancelled = false

    const init = async () => {
      if (!user) {
        if (!cancelled) setIsInitialized(true)
        return
      }

      const token = getTokenRef.current()

      if (token) {
        try {
          const loaded: { conversations: unknown } = await chatApi.history(user.id, token)
          if (!cancelled) {
            if (Array.isArray(loaded.conversations)) setConversations(loaded.conversations)
            else {
              setConversations([])
              logger.warn('chat.history_invalid', {})
            }
          }
        } catch {}

        const lastId = await readLastActiveChat(user.id)
        if (lastId && !cancelled) {
          const gen = loadGenerations.current.begin(lastId)
          updateEntry(lastId, entry => ({ ...entry, isLoading: true }))
          const releaseStartupLoad = () => {
            setChats(prev => {
              const next = new Map(prev)
              const current = next.get(lastId)
              if (!current) return prev
              const finished = { ...current, isLoading: false }
              if (finished.messages.length === 0 && finished.version === 0 && !finished.loadError && !finished.chatEnded) next.delete(lastId)
              else next.set(lastId, finished)
              return next
            })
          }
          try {
            const envelope = await chatApi.get(lastId, user.id, 0, token) as unknown as ChatHistoryEnvelope
            const decoded = decodeChatHistory(envelope)
            applyIfCurrent(loadGenerations.current, lastId, gen, () => {
              if (cancelled) {
                releaseStartupLoad()
                return
              }
              setEntry(lastId, { ...entryFromHistory(decoded), isLoading: false })
              setActiveChatId(lastId)
            })
          } catch (error: unknown) {
            applyIfCurrent(loadGenerations.current, lastId, gen, () => {
              releaseStartupLoad()
            })
            if (!cancelled && shouldForgetLastChat(error)) await forgetLastActiveChat()
          } finally {
            loadGenerations.current.end(lastId, gen)
          }
        }
      }

      if (!cancelled) setIsInitialized(true)
    }

    void init()
    return () => { cancelled = true }
  }, [userId, authLoading, setEntry, updateEntry])

  useEffect(() => {
    if (authLoading) return
    const nextId = chatInitKey(user?.id)
    if (seenAuthId.current === undefined) {
      seenAuthId.current = nextId
      setAgent(bindChatAgent(nextId, false))
      return
    }
    if (seenAuthId.current === nextId) return
    const previousId = seenAuthId.current
    seenAuthId.current = nextId
    chatApi.closeAllSessions()
    setChats(new Map())
    setConversations([])
    setActiveChatId(null)
    activeChatIdRef.current = null
    draftChatIdRef.current = null
    preconnectUserIdRef.current = null
    setIsHistoryOpen(false)
    draftsRef.current = new Map()
    setDrafts(draftsRef.current)
    const leaving = leavesSignedInAccount(previousId, nextId)
    setAgent(bindChatAgent(nextId, leaving))
    if (leaving) void clearAccountDeviceState(previousId ?? null)
  }, [user?.id, authLoading])

  useEffect(() => {
    const previous = preconnectUserIdRef.current
    const nextUserId = currentUserId()
    if (previous && previous !== nextUserId) {
      const draftId = draftChatIdRef.current
      if (draftId) chatApi.closeSession(draftId, previous)
      draftChatIdRef.current = null
      preconnectUserIdRef.current = null
    }
  }, [currentUserId, user?.id])

  useEffect(() => {
    if (!user || !activeChatId) return
    if (activeChatIdRef.current !== activeChatId) return
    void writeLastActiveChat(user.id, activeChatId)
  }, [user, activeChatId])

  const preconnectActive = useCallback(() => {
    if (!PRECONNECT_ENABLED || authLoading) return
    const userId = currentUserId()
    if (!userId) return
    const chatId = activeChatIdRef.current ?? (draftChatIdRef.current ??= Crypto.randomUUID())
    preconnectUserIdRef.current = userId
    const version = chatsRef.current.get(chatId)?.version ?? 0
    try { chatApi.preconnect(chatId, userId, getTokenRef.current(), version) } catch {}
  }, [authLoading, currentUserId])

  useEffect(() => {
    if (!isInitialized) return
    preconnectActive()
  }, [isInitialized, preconnectActive])

  const reloadEntry = useCallback(async (chatId: string, userId: string): Promise<ChatEntry | null> => {
    const gen = loadGenerations.current.begin(chatId)
    updateEntry(chatId, entry => ({ ...entry, isLoading: true }))
    try {
      const envelope = await chatApi.get(chatId, userId, 0, getToken()) as unknown as ChatHistoryEnvelope
      const next = { ...entryFromHistory(decodeChatHistory(envelope)), isLoading: false }
      let applied: ChatEntry | null = null
      applyIfCurrent(loadGenerations.current, chatId, gen, () => {
        applied = next
        setEntry(chatId, next)
      })
      return applied
    } catch {
      applyIfCurrent(loadGenerations.current, chatId, gen, () => {
        updateEntry(chatId, entry => ({ ...entry, isLoading: false }))
      })
      return null
    } finally {
      loadGenerations.current.end(chatId, gen)
    }
  }, [getToken, setEntry, updateEntry])

  const stampCursor = useCallback((chatId: string, session: { confirmedSeq: number }) => {
    updateEntry(chatId, entry => ({ ...entry, version: Math.max(entry.version, session.confirmedSeq) }))
  }, [updateEntry])

  const saveDraft = useCallback((key: string, draft: ChatDraft | null) => {
    draftsRef.current = putDraft(draftsRef.current, key, draft)
    setDrafts(draftsRef.current)
  }, [])

  const runTurn = useCallback(async (
    chatId: string,
    userId: string,
    outboundMessages: ChatMessage[],
    versionAtSend: number,
    uiTurnId: string,
    opts: { emitChatMeta: boolean; category?: string },
  ): Promise<{ chatId: string; ok: boolean }> => {
    let expectedChatId = chatId
    let stopped = false
    const session = chatApi.getSession(chatId, userId, getToken())
    try {
      await session.send({
        messages: outboundMessages,
        lastSeq: versionAtSend,
        emitChatMeta: opts.emitChatMeta,
        turnId: uiTurnId,
        ...(opts.category && { category: opts.category }),
      }, (event: ChatStreamEvent) => {
        if (event.type === 'chat_meta') {
          const meta: ChatMetadata = {
            chat_id: event.chat_id,
            user_id: userId,
            version: event.version ?? 0,
            title: event.title ?? null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }
          setConversations(prev => prev.some(item => item.chat_id === event.chat_id) ? prev : [meta, ...prev])
          if (event.chat_id !== expectedChatId) {
            setChats(prev => {
              const next = new Map(prev)
              const old = next.get(expectedChatId)
              if (old) {
                next.set(event.chat_id, old)
                next.delete(expectedChatId)
              }
              return next
            })
            if (activeChatIdRef.current === expectedChatId) {
              setActiveChatId(event.chat_id)
            }
            expectedChatId = event.chat_id
          }
          return
        }
        if (event.type === 'done' && event.stopped === true) stopped = true
        updateEntry(expectedChatId, entry => reduceEntry(entry, event, uiTurnId))
      })
      stampCursor(expectedChatId, session)
      if (stopped) logTurnSettled(logger, { turnId: uiTurnId, stopped: true, busy: false })
      return { chatId: expectedChatId, ok: true }
    } catch (err) {
      stampCursor(expectedChatId, session)
      if (err instanceof ChatTurnError && err.kind === 'busy') {
        const taken = takeBusyDraft(chatsRef.current.get(expectedChatId) ?? makeEmptyEntry(), uiTurnId)
        if (taken) {
          setEntry(expectedChatId, taken.entry)
          saveDraft(draftKeyFor(expectedChatId), { html: taken.draft, text: taken.draft })
        }
        logTurnSettled(logger, { turnId: uiTurnId, stopped: false, busy: true })
        return { chatId: expectedChatId, ok: false }
      }
      updateEntry(expectedChatId, entry => applyTurnFailure(entry, err, { turnId: uiTurnId, messages: outboundMessages }))
      const resynced = await resyncOn409(err, expectedChatId, userId, getToken(), updateEntry, uiTurnId, outboundMessages)
      return { chatId: expectedChatId, ok: resynced }
    }
  }, [getToken, saveDraft, setEntry, stampCursor, updateEntry, user])

  const sendMessageToChat = useCallback(async (
    chatId: string,
    content: string,
    opts: SendMessageOpts | undefined,
    mode: { emitChatMeta: boolean; activate: boolean },
  ) => {
    const userId = currentUserId()
    if (!userId) return
    const existing = chats.get(chatId)
    if (existing?.isStreaming && existing.messages.length > 0) return
    let versionAtSend = existing?.version ?? 0
    if (needsReloadBeforeSend(existing)) {
      const reloaded = await reloadEntry(chatId, userId)
      if (reloaded) versionAtSend = reloaded.version
    }

    const uiTurnId = Crypto.randomUUID()
    const userMsg: ChatMessage = {
      id: localId(),
      role: 'user',
      content,
      mentions: opts?.mentions,
      status: 'sending',
      created_at: new Date().toISOString(),
      turn_id: uiTurnId,
    }
    updateEntry(chatId, entry => ({ ...entry, isStreaming: true, retryTurn: null, messages: [...entry.messages, userMsg] }))
    if (mode.activate) {
      activeChatIdRef.current = chatId
      setActiveChatId(chatId)
    }

    const { chatId: finalChatId, ok } = await runTurn(chatId, userId, [{ role: 'user', content, ...(opts?.mentions && { mentions: opts.mentions }) }], versionAtSend, uiTurnId, {
      emitChatMeta: mode.emitChatMeta,
      category: opts?.category,
    })
    updateEntry(finalChatId, entry => ({
      ...entry,
      isStreaming: false,
      messages: entry.messages.map(message => message.id === userMsg.id ? { ...message, status: ok ? 'sent' : 'error' } : message),
    }))
  }, [chats, currentUserId, reloadEntry, runTurn, updateEntry, user])

  const sendMessage = useCallback(async (content: string, opts?: SendMessageOpts) => {
    const trimmed = content.trim()
    if (!trimmed || sendGuard.current || !user) return
    sendGuard.current = true
    try {
      const isCreating = !activeChatId
      const chatId = activeChatId ?? draftChatIdRef.current ?? Crypto.randomUUID()
      if (isCreating) draftChatIdRef.current = null
      await sendMessageToChat(chatId, trimmed, opts, { emitChatMeta: isCreating, activate: isCreating })
    } finally {
      sendGuard.current = false
    }
  }, [activeChatId, sendMessageToChat, user])

  const submitToolUse = useCallback(async (content: ToolUseContent): Promise<{ ok: boolean }> => {
    if (sendGuard.current) return { ok: false }
    const chatId = activeChatId
    if (!chatId) return { ok: false }
    const entry = chats.get(chatId)
    if (!entry || entry.isStreaming) return { ok: false }
    const userId = currentUserId()
    if (!userId) return { ok: false }
    sendGuard.current = true
    try {
      if (content.tool_type === 'user_profile_form_submission') {
        if (user) {
          const token = getToken()
          if (token) putProfile(token, content.data).catch(() => {})
        }
      }

      const uiTurnId = Crypto.randomUUID()
      const localMsg: ChatMessage = {
        id: localId(),
        role: 'tool_use',
        content,
        status: 'sending',
        created_at: new Date().toISOString(),
        turn_id: uiTurnId,
      }
      updateEntry(chatId, current => ({ ...current, isStreaming: true, retryTurn: null, messages: [...current.messages, localMsg] }))
      const { ok } = await runTurn(chatId, userId, [{ role: 'tool_use', content }], entry.version, uiTurnId, {
        emitChatMeta: false,
      })
      updateEntry(chatId, current => ({
        ...current,
        isStreaming: false,
        messages: current.messages.map(message => message.id === localMsg.id ? { ...message, status: ok ? 'sent' : 'error' } : message),
      }))
      return { ok }
    } finally {
      sendGuard.current = false
    }
  }, [activeChatId, chats, currentUserId, getToken, runTurn, updateEntry, user])

  const submitMcqAnswers = useCallback(async (toolUseId: string, answers: MCQAnswer[]) => {
    const chatId = activeChatId
    if (!chatId) return
    const entry = chats.get(chatId)
    if (!entry || entry.pendingToolUseId !== toolUseId) return

    updateEntry(chatId, current => ({
      ...current,
      messages: current.messages.map(message => {
        const content = message.content
        if (typeof content === 'string' || !('tool_type' in content)) return message
        if (content.tool_type !== 'multiple_choice_questions') return message
        if (content.tool_use_id !== toolUseId) return message
        return { ...message, content: { ...content, submitted: answers } }
      }),
    }))

    const { ok } = await submitToolUse({ tool_type: 'multiple_choice_answers', tool_use_id: toolUseId, answers })
    if (ok) {
      updateEntry(chatId, current => ({
        ...current,
        pendingToolUseId: current.pendingToolUseId === toolUseId ? null : current.pendingToolUseId,
      }))
      return
    }
    updateEntry(chatId, current => ({
      ...current,
      messages: current.messages.map(message => {
        const content = message.content
        if (typeof content === 'string' || !('tool_type' in content)) return message
        if (content.tool_type !== 'multiple_choice_questions' || content.tool_use_id !== toolUseId) return message
        const { submitted: _drop, ...rest } = content
        return { ...message, content: rest }
      }),
    }))
  }, [activeChatId, chats, submitToolUse, updateEntry])

  const retryLastTurn = useCallback(async () => {
    if (sendGuard.current) return
    const chatId = activeChatId
    const userId = currentUserId()
    if (!chatId || !userId) return
    const entry = chats.get(chatId)
    const retry = entry?.retryTurn
    if (!entry || !retry || entry.isStreaming) return
    sendGuard.current = true
    try {
      const isRetried = (message: ChatMessage) => message.turn_id === retry.turnId
        && (message.role === 'user' || message.role === 'tool_use')
      updateEntry(chatId, current => ({
        ...current,
        isStreaming: true,
        retryTurn: null,
        messages: current.messages.map(message => isRetried(message) ? { ...message, status: 'sending' } : message),
      }))
      const { chatId: finalChatId, ok } = await runTurn(chatId, userId, retry.messages, entry.version, retry.turnId, {
        emitChatMeta: false,
      })
      updateEntry(finalChatId, current => ({
        ...current,
        isStreaming: false,
        messages: current.messages.map(message => isRetried(message) ? { ...message, status: ok ? 'sent' : 'error' } : message),
      }))
    } finally {
      sendGuard.current = false
    }
  }, [activeChatId, chats, currentUserId, runTurn, updateEntry])

  const switchConversation = useCallback(async (chatId: string) => {
    if (chatId === activeChatIdRef.current) {
      setIsHistoryOpen(false)
      return
    }
    draftChatIdRef.current = null
    activeChatIdRef.current = chatId
    setActiveChatId(chatId)
    setIsHistoryOpen(false)
    if (!shouldLoadOnSwitch(chats.get(chatId))) return

    const userId = currentUserId()
    if (!userId) return
    const gen = loadGenerations.current.begin(chatId)
    updateEntry(chatId, entry => ({ ...entry, isLoading: true }))
    try {
      const envelope = await chatApi.get(chatId, userId, 0, getToken()) as unknown as ChatHistoryEnvelope
      const next = { ...entryFromHistory(decodeChatHistory(envelope)), isLoading: false }
      applyIfCurrent(loadGenerations.current, chatId, gen, () => {
        setEntry(chatId, next)
      })
    } catch (error: unknown) {
      applyIfCurrent(loadGenerations.current, chatId, gen, () => {
        setEntry(chatId, { ...makeEmptyEntry(), loadError: loadErrorFor(error), isLoading: false })
      })
    } finally {
      loadGenerations.current.end(chatId, gen)
    }
  }, [chats, currentUserId, getToken, setEntry, updateEntry, user])

  const createConversation = useCallback(() => {
    const previousDraft = draftChatIdRef.current
    const previousUser = preconnectUserIdRef.current
    if (previousDraft && previousUser) chatApi.closeSession(previousDraft, previousUser)
    draftChatIdRef.current = null
    activeChatIdRef.current = null
    setActiveChatId(null)
    setIsHistoryOpen(false)
    preconnectActive()
  }, [preconnectActive])

  const endActiveChat = useCallback(() => {
    if (!activeChatId) return
    const userId = currentUserId()
    if (!userId) return
    chatApi.closeSession(activeChatId, userId)
    updateEntry(activeChatId, entry => ({ ...entry, isStreaming: false, pendingToolUseId: null, chatEnded: true }))
  }, [activeChatId, currentUserId, updateEntry])

  const loadDraft = useCallback((key: string) => draftsRef.current.get(key), [])

  const stopTurn = useCallback(() => {
    const userId = currentUserId()
    if (!activeChatId || !userId) return
    const turnId = runningTurnIdOf(chatsRef.current.get(activeChatId) ?? makeEmptyEntry())
    if (!turnId) return
    chatApi.peekSession(activeChatId, userId)?.stop?.(turnId)
  }, [activeChatId, currentUserId])

  const activeEntry = useMemo(
    () => (activeChatId ? chats.get(activeChatId) ?? makeEmptyEntry() : makeEmptyEntry()),
    [activeChatId, chats],
  )

  const canStopActive = useMemo(() => {
    if (!activeChatId || !userId || runningTurnIdOf(activeEntry) === null) return false
    return canStop(activeEntry, chatApi.peekSession(activeChatId, userId))
  }, [activeChatId, activeEntry, userId])

  const value = useMemo<ChatContextType>(() => ({
    chats,
    activeChatId,
    activeEntry,
    conversations,
    isInitialized,
    isHistoryOpen,
    setHistoryOpen: setIsHistoryOpen,
    drafts,
    loadDraft,
    saveDraft,
    sendMessage,
    submitToolUse,
    submitMcqAnswers,
    retryLastTurn,
    stopTurn,
    canStopActive,
    switchConversation,
    createConversation,
    endActiveChat,
    agent,
  }), [
    chats,
    activeChatId,
    activeEntry,
    conversations,
    isInitialized,
    isHistoryOpen,
    drafts,
    loadDraft,
    saveDraft,
    sendMessage,
    submitToolUse,
    submitMcqAnswers,
    retryLastTurn,
    stopTurn,
    canStopActive,
    switchConversation,
    createConversation,
    endActiveChat,
    agent,
  ])

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>
}
