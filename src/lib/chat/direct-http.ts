import type { ChatMetadata, HistoryResponse } from '../chat-types'
import type { ChatAuth, ChatTokenResult } from './auth-coordinator'
import type { ChatHistoryMessage } from './history-decode'

/** Spec 1 section 5. Status 0 means that no HTTP response came back. */
export class ChatHttpError extends Error {
  readonly status: number
  readonly code: string
  readonly retryable: boolean
  readonly retryAfterMs: number | null

  constructor(status: number, code: string, retryable: boolean, retryAfterMs: number | null = null) {
    super(`Chat API error: ${status} ${code}`)
    this.name = 'ChatHttpError'
    this.status = status
    this.code = code
    this.retryable = retryable
    this.retryAfterMs = retryAfterMs
  }
}

export interface DirectHistoryEnvelope {
  version: number
  /** All public content at or below this seq is settled (spec 1 section 8). */
  resume_seq: number
  messages: ChatHistoryMessage[]
}

export type AccessCheck =
  | { kind: 'ok' }
  | { kind: 'auth' }
  | { kind: 'unavailable' }
  | { kind: 'throttled'; retryAfterMs: number | null }
  | { kind: 'retry' }

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<Response>

export interface DirectChatHttpDeps {
  origin: string
  auth: ChatAuth
  fetch: FetchLike
  /** Called when no session is left, or a refreshed token is also rejected. The app shows sign-in. */
  onAuthFailed?: () => void
}

export interface DirectChatHttp {
  history(userId: string): Promise<HistoryResponse>
  get(userId: string, chatId: string): Promise<DirectHistoryEnvelope>
  /** Diagnose a failed socket upgrade. Uses the given token. Does not refresh it (spec 1 section 9). */
  access(chatId: string, token: string): Promise<AccessCheck>
}

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504])

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isSeq(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function retryAfterMs(res: Response): number | null {
  const value = res.headers.get('Retry-After')
  return value && /^\d+$/.test(value.trim()) ? Number(value.trim()) * 1000 : null
}

async function readBody(res: Response): Promise<unknown> {
  const text = await res.text().catch(() => '')
  if (text.length === 0) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

async function httpError(res: Response): Promise<ChatHttpError> {
  const body = await readBody(res)
  const envelope = isRecord(body) && isRecord(body.error) ? body.error : null
  const code = typeof envelope?.code === 'string' ? envelope.code : `http_${res.status}`
  const retryable = typeof envelope?.retryable === 'boolean' ? envelope.retryable : RETRYABLE_STATUS.has(res.status)
  return new ChatHttpError(res.status, code, retryable, retryAfterMs(res))
}

function toMetadata(item: unknown): ChatMetadata[] {
  if (!isRecord(item) || typeof item.chat_id !== 'string') return []
  return [{
    chat_id: item.chat_id,
    user_id: typeof item.user_id === 'string' ? item.user_id : '',
    version: typeof item.version === 'number' ? item.version : 0,
    title: typeof item.title === 'string' ? item.title : null,
    created_at: typeof item.created_at === 'string' ? item.created_at : '',
    updated_at: typeof item.updated_at === 'string' ? item.updated_at : '',
  }]
}

function toMessages(value: unknown[]): ChatHistoryMessage[] {
  return value.flatMap(item => {
    if (!isRecord(item) || (item.role !== 'user' && item.role !== 'assistant') || !Array.isArray(item.content)) return []
    const message: ChatHistoryMessage = { role: item.role, content: item.content as ChatHistoryMessage['content'] }
    if (isSeq(item.seq)) message.seq = item.seq
    return [message]
  })
}

export function createDirectChatHttp(deps: DirectChatHttpDeps): DirectChatHttp {
  const requireToken = (result: ChatTokenResult): string => {
    if (result.kind === 'token') return result.token
    if (result.kind === 'signed_out') {
      deps.onAuthFailed?.()
      throw new ChatHttpError(401, 'auth_failed', false)
    }
    if (result.kind === 'wrong_user') throw new ChatHttpError(401, 'wrong_user', false)
    throw new ChatHttpError(0, 'auth_unavailable', true)
  }

  const send = async (method: 'GET' | 'POST', path: string, token: string, body?: unknown): Promise<Response> => {
    const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${token}` }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    try {
      return await deps.fetch(`${deps.origin}${path}`, {
        method,
        headers,
        ...(body !== undefined && { body: JSON.stringify(body) }),
      })
    } catch {
      throw new ChatHttpError(0, 'network_error', true)
    }
  }

  /** One forced refresh after a 401. A second 401 shows sign-in. */
  const call = async (userId: string, method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> => {
    let token = requireToken(await deps.auth.token(userId))
    let res = await send(method, path, token, body)
    if (res.status === 401) {
      token = requireToken(await deps.auth.forceRefresh(userId))
      res = await send(method, path, token, body)
      if (res.status === 401) {
        deps.onAuthFailed?.()
        const error = await httpError(res)
        throw new ChatHttpError(401, error.code, false)
      }
    }
    if (!res.ok) throw await httpError(res)
    const parsed = await readBody(res)
    if (parsed === undefined) throw new ChatHttpError(res.status, 'bad_response', true)
    return parsed
  }

  return {
    async history(userId) {
      const body = await call(userId, 'GET', '/v1/chat/history')
      if (!isRecord(body) || !Array.isArray(body.conversations)) throw new ChatHttpError(200, 'bad_response', true)
      return { conversations: body.conversations.flatMap(toMetadata) }
    },

    async get(userId, chatId) {
      const body = await call(userId, 'POST', '/v1/chat/get', { chat_id: chatId })
      if (!isRecord(body) || !isSeq(body.version) || !isSeq(body.resume_seq) || !Array.isArray(body.messages)) {
        throw new ChatHttpError(200, 'bad_response', true)
      }
      return { version: body.version, resume_seq: body.resume_seq, messages: toMessages(body.messages) }
    },

    async access(chatId, token) {
      let res: Response
      try {
        res = await send('GET', `/v1/chat/access?chat_id=${encodeURIComponent(chatId)}`, token)
      } catch {
        return { kind: 'retry' }
      }
      if (res.ok) return { kind: 'ok' }
      if (res.status === 401) return { kind: 'auth' }
      if (res.status === 403 || res.status === 404) return { kind: 'unavailable' }
      if (res.status === 429) return { kind: 'throttled', retryAfterMs: retryAfterMs(res) }
      return { kind: 'retry' }
    },
  }
}
