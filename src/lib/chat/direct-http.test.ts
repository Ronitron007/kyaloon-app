import { describe, expect, it, vi } from 'vitest'
import type { ChatAuth, ChatTokenResult } from './auth-coordinator'
import { ChatHttpError, createDirectChatHttp, type FetchLike } from './direct-http'

const ORIGIN = 'https://chat.example.com'
const CHAT = '11111111-1111-4111-8111-111111111111'

interface Call { url: string; method: string; headers: Record<string, string>; body?: string }

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}

function setup(responses: Array<Response | Error>, tokens: ChatTokenResult[] = [{ kind: 'token', token: 'jwt-1', expiresAt: 0 }]) {
  const calls: Call[] = []
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, ...init })
    const next = responses.shift()
    if (!next) throw new Error('no response left')
    if (next instanceof Error) throw next
    return next
  }
  const token = vi.fn(async () => tokens[0] ?? { kind: 'signed_out' as const })
  const forceRefresh = vi.fn(async (): Promise<ChatTokenResult> => ({ kind: 'token', token: 'jwt-2', expiresAt: 0 }))
  const auth: ChatAuth = { token, forceRefresh }
  const onAuthFailed = vi.fn()
  const http = createDirectChatHttp({ origin: ORIGIN, auth, fetch, onAuthFailed })
  return { http, calls, token, forceRefresh, onAuthFailed }
}

async function failure(promise: Promise<unknown>): Promise<ChatHttpError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof ChatHttpError) return error
    throw error
  }
  throw new Error('expected a ChatHttpError')
}

describe('direct chat HTTP', () => {
  it('reads the list with a bearer token and sends no user id', async () => {
    const row = { chat_id: CHAT, user_id: 'u1', version: 0, title: null, created_at: '2026-10-03T00:00:00.000Z', updated_at: '2026-10-03T00:00:00.000Z' }
    const t = setup([json(200, { conversations: [row] })])
    expect(await t.http.history('u1')).toEqual({ conversations: [row] })
    expect(t.calls[0]).toMatchObject({ url: `${ORIGIN}/v1/chat/history`, method: 'GET' })
    expect(t.calls[0]?.headers.Authorization).toBe('Bearer jwt-1')
    expect(t.calls[0]?.url).not.toContain('user_id')
  })

  it('gets a chat with only chat_id in the body and returns resume_seq', async () => {
    const messages = [{ role: 'user', seq: 1, content: [{ type: 'text', text: 'hi' }] }]
    const t = setup([json(200, { version: 3, resume_seq: 1, messages })])
    expect(await t.http.get('u1', CHAT)).toEqual({ version: 3, resume_seq: 1, messages })
    expect(t.calls[0]).toMatchObject({ url: `${ORIGIN}/v1/chat/get`, method: 'POST' })
    expect(JSON.parse(t.calls[0]?.body ?? '')).toEqual({ chat_id: CHAT })
  })

  it('rejects a get response without a valid resume_seq', async () => {
    const t = setup([json(200, { version: 3, messages: [] })])
    expect((await failure(t.http.get('u1', CHAT))).code).toBe('bad_response')
  })

  it('refreshes once after a 401 and retries with the new token', async () => {
    const t = setup([json(401, { error: { code: 'auth_expired', message: 'x', retryable: true } }), json(200, { conversations: [] })])
    expect(await t.http.history('u1')).toEqual({ conversations: [] })
    expect(t.forceRefresh).toHaveBeenCalledOnce()
    expect(t.calls[1]?.headers.Authorization).toBe('Bearer jwt-2')
    expect(t.onAuthFailed).not.toHaveBeenCalled()
  })

  it('shows sign-in after a second 401', async () => {
    const t = setup([json(401, {}), json(401, { error: { code: 'auth_invalid', message: 'x', retryable: false } })])
    const error = await failure(t.http.history('u1'))
    expect({ status: error.status, retryable: error.retryable }).toEqual({ status: 401, retryable: false })
    expect(t.onAuthFailed).toHaveBeenCalledOnce()
  })

  it('shows sign-in and sends nothing when no session is left', async () => {
    const t = setup([], [{ kind: 'signed_out' }])
    expect((await failure(t.http.history('u1'))).status).toBe(401)
    expect(t.calls).toHaveLength(0)
    expect(t.onAuthFailed).toHaveBeenCalledOnce()
  })

  it('reads the error envelope of a 404', async () => {
    const t = setup([json(404, { error: { code: 'chat_not_found', message: 'x', retryable: false }, request_id: 'r1' })])
    const error = await failure(t.http.get('u1', CHAT))
    expect({ status: error.status, code: error.code, retryable: error.retryable }).toEqual({ status: 404, code: 'chat_not_found', retryable: false })
  })

  it('keeps the Retry-After value of a 429', async () => {
    const t = setup([json(429, { error: { code: 'rate_limited', message: 'x', retryable: true } }, { 'Retry-After': '7' })])
    const error = await failure(t.http.history('u1'))
    expect({ code: error.code, retryable: error.retryable, retryAfterMs: error.retryAfterMs }).toEqual({ code: 'rate_limited', retryable: true, retryAfterMs: 7000 })
  })

  it('treats a 503 and a network failure as retryable, not as a logout', async () => {
    const t = setup([json(503, { error: { code: 'direct_disabled', message: 'x', retryable: true } }), new TypeError('Network request failed')])
    expect((await failure(t.http.history('u1'))).retryable).toBe(true)
    const offline = await failure(t.http.history('u1'))
    expect({ status: offline.status, code: offline.code, retryable: offline.retryable }).toEqual({ status: 0, code: 'network_error', retryable: true })
    expect(t.onAuthFailed).not.toHaveBeenCalled()
  })

  it('maps the access check without a refresh', async () => {
    const t = setup([
      json(200, { ok: true }),
      json(401, {}),
      json(404, { error: { code: 'chat_not_found', message: 'x', retryable: false } }),
      json(429, {}, { 'Retry-After': '3' }),
      json(503, {}),
      new TypeError('Network request failed'),
    ])
    const results = []
    for (let i = 0; i < 6; i++) results.push(await t.http.access(CHAT, 'jwt-now'))
    expect(results).toEqual([
      { kind: 'ok' },
      { kind: 'auth' },
      { kind: 'unavailable' },
      { kind: 'throttled', retryAfterMs: 3000 },
      { kind: 'retry' },
      { kind: 'retry' },
    ])
    expect(t.calls[0]?.url).toBe(`${ORIGIN}/v1/chat/access?chat_id=${CHAT}`)
    expect(t.calls[0]?.headers.Authorization).toBe('Bearer jwt-now')
    expect(t.forceRefresh).not.toHaveBeenCalled()
  })
})
