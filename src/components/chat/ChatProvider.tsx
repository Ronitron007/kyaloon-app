import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { chatInitKey } from '../../lib/auth-user'
import * as Crypto from 'expo-crypto'
import { useAuth } from '../../lib/auth-context'
import { chatApi } from '../../lib/chat-api'
import { resolveChatUserId } from '../../lib/guest-id'
import {
  clearGuestUserId,
  getGuestUserId,
  hydrateGuestId,
  GUEST_LAST_ACTIVE_KEY,
  LAST_ACTIVE_KEY,
  readChatReturnIntent,
  readLocalProfile,
  readStored,
  removeStored,
  writeChatReturnIntent,
  writeLocalProfile,
  writeStored,
} from '../../lib/device-store'
import { getProfile, putProfile } from '../../lib/profile-api'
import type {
  ChatEntry,
  ChatMessage,
  ChatMetadata,
  MCQAnswer,
  MultipleChoiceQuestionsContent,
  SendMessageOpts,
  ToolUseContent,
  UserProfile,
} from '../../lib/chat-types'
import type { ChatStreamEvent } from '../../lib/chat/stream/events'
import { decodeChatHistory, type ChatHistoryEnvelope } from '../../lib/chat/history-decode'
import { makeEmptyEntry, reduceEntry } from '../../lib/chat/reduce-entry'
import { PRECONNECT_ENABLED } from '../../lib/preconnect-flag'

let localIdCounter = 0
function localId() {
  return `local-${Date.now()}-${++localIdCounter}`
}

function findAssociatedChatId(
  response: { chats?: Array<{ old_chat_id: string; new_chat_id: string }> },
  oldChatId: string | null,
): string | null {
  if (!oldChatId) return null
  return response.chats?.find(chat => chat.old_chat_id === oldChatId)?.new_chat_id ?? null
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
    updateEntry(chatId, entry => ({ ...entry, version: decoded.version, messages: decoded.messages }))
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
  isGuest: boolean
  isHistoryOpen: boolean
  toggleHistory: () => void
  sendMessage: (content: string, opts?: SendMessageOpts) => Promise<void>
  submitToolUse: (content: ToolUseContent) => Promise<{ ok: boolean }>
  submitMcqAnswers: (toolUseId: string, answers: MCQAnswer[]) => Promise<void>
  switchConversation: (chatId: string) => Promise<void>
  createConversation: () => void
  endActiveChat: () => void
  preserveChatReturnAfterSignIn: () => void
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
  const isGuest = !user
  const seenAuthId = useRef<string | null | undefined>(undefined)
  const getTokenRef = useRef(getToken)
  getTokenRef.current = getToken
  const chatsRef = useRef(chats)
  chatsRef.current = chats
  const sendGuard = useRef(false)
  const userId = user?.id ?? null

  useEffect(() => { activeChatIdRef.current = activeChatId }, [activeChatId])

  const currentUserId = useCallback(() => {
    return resolveChatUserId(user?.id, getGuestUserId())
  }, [user?.id])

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
      await hydrateGuestId()
      if (cancelled) return
      if (!user) {
        setIsInitialized(true)
        return
      }

      const token = getTokenRef.current()
      const guestId = await readStored('guest_user_id')
      const guestLastActiveId = await readStored(GUEST_LAST_ACTIVE_KEY)
      const returnIntent = await readChatReturnIntent()
      let adoptedActiveChatId: string | null = null

      if (guestId && token) {
        try {
          const association = await chatApi.associate(guestId, user.id, token)
          adoptedActiveChatId = findAssociatedChatId(association, returnIntent?.guestChatId ?? guestLastActiveId)
          await clearGuestUserId()
          await removeStored(GUEST_LAST_ACTIVE_KEY)
          await removeStored('kyaloon_chat_return_intent')
          if (adoptedActiveChatId) await writeStored(LAST_ACTIVE_KEY, adoptedActiveChatId)
        } catch {
          // Association is best-effort. History still loads for the signed-in id.
        }
      }

      if (token) {
        try {
          const server = await getProfile(token)
          const local = await readLocalProfile()
          if (server.profile && server.updated_at) {
            if (!local || server.updated_at >= local.updated_at) await writeLocalProfile(server.profile)
            else putProfile(token, local.data).catch(() => {})
          } else if (local) {
            putProfile(token, local.data).catch(() => {})
          }
        } catch {
          // Profile is not required to open chat.
        }

        try {
          const { conversations: next } = await chatApi.history(token)
          if (!cancelled) setConversations(next)
        } catch {
          // An empty history list still leaves the composer usable.
        }

        const lastId = adoptedActiveChatId ?? await readStored(LAST_ACTIVE_KEY)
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
                version: decoded.version,
                messages: decoded.messages,
                pendingToolUseId: trailingMcq && typeof trailingMcq.content !== 'string'
                  ? (trailingMcq.content as MultipleChoiceQuestionsContent).tool_use_id
                  : null,
              })
              setActiveChatId(lastId)
            }
          } catch {
            await removeStored(LAST_ACTIVE_KEY)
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
    seenAuthId.current = nextId
    chatApi.closeAllSessions()
    setChats(new Map())
    setConversations([])
    setActiveChatId(null)
    activeChatIdRef.current = null
    draftChatIdRef.current = null
    preconnectUserIdRef.current = null
    setIsHistoryOpen(false)
    if (!nextId) void removeStored(LAST_ACTIVE_KEY)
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
    void writeStored(LAST_ACTIVE_KEY, activeChatId)
  }, [user, activeChatId])

  const preconnectActive = useCallback(() => {
    if (!PRECONNECT_ENABLED || authLoading) return
    const userId = currentUserId()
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
    opts: { emitChatMeta: boolean; userContext?: UserProfile; category?: string },
  ): Promise<{ chatId: string; ok: boolean }> => {
    let expectedChatId = chatId
    const session = chatApi.getSession(chatId, userId, getToken())
    try {
      await session.send({
        messages: outboundMessages,
        lastSeq: versionAtSend,
        emitChatMeta: opts.emitChatMeta,
        ...(opts.userContext && { user_context: opts.userContext }),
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
              if (!user) void writeStored(GUEST_LAST_ACTIVE_KEY, event.chat_id)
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
    updateEntry(chatId, entry => ({ ...entry, isStreaming: true, messages: [...entry.messages, userMsg] }))
    if (mode.activate) {
      activeChatIdRef.current = chatId
      setActiveChatId(chatId)
      if (!user) void writeStored(GUEST_LAST_ACTIVE_KEY, chatId)
    }

    const userId = currentUserId()
    const localProfile = !user ? await readLocalProfile() : null
    const { chatId: finalChatId, ok } = await runTurn(chatId, userId, [{ role: 'user', content, ...(opts?.mentions && { mentions: opts.mentions }) }], versionAtSend, uiTurnId, {
      emitChatMeta: mode.emitChatMeta,
      userContext: localProfile?.data,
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
    if (!trimmed || sendGuard.current) return
    sendGuard.current = true
    try {
      const isCreating = !activeChatId
      const chatId = activeChatId ?? draftChatIdRef.current ?? Crypto.randomUUID()
      if (isCreating) draftChatIdRef.current = null
      await sendMessageToChat(chatId, trimmed, opts, { emitChatMeta: isCreating, activate: isCreating })
    } finally {
      sendGuard.current = false
    }
  }, [activeChatId, sendMessageToChat])

  const submitToolUse = useCallback(async (content: ToolUseContent): Promise<{ ok: boolean }> => {
    const chatId = activeChatId
    if (!chatId) return { ok: false }
    const entry = chats.get(chatId)
    if (!entry || entry.isStreaming) return { ok: false }

    if (content.tool_type === 'user_profile_form_submission') {
      await writeLocalProfile(content.data)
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
    updateEntry(chatId, current => ({ ...current, isStreaming: true, messages: [...current.messages, localMsg] }))
    const localProfile = !user ? await readLocalProfile() : null
    const { ok } = await runTurn(chatId, currentUserId(), [{ role: 'tool_use', content }], entry.version, uiTurnId, {
      emitChatMeta: false,
      userContext: localProfile?.data,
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

  const switchConversation = useCallback(async (chatId: string) => {
    if (chatId === activeChatIdRef.current) {
      setIsHistoryOpen(false)
      return
    }
    draftChatIdRef.current = null
    activeChatIdRef.current = chatId
    setActiveChatId(chatId)
    if (!user) void writeStored(GUEST_LAST_ACTIVE_KEY, chatId)
    setIsHistoryOpen(false)
    if (chats.has(chatId)) return

    const userId = currentUserId()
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
        version: decoded.version,
        messages: decoded.messages,
        pendingToolUseId: trailingMcq && typeof trailingMcq.content !== 'string'
          ? (trailingMcq.content as MultipleChoiceQuestionsContent).tool_use_id
          : null,
      })
    } catch (error: unknown) {
      const status = (error as { status?: number }).status
      setEntry(chatId, { ...makeEmptyEntry(), loadError: status === 403 ? 'forbidden' : 'not_found' })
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
    void removeStored(GUEST_LAST_ACTIVE_KEY)
    preconnectActive()
  }, [preconnectActive])

  const endActiveChat = useCallback(() => {
    if (!activeChatId) return
    chatApi.closeSession(activeChatId, currentUserId())
    updateEntry(activeChatId, entry => ({ ...entry, isStreaming: false, pendingToolUseId: null, chatEnded: true }))
  }, [activeChatId, currentUserId, updateEntry])

  const preserveChatReturnAfterSignIn = useCallback(() => {
    if (user) return
    const chatId = activeChatIdRef.current
    if (!chatId) return
    void writeStored(GUEST_LAST_ACTIVE_KEY, chatId)
    void writeChatReturnIntent(chatId)
  }, [user])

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
    isGuest,
    isHistoryOpen,
    toggleHistory: () => setIsHistoryOpen(open => !open),
    sendMessage,
    submitToolUse,
    submitMcqAnswers,
    switchConversation,
    createConversation,
    endActiveChat,
    preserveChatReturnAfterSignIn,
  }), [
    chats,
    activeChatId,
    activeEntry,
    conversations,
    isInitialized,
    isGuest,
    isHistoryOpen,
    sendMessage,
    submitToolUse,
    submitMcqAnswers,
    switchConversation,
    createConversation,
    endActiveChat,
    preserveChatReturnAfterSignIn,
  ])

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>
}
