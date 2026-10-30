import * as Crypto from 'expo-crypto'
import { isAuthRetryableFetchError, type AuthError, type Session } from '@supabase/supabase-js'
import type { AgentClient } from '../agent/client'
import type { ChatHistoryResponse, HistoryResponse } from './chat-types'
import { apiBase } from './api-base'
import { appLifecycle } from './app-lifecycle'
import { supabase } from './supabase'
import { createAgentBinding, type AgentFactory } from './chat/agent-binding'
import { createChatAuth, type AuthSource, type AuthSourceResult } from './chat/auth-coordinator'
import { ChatHttpError } from './chat/direct-http'
import { createChatSocket } from './chat/socket'
import { logger } from './logger'
import { resolveChatTransport } from './chat/transport-config'
import { ChatSession } from './chat/stream/ChatSession'
import type { ChatTransportSession } from './chat/stream/ChatTransportSession'
import type { RunEvent } from './chat/stream/events'
import { ChatTurnError, DirectChatSession } from './chat/stream/DirectChatSession'

let onChatAuthFailed: (() => void) | null = null

export function setChatAuthFailedHandler(handler: (() => void) | null): void {
  onChatAuthFailed = handler
}

type RunListener = (chatId: string, event: RunEvent, runId: string) => void

let onChatRunEvent: RunListener | null = null

export function setChatRunListener(listener: RunListener | null): void {
  onChatRunEvent = listener
}

const chatTransport = resolveChatTransport({
  chatApiUrl: process.env.EXPO_PUBLIC_CHAT_API_URL,
  apiBase: apiBase(),
  isDev: typeof __DEV__ !== 'undefined' && __DEV__,
})
if (chatTransport.kind === 'invalid') logger.error('chat_transport.invalid', { reason: chatTransport.reason })

function fromSupabase(session: Session | null, error: AuthError | null): AuthSourceResult {
  if (session) {
    return {
      kind: 'session',
      session: { userId: session.user.id, accessToken: session.access_token, expiresAt: session.expires_at ?? 0 },
    }
  }
  if (error && isAuthRetryableFetchError(error)) return { kind: 'unavailable' }
  return { kind: 'signed_out' }
}

const supabaseAuthSource: AuthSource = {
  async getSession() {
    const { data, error } = await supabase.auth.getSession()
    return fromSupabase(data.session, error)
  },
  async refreshSession() {
    const { data, error } = await supabase.auth.refreshSession()
    return fromSupabase(data.session, error)
  },
}

const chatAuth = createChatAuth(supabaseAuthSource)

class UnavailableChatSession implements ChatTransportSession {
  readonly isOpen = false
  readonly isClosed = false
  readonly inFlight = false
  readonly confirmedSeq = 0
  send(): Promise<void> {
    return Promise.reject(new ChatTurnError('config', 'Chat is not set up in this build.'))
  }
  abort(): void {}
  close(): void {}
}

function misconfigured(): ChatHttpError {
  return new ChatHttpError(0, 'chat_misconfigured', false)
}

function networkError(): ChatHttpError {
  return new ChatHttpError(0, 'network', true)
}

function statusError(status: number): ChatHttpError {
  return new ChatHttpError(status, `http_${status}`, status >= 500 && status <= 599)
}

async function fetchChat(path: string, init: { method: string; headers: Record<string, string>; body?: string }): Promise<Response> {
  try {
    return await fetch(`${apiBase()}${path}`, init)
  } catch {
    throw networkError()
  }
}

async function chatPost<T>(path: string, body: unknown, token?: string): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`

  const res = await fetchChat(path, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })

  if (res.status === 409) {
    const data: unknown = await res.json().catch(() => ({}))
    throw Object.assign(new ChatHttpError(409, 'version_conflict', false), { data })
  }

  if (!res.ok) throw statusError(res.status)

  return res.json() as Promise<T>
}

async function chatGet<T>(path: string, token: string): Promise<T> {
  const res = await fetchChat(path, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) throw statusError(res.status)
  return res.json() as Promise<T>
}

const sessions = new Map<string, ChatTransportSession>()
const agents = createAgentBinding<AgentClient>()

function sessionKey(userId: string, chatId: string): string {
  return `${userId}::${chatId}`
}

function makeSession(chatId: string, userId: string, authToken?: string | null): ChatTransportSession {
  const onChatIdChange = (oldId: string, newId: string) => {
    const oldKey = sessionKey(userId, oldId)
    const newKey = sessionKey(userId, newId)
    const existing = sessions.get(oldKey)
    if (existing) {
      sessions.delete(oldKey)
      sessions.set(newKey, existing)
    }
  }
  if (chatTransport.kind === 'invalid') return new UnavailableChatSession()
  if (chatTransport.kind === 'direct') {
    return new DirectChatSession({
      origin: chatTransport.origin,
      chatId,
      userId,
      auth: chatAuth,
      createWebSocket: createChatSocket,
      makeTurnId: () => Crypto.randomUUID(),
      fetchResumeSeq: async id => {
        const token = await chatAuth.token(userId)
        if (token.kind !== 'token') throw new Error('no session for the cursor reload')
        const envelope = await chatPost<ChatHistoryResponse>('/chat/get', { chat_id: id, user_id: userId }, token.token)
        return envelope.resume_seq ?? envelope.version
      },
      lifecycle: appLifecycle,
      onAuthFailed: () => { onChatAuthFailed?.() },
      onChatIdChange,
      log: (event, fields) => { logger.info(event, fields) },
      agent: () => agents.current(userId),
      onRunEvent: (id, event, runId) => { onChatRunEvent?.(id, event, runId) },
    })
  }
  return new ChatSession({
    apiBase: apiBase(),
    chatId,
    userId,
    authToken,
    createWebSocket: createChatSocket,
    makeTurnId: () => Crypto.randomUUID(),
    refreshAuthToken: async () => {
      const { data } = await supabase.auth.getSession()
      return data.session?.access_token ?? null
    },
    forceRefreshAuthToken: async () => {
      const { data, error } = await supabase.auth.refreshSession()
      if (error || !data.session) return null
      return data.session.access_token
    },
    onAuthFailed: () => { onChatAuthFailed?.() },
    onChatIdChange,
  })
}

export const chatApi = {
  getSession: (chatId: string, userId: string, authToken?: string | null): ChatTransportSession => {
    const key = sessionKey(userId, chatId)
    const cached = sessions.get(key)
    if (cached && !cached.isClosed) {
      agents.retain(userId, chatId)
      if (cached instanceof ChatSession) cached.setAuthToken(authToken)
      return cached
    }
    if (cached) sessions.delete(key)
    const fresh = makeSession(chatId, userId, authToken)
    sessions.set(key, fresh)
    return fresh
  },

  preconnect: (chatId: string, userId: string, authToken?: string | null, lastSeq = 0): ChatTransportSession => {
    const session = chatApi.getSession(chatId, userId, authToken)
    if (session instanceof ChatSession || session instanceof DirectChatSession) session.preconnect(lastSeq)
    return session
  },

  peekSession: (chatId: string, userId: string): ChatTransportSession | undefined => {
    const session = sessions.get(sessionKey(userId, chatId))
    return session && !session.isClosed ? session : undefined
  },

  closeSession: (chatId: string, userId: string): void => {
    const key = sessionKey(userId, chatId)
    const session = sessions.get(key)
    if (session && agents.closeSession(userId, chatId, session) === 'closed') sessions.delete(key)
  },

  closeAllSessions: (): void => {
    for (const session of sessions.values()) session.close()
    sessions.clear()
  },

  get: async (chat_id: string, user_id: string, _version?: number, token?: string | null): Promise<ChatHistoryResponse> => {
    if (chatTransport.kind === 'invalid') throw misconfigured()
    return chatPost<ChatHistoryResponse>('/chat/get', { chat_id, user_id }, token || undefined)
  },

  history: async (_userId: string, token: string): Promise<HistoryResponse> => {
    if (chatTransport.kind === 'invalid') throw misconfigured()
    return chatGet<HistoryResponse>('/chat/history', token)
  },
}

export function refreshAgentSessions(userId: string): void {
  for (const [key, session] of sessions) {
    if (key.startsWith(sessionKey(userId, '')) && session instanceof DirectChatSession) session.refreshAgent()
  }
}

export const setChatAgentFactory = (factory: AgentFactory<AgentClient> | null): void => agents.setFactory(factory)

export function bindChatAgent(userId: string | null, leaving: boolean): AgentClient | null {
  if (chatTransport.kind !== 'direct') return null
  return agents.bind(userId, leaving, (chatId, owner) => { chatApi.preconnect(chatId, owner) })
}
