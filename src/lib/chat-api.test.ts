import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { loadErrorFor, shouldForgetLastChat } from '../components/chat/chat-failure'
import { ChatHttpError } from './chat/direct-http'

vi.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: () => ({ remove() {} }),
  },
  Platform: {
    OS: 'web',
    select: (specifics: { web?: unknown }) => specifics.web,
  },
}))

vi.mock('react-native-url-polyfill/auto', () => ({}))

vi.mock('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}))

vi.mock('expo-crypto', () => ({
  randomUUID: () => '00000000-0000-4000-8000-000000000001',
}))

const savedChatApiUrl = process.env.EXPO_PUBLIC_CHAT_API_URL
process.env.EXPO_PUBLIC_CHAT_API_URL = ''

let api: typeof import('./chat-api').chatApi | null = null

beforeAll(async () => {
  api = (await import('./chat-api')).chatApi
})

afterAll(() => {
  if (savedChatApiUrl === undefined) delete process.env.EXPO_PUBLIC_CHAT_API_URL
  else process.env.EXPO_PUBLIC_CHAT_API_URL = savedChatApiUrl
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function chatApi(): typeof import('./chat-api').chatApi {
  if (!api) throw new Error('chat api not loaded')
  return api
}

function httpError(error: unknown): ChatHttpError {
  expect(error).toBeInstanceOf(ChatHttpError)
  if (!(error instanceof ChatHttpError)) throw new Error('expected ChatHttpError')
  return error
}

function responseBody(error: unknown): unknown {
  if (!error || typeof error !== 'object' || !('data' in error)) return undefined
  return error.data
}

function stubStatus(status: number, body?: unknown): void {
  const payload = body === undefined ? 'no' : JSON.stringify(body)
  vi.stubGlobal('fetch', vi.fn(async () => new Response(payload, {
    status,
    headers: { 'Content-Type': 'application/json' },
  })))
}

async function getError(): Promise<unknown> {
  try {
    await chatApi().get('chat-1', 'user-1', 0, 'token')
    return null
  } catch (error) {
    return error
  }
}

async function historyError(): Promise<unknown> {
  try {
    await chatApi().history('user-1', 'token')
    return null
  } catch (error) {
    return error
  }
}

describe('legacy chat HTTP errors', () => {
  it('maps a rejected fetch on chat get to a network error and keeps the saved chat', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Network request failed')
    }))
    const error = httpError(await getError())
    expect(error.status).toBe(0)
    expect(error.code).toBe('network')
    expect(error.retryable).toBe(true)
    expect(shouldForgetLastChat(error)).toBe(false)
    expect(loadErrorFor(error)).toBe('unavailable')
  })

  it('maps a rejected fetch on chat history to a network error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Network request failed')
    }))
    const error = httpError(await historyError())
    expect(error.status).toBe(0)
    expect(error.code).toBe('network')
    expect(error.retryable).toBe(true)
  })

  it('maps a non-Error fetch rejection to a network error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw 'offline'
    }))
    const error = httpError(await getError())
    expect(error.status).toBe(0)
    expect(error.code).toBe('network')
    expect(error.retryable).toBe(true)
  })

  it('marks every 5xx response retryable', async () => {
    stubStatus(500)
    const fromGet = httpError(await getError())
    expect(fromGet.status).toBe(500)
    expect(fromGet.retryable).toBe(true)
    stubStatus(503)
    const fromHistory = httpError(await historyError())
    expect(fromHistory.status).toBe(503)
    expect(fromHistory.retryable).toBe(true)
    stubStatus(599)
    const wide = httpError(await getError())
    expect(wide.status).toBe(599)
    expect(wide.retryable).toBe(true)
  })

  it('marks every other 4xx response non-retryable', async () => {
    stubStatus(400)
    const bad = httpError(await getError())
    expect(bad.status).toBe(400)
    expect(bad.retryable).toBe(false)
    stubStatus(418)
    const teapot = httpError(await historyError())
    expect(teapot.status).toBe(418)
    expect(teapot.retryable).toBe(false)
    stubStatus(429)
    const limited = httpError(await getError())
    expect(limited.status).toBe(429)
    expect(limited.retryable).toBe(false)
  })

  it('marks a 404 from chat get as non-retryable and forgets the chat', async () => {
    stubStatus(404)
    const error = httpError(await getError())
    expect(error.status).toBe(404)
    expect(error.retryable).toBe(false)
    expect(shouldForgetLastChat(error)).toBe(true)
  })

  it('marks a 403 from chat history as non-retryable and forgets the chat', async () => {
    stubStatus(403)
    const error = httpError(await historyError())
    expect(error.status).toBe(403)
    expect(error.retryable).toBe(false)
    expect(shouldForgetLastChat(error)).toBe(true)
  })

  it('keeps the parsed 409 body on a version_conflict ChatHttpError', async () => {
    const body = { version: 9 }
    stubStatus(409, body)
    const error = httpError(await getError())
    expect(error.status).toBe(409)
    expect(error.code).toBe('version_conflict')
    expect(error.retryable).toBe(false)
    expect(responseBody(error)).toEqual(body)
  })
})
