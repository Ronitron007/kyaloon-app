import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatSession } from './ChatSession'
import { ChatTurnError } from './DirectChatSession'
import type { ChatStreamEvent } from './events'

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

function makeSession(overrides: Partial<ConstructorParameters<typeof ChatSession>[0]> = {}) {
  FakeWebSocket.instances = []
  return new ChatSession({
    apiBase: 'https://api.example.com/api',
    chatId: '11111111-1111-4111-8111-111111111111',
    userId: 'user-1',
    createWebSocket: (url, protocols) => new FakeWebSocket(url, protocols) as unknown as WebSocket,
    makeTurnId: () => 'minted-id',
    ...overrides,
  })
}

function frames(socket: FakeWebSocket): Record<string, unknown>[] {
  return socket.sent.map(raw => JSON.parse(raw) as Record<string, unknown>)
}

function socketAt(index: number): FakeWebSocket {
  const socket = FakeWebSocket.instances[index]
  if (!socket) throw new Error('missing socket')
  return socket
}

const textTurn = { messages: [{ role: 'user' as const, content: 'hi' }], lastSeq: 0 }

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  FakeWebSocket.instances = []
})

describe('legacy ChatSession turn id and pre-sentinel errors', () => {
  it('puts request.turnId on the user_msg frame and falls back to makeTurnId when turnId is absent', async () => {
    const given = makeSession()
    const givenSend = given.send({ ...textTurn, turnId: 'T1' }, () => {})
    const givenSocket = socketAt(0)
    givenSocket.open()
    givenSocket.emit({ type: 'turn_end', seq: 0 })
    expect(frames(givenSocket)).toEqual([
      { type: 'resume', last_seq: 0 },
      { type: 'user_msg', turn_id: 'T1', content: [{ type: 'text', text: 'hi' }] },
    ])
    given.close()
    await givenSend.then(() => undefined, () => undefined)

    const minted = makeSession()
    const mintedSend = minted.send(textTurn, () => {})
    const mintedSocket = socketAt(0)
    mintedSocket.open()
    mintedSocket.emit({ type: 'turn_end', seq: 0 })
    expect(frames(mintedSocket)).toEqual([
      { type: 'resume', last_seq: 0 },
      { type: 'user_msg', turn_id: 'minted-id', content: [{ type: 'text', text: 'hi' }] },
    ])
    minted.close()
    await mintedSend.then(() => undefined, () => undefined)
  })

  it('rejects with a retryable ChatTurnError when an error frame arrives before the resume sentinel', async () => {
    const session = makeSession()
    const events: ChatStreamEvent[] = []
    const trace: string[] = []
    const pending = session.send(textTurn, (event) => {
      trace.push('event')
      events.push(event)
    }).then(
      () => {
        trace.push('resolved')
        return null
      },
      (error: unknown) => {
        trace.push('rejected')
        return error
      },
    )
    const socket = socketAt(0)
    socket.open()
    socket.emit({ type: 'error', code: 'internal_error', message: 'x' })
    const error = await pending
    expect(trace).toEqual(['event', 'rejected'])
    expect(events).toEqual([{ type: 'error', message: 'x', recoverable: true }])
    expect(error).toBeInstanceOf(ChatTurnError)
    if (!(error instanceof ChatTurnError)) throw new Error('expected ChatTurnError')
    expect(error.kind).toBe('retryable')
    expect(session.inFlight).toBe(false)
    expect(session.isClosed).toBe(false)
    const next = session.send(
      { messages: [{ role: 'user' as const, content: 'again' }], lastSeq: 0 },
      () => {},
    )
    expect(session.inFlight).toBe(true)
    session.close()
    await next.then(() => undefined, () => undefined)
  })
})
