import * as Crypto from 'expo-crypto'
import type { ChatHistoryResponse, HistoryResponse } from './chat-types'
import { apiBase } from './api-base'
import { supabase } from './supabase'
import { createChatSocket } from './chat/socket'
import { ChatSession } from './chat/stream/ChatSession'
import type { ChatTransportSession } from './chat/stream/ChatTransportSession'

export interface ChatAssociationResponse {
  migrated: number
  chats?: Array<{ old_chat_id: string; new_chat_id: string }>
}

async function chatPost<T>(path: string, body: unknown, token?: string): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`

  const res = await fetch(`${apiBase()}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })

  if (res.status === 409) {
    const data = await res.json().catch(() => ({}))
    throw Object.assign(new Error('Version conflict'), { status: 409, data })
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw Object.assign(new Error(`Chat API error: ${res.status}`), { status: res.status, detail: text })
  }

  return res.json() as Promise<T>
}

async function chatGet<T>(path: string, token: string): Promise<T> {
  const res = await fetch(`${apiBase()}${path}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) throw Object.assign(new Error(`Chat API error: ${res.status}`), { status: res.status })
  return res.json() as Promise<T>
}

const sessions = new Map<string, ChatTransportSession>()

function sessionKey(userId: string, chatId: string): string {
  return `${userId}::${chatId}`
}

function makeSession(chatId: string, userId: string, authToken?: string | null): ChatTransportSession {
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
    onChatIdChange: (oldId, newId) => {
      const oldKey = sessionKey(userId, oldId)
      const newKey = sessionKey(userId, newId)
      const existing = sessions.get(oldKey)
      if (existing) {
        sessions.delete(oldKey)
        sessions.set(newKey, existing)
      }
    },
  })
}

export const chatApi = {
  getSession: (chatId: string, userId: string, authToken?: string | null): ChatTransportSession => {
    const key = sessionKey(userId, chatId)
    const cached = sessions.get(key)
    if (cached && !cached.isClosed) {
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
    if (session instanceof ChatSession) session.preconnect(lastSeq)
    return session
  },

  closeSession: (chatId: string, userId: string): void => {
    const key = sessionKey(userId, chatId)
    const session = sessions.get(key)
    if (session) {
      session.close()
      sessions.delete(key)
    }
  },

  closeAllSessions: (): void => {
    for (const session of sessions.values()) session.close()
    sessions.clear()
  },

  /**
   * POST /chat/get. The web client omits the bearer. This app sends it when a
   * session exists. The route forwards Authorization. Guests have no token.
   * The Worker still trusts user_id on this route; that is a server issue.
   */
  get: (chat_id: string, user_id: string, _version?: number, token?: string | null) =>
    chatPost<ChatHistoryResponse>('/chat/get', { chat_id, user_id }, token || undefined),

  associate: (old_user_id: string, new_user_id: string, token: string) =>
    chatPost<ChatAssociationResponse>('/chat/associate', { old_user_id, new_user_id }, token),

  history: (token: string) =>
    chatGet<HistoryResponse>('/chat/history', token),
}
