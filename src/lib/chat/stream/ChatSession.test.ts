import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyTurnFailure } from '../../../components/chat/chat-failure'
import { makeEmptyEntry } from '../reduce-entry'
import { ChatSession } from './ChatSession'
import { ChatTurnError } from './DirectChatSession'

class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  readonly sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onerror: ((event?: unknown) => void) | null = null
  onclose: ((event?: { code?: number; reason?: string }) => void) | null = null
  readyState = 0

  constructor(readonly url: string, readonly protocols?: string | string[]) {
    FakeWebSocket.instances.push(this)
  }

  send(data: string) {
    this.sent.push(data)
  }

  close() {
    this.readyState = 3
    this.onclose?.()
  }

  open() {
    this.readyState = 1
    this.onopen?.()
  }

  emit(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) })
  }
}

const turn = { messages: [{ role: 'user' as const, content: 'hi' }], lastSeq: 0 }
const retry = { turnId: 'turn-1', messages: [{ role: 'user' as const, content: 'hi' }] }

function makeSession(overrides: Partial<ConstructorParameters<typeof ChatSession>[0]> = {}) {
  FakeWebSocket.instances = []
  return new ChatSession({
    apiBase: 'https://api.example.com/api',
    chatId: '11111111-1111-4111-8111-111111111111',
    userId: 'user-1',
    createWebSocket: (url, protocols) => new FakeWebSocket(url, protocols) as unknown as WebSocket,
    makeTurnId: () => 'turn-1',
    ...overrides,
  })
}

async function capture(run: Promise<unknown>): Promise<unknown> {
  try {
    await run
    return null
  } catch (error) {
    return error
  }
}

function assertTurn(error: unknown, kind: ChatTurnError['kind']): ChatTurnError {
  expect(error).toBeInstanceOf(ChatTurnError)
  if (!(error instanceof ChatTurnError)) throw new Error('expected ChatTurnError')
  expect(error.kind).toBe(kind)
  return error
}

afterEach(() => {
  vi.useRealTimers()
  FakeWebSocket.instances = []
})

describe('legacy ChatSession turn failures', () => {
  it('rejects with a retryable ChatTurnError when the socket closes more times than the retry delays', async () => {
    vi.useFakeTimers()
    const session = makeSession()
    const pending = capture(session.send(turn, () => {}))
    const delays = [1000, 2000, 5000]
    for (let i = 0; i < delays.length + 1; i += 1) {
      expect(FakeWebSocket.instances).toHaveLength(i + 1)
      const socket = FakeWebSocket.instances[i]
      if (!socket) throw new Error('missing socket')
      socket.close()
      if (i < delays.length) await vi.advanceTimersByTimeAsync(delays[i])
    }
    const error = assertTurn(await pending, 'retryable')
    expect(applyTurnFailure(makeEmptyEntry(), error, retry).retryTurn).toEqual(retry)
  })

  it('rejects a timed out turn as a retryable ChatTurnError', async () => {
    vi.useFakeTimers()
    const session = makeSession()
    const pending = capture(session.send(turn, () => {}))
    const socket = FakeWebSocket.instances[0]
    if (!socket) throw new Error('missing socket')
    socket.open()
    socket.emit({ type: 'turn_end', seq: 0 })
    await vi.advanceTimersByTimeAsync(180_000)
    assertTurn(await pending, 'retryable')
  })

  it('rejects a failed token refresh as a retryable ChatTurnError', async () => {
    const session = makeSession({
      refreshAuthToken: async () => {
        throw new Error('refresh failed')
      },
    })
    assertTurn(await capture(session.send(turn, () => {})), 'retryable')
  })

  it('rejects the second authentication failure as an auth ChatTurnError', async () => {
    const session = makeSession()
    const pending = capture(session.send(turn, () => {}))
    const first = FakeWebSocket.instances[0]
    if (!first) throw new Error('missing socket')
    first.open()
    first.emit({ type: 'error', code: 'proxy_error', message: 'authentication required' })
    expect(FakeWebSocket.instances).toHaveLength(2)
    const second = FakeWebSocket.instances[1]
    if (!second) throw new Error('missing socket')
    second.open()
    second.emit({ type: 'error', code: 'proxy_error', message: 'authentication required' })
    const error = assertTurn(await pending, 'auth')
    expect(error.message).toBe('authentication required')
  })

  it('rejects an aborted turn as a closed ChatTurnError', async () => {
    const session = makeSession()
    const pending = capture(session.send(turn, () => {}))
    session.abort()
    assertTurn(await pending, 'closed')
  })

  it('rejects a turn as closed when the session closes during the turn', async () => {
    const session = makeSession()
    const pending = capture(session.send(turn, () => {}))
    session.close()
    assertTurn(await pending, 'closed')
  })

  it('rejects send on a closed session as a closed ChatTurnError', async () => {
    const session = makeSession()
    session.close()
    assertTurn(await capture(session.send(turn, () => {})), 'closed')
  })

  it('rejects send while a turn is in flight as an invalid ChatTurnError', async () => {
    const session = makeSession()
    const first = session.send(turn, () => {})
    try {
      assertTurn(await capture(session.send(turn, () => {})), 'invalid')
    } finally {
      session.close()
      await first.then(() => undefined, () => undefined)
    }
  })
})
