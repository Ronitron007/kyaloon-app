import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { router } from 'expo-router'
import { chatInitKey, leavesSignedInAccount } from '../../lib/auth-user'
import * as Crypto from 'expo-crypto'
import { useAuth } from '../../lib/auth-context'
import { chatApi, setChatAuthFailedHandler } from '../../lib/chat-api'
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
  MultipleChoiceQuestionsContent,
  SendMessageOpts,
  ToolUseContent,
} from '../../lib/chat-types'
import type { ChatStreamEvent } from '../../lib/chat/stream/events'
import { decodeChatHistory, type ChatHistoryEnvelope } from '../../lib/chat/history-decode'
import { makeEmptyEntry, reduceEntry } from '../../lib/chat/reduce-entry'
import { PRECONNECT_ENABLED } from '../../lib/preconnect-flag'
import { applyTurnFailure, loadErrorFor, shouldForgetLastChat } from './chat-failure'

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
): Promise<boolean> {
  const error = err as { status?: number; data?: { version?: number | null } }
  if (error?.status !== 409) return false
  try {
    const envelope = await chatApi.get(chatId, userId, error.data?.version ?? 0, token) as unknown as ChatHistoryEnvelope
    const decoded = decodeChatHistory(envelope)
    updateEntry(chatId, entry => ({ ...entry, version: decoded.resumeSeq, messages: decoded.messages }))
    return true
  } catch {
    return false
  }
}

interface ChatContextType {
  chats: Map<string, ChatEntry>
  activeChatId: string | null
  activeEntry: ChatEntry
  conversations: ChatMetadata[]
  isInitialized: boolean
  isHistoryOpen: boolean
  toggleHistory: () => void
  sendMessage: (content: string, opts?: SendMessageOpts) => Promise<void>
  submitToolUse: (content: ToolUseContent) => Promise<{ ok: boolean }>
  submitMcqAnswers: (toolUseId: string, answers: MCQAnswer[]) => Promise<void>
  retryLastTurn: () => Promise<void>
  switchConversation: (chatId: string) => Promise<void>
  createConversation: () => void
  endActiveChat: () => void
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
  const seenAuthId = useRef<string | null | undefined>(undefined)
  const getTokenRef = useRef(getToken)
  getTokenRef.current = getToken
  const chatsRef = useRef(chats)
  chatsRef.current = chats
  const sendGuard = useRef(false)
  const userId = user?.id ?? null

  useEffect(() => { activeChatIdRef.current = activeChatId }, [activeChatId])

  useEffect(() => {
    setChatAuthFailedHandler(() => { router.replace('/sign-in') })
    return () => setChatAuthFailedHandler(null)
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
          const { conversations: next } = await chatApi.history(user.id, token)
          if (!cancelled) setConversations(next)
        } catch {
          // An empty history list still leaves the composer usable.
        }

        const lastId = await readLastActiveChat(user.id)
        if (lastId) {
          try {
            const envelope = await chatApi.get(lastId, user.id, 0, token) as unknown as ChatHistoryEnvelope
            const decoded = decodeChatHistory(envelope)
            const trailingMcq = [...decoded.messages].reverse().find(
              message => typeof message.content !== 'string'
                && (message.content as { tool_type?: string }).tool_type === 'multiple_choice_questions'
                && (message.content as MultipleChoiceQuestionsContent).submitted === undefined,
            )
            if (!cancelled) {
              setEntry(lastId, {
                ...makeEmptyEntry(),
                version: decoded.resumeSeq,
                messages: decoded.messages,
                pendingToolUseId: trailingMcq && typeof trailingMcq.content !== 'string'
                  ? (trailingMcq.content as MultipleChoiceQuestionsContent).tool_use_id
                  : null,
              })
              setActiveChatId(lastId)
            }
          } catch (error: unknown) {
            if (shouldForgetLastChat(error)) await forgetLastActiveChat()
          }
        }
      }

      if (!cancelled) setIsInitialized(true)
    }

    void init()
    return () => { cancelled = true }
  }, [userId, authLoading, setEntry])

  useEffect(() => {
    if (authLoading) return
    const nextId = chatInitKey(user?.id)
    if (seenAuthId.current === undefined) {
      seenAuthId.current = nextId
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
    if (leavesSignedInAccount(previousId, nextId)) void clearAccountDeviceState()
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
    void writeLastActiveChat(user.id, activeChatId)
  }, [user, activeChatId])

  const preconnectActive = useCallback(() => {
    if (!PRECONNECT_ENABLED || authLoading) return
    const userId = currentUserId()
    if (!userId) return
    const chatId = activeChatIdRef.current ?? (draftChatIdRef.current ??= Crypto.randomUUID())
    preconnectUserIdRef.current = userId
    const version = chatsRef.current.get(chatId)?.version ?? 0
    try { chatApi.preconnect(chatId, userId, getTokenRef.current(), version) } catch { /* send() cold-opens */ }
  }, [authLoading, currentUserId])

  useEffect(() => {
    if (!isInitialized) return
    preconnectActive()
  }, [isInitialized, preconnectActive])

  const stampCursor = useCallback((chatId: string, session: { confirmedSeq: number }) => {
    updateEntry(chatId, entry => ({ ...entry, version: Math.max(entry.version, session.confirmedSeq) }))
  }, [updateEntry])

  const runTurn = useCallback(async (
    chatId: string,
    userId: string,
    outboundMessages: ChatMessage[],
    versionAtSend: number,
    uiTurnId: string,
    opts: { emitChatMeta: boolean; category?: string },
  ): Promise<{ chatId: string; ok: boolean }> => {
    let expectedChatId = chatId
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
        updateEntry(expectedChatId, entry => reduceEntry(entry, event, uiTurnId))
      })
      stampCursor(expectedChatId, session)
      return { chatId: expectedChatId, ok: true }
    } catch (err) {
      stampCursor(expectedChatId, session)
      updateEntry(expectedChatId, entry => applyTurnFailure(entry, err, { turnId: uiTurnId, messages: outboundMessages }))
      const resynced = await resyncOn409(err, expectedChatId, userId, getToken(), updateEntry)
      return { chatId: expectedChatId, ok: resynced }
    }
  }, [getToken, stampCursor, updateEntry, user])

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
    const versionAtSend = existing?.version ?? 0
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
  }, [chats, currentUserId, runTurn, updateEntry, user])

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
    const chatId = activeChatId
    if (!chatId) return { ok: false }
    const entry = chats.get(chatId)
    if (!entry || entry.isStreaming) return { ok: false }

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
    const userId = currentUserId()
    if (!userId) return { ok: false }
    const { ok } = await runTurn(chatId, userId, [{ role: 'tool_use', content }], entry.version, uiTurnId, {
      emitChatMeta: false,
    })
    updateEntry(chatId, current => ({
      ...current,
      isStreaming: false,
      messages: current.messages.map(message => message.id === localMsg.id ? { ...message, status: ok ? 'sent' : 'error' } : message),
    }))
    return { ok }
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

  /** Spec 1 section 9: send the failed turn again with the same turn id, so the server can dedupe it. */
  const retryLastTurn = useCallback(async () => {
    const chatId = activeChatId
    const userId = currentUserId()
    if (!chatId || !userId) return
    const entry = chats.get(chatId)
    const retry = entry?.retryTurn
    if (!entry || !retry || entry.isStreaming) return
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
    if (chats.has(chatId)) return

    const userId = currentUserId()
    if (!userId) return
    try {
      const envelope = await chatApi.get(chatId, userId, 0, getToken()) as unknown as ChatHistoryEnvelope
      const decoded = decodeChatHistory(envelope)
      const trailingMcq = [...decoded.messages].reverse().find(
        message => typeof message.content !== 'string'
          && (message.content as { tool_type?: string }).tool_type === 'multiple_choice_questions'
          && (message.content as MultipleChoiceQuestionsContent).submitted === undefined,
      )
      setEntry(chatId, {
        ...makeEmptyEntry(),
        version: decoded.resumeSeq,
        messages: decoded.messages,
        pendingToolUseId: trailingMcq && typeof trailingMcq.content !== 'string'
          ? (trailingMcq.content as MultipleChoiceQuestionsContent).tool_use_id
          : null,
      })
    } catch (error: unknown) {
      setEntry(chatId, { ...makeEmptyEntry(), loadError: loadErrorFor(error) })
    }
  }, [chats, currentUserId, getToken, setEntry, user])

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

  const activeEntry = useMemo(
    () => (activeChatId ? chats.get(activeChatId) ?? makeEmptyEntry() : makeEmptyEntry()),
    [activeChatId, chats],
  )

  const value = useMemo<ChatContextType>(() => ({
    chats,
    activeChatId,
    activeEntry,
    conversations,
    isInitialized,
    isHistoryOpen,
    toggleHistory: () => setIsHistoryOpen(open => !open),
    sendMessage,
    submitToolUse,
    submitMcqAnswers,
    retryLastTurn,
    switchConversation,
    createConversation,
    endActiveChat,
  }), [
    chats,
    activeChatId,
    activeEntry,
    conversations,
    isInitialized,
    isHistoryOpen,
    sendMessage,
    submitToolUse,
    submitMcqAnswers,
    retryLastTurn,
    switchConversation,
    createConversation,
    endActiveChat,
  ])

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>
}
