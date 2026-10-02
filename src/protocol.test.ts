import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatSession } from './lib/chat/stream/ChatSession'
import { reduceEntry, makeEmptyEntry } from './lib/chat/reduce-entry'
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

  fail() {
    this.onerror?.()
    this.close()
  }
}

const CHAT_ID = '11111111-1111-4111-8111-111111111111'

function makeSession(overrides: Partial<ConstructorParameters<typeof ChatSession>[0]> = {}) {
  FakeWebSocket.instances = []
  return new ChatSession({
    apiBase: 'https://api.example.com/api',
    chatId: CHAT_ID,
    userId: 'user-1',
    createWebSocket: (url, protocols) => new FakeWebSocket(url, protocols) as unknown as WebSocket,
    makeTurnId: () => 'turn-1',
    ...overrides,
  })
}

function frames(socket: FakeWebSocket) {
  return socket.sent.map(raw => JSON.parse(raw) as Record<string, unknown>)
}

describe('resume sentinel before user_msg', () => {
  it('sends resume and waits for a turn_end with no turn_id before user_msg', async () => {
    const session = makeSession()
    const done = session.send(
      { messages: [{ role: 'user', content: 'hello' }], lastSeq: 7 },
      () => {},
    )
    const socket = FakeWebSocket.instances[0]
    expect(socket.url).toBe(
      `wss://api.example.com/api/chat/ws?user_id=user-1&chat_id=${CHAT_ID}`,
    )

    socket.open()
    expect(frames(socket)).toEqual([{ type: 'resume', last_seq: 7 }])

    socket.emit({ type: 'turn_end', seq: 7 })
    expect(frames(socket)).toEqual([
      { type: 'resume', last_seq: 7 },
      { type: 'user_msg', turn_id: 'turn-1', content: [{ type: 'text', text: 'hello' }] },
    ])

    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 8 })
    await done
  })
})

describe('delta accumulation and duplicate block_end', () => {
  it('appends delta text and replaces that bubble when block_end finishes the same sequence', async () => {
    const session = makeSession()
    const events: Array<{ type: string; text?: string; append?: boolean; seq?: number }> = []
    const done = session.send(
      { messages: [{ role: 'user', content: 'hi' }], lastSeq: 0 },
      event => {
        if (event.type === 'text') events.push(event)
      },
    )
    const socket = FakeWebSocket.instances[0]
    socket.open()
    socket.emit({ type: 'turn_end', seq: 0 })
    socket.emit({ type: 'delta', seq: 1, block: { type: 'text', text: 'Hel' } })
    socket.emit({ type: 'delta', seq: 1, block: { type: 'text', text: 'lo' } })
    socket.emit({ type: 'block_end', seq: 1, block: { type: 'text', text: 'Hello' } })
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 1 })
    await done

    expect(events).toEqual([
      { type: 'text', text: 'Hel', append: true, seq: 1 },
      { type: 'text', text: 'lo', append: true, seq: 1 },
      { type: 'text', text: 'Hello', seq: 1 },
    ])

    let entry = makeEmptyEntry()
    for (const event of events) {
      entry = reduceEntry(entry, event.type === 'text'
        ? { type: 'text', text: event.text ?? '', ...(event.append ? { append: true as const } : {}), seq: event.seq }
        : { type: 'text', text: '' }, 'ui-turn')
    }
    const assistant = entry.messages.filter(message => message.role === 'assistant')
    expect(assistant).toHaveLength(1)
    expect(assistant[0]?.content).toBe('Hello')
  })

  it('uses a block_end as the full block when that sequence was not streamed', async () => {
    const session = makeSession()
    const events: Array<{ type: string; text?: string; append?: true }> = []
    const done = session.send(
      { messages: [{ role: 'user', content: 'hi' }], lastSeq: 0 },
      event => {
        if (event.type === 'text') events.push(event)
      },
    )
    const socket = FakeWebSocket.instances[0]
    socket.open()
    socket.emit({ type: 'turn_end', seq: 0 })
    socket.emit({ type: 'block_end', seq: 4, block: { type: 'text', text: 'whole answer' } })
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 4 })
    await done

    expect(events).toEqual([{ type: 'text', text: 'whole answer', seq: 4 }])
    const entry = reduceEntry(
      makeEmptyEntry(),
      { type: 'text', text: 'whole answer' },
      'ui-turn',
    )
    expect(entry.messages[0]?.content).toBe('whole answer')
  })
})

describe('reconnect resume does not resend user_msg', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('resumes at the high-water sequence and does not send user_msg again', async () => {
    vi.useFakeTimers()
    const session = makeSession()
    const events: Array<{ type: string; text?: string; append?: boolean; seq?: number }> = []
    const done = session.send(
      { messages: [{ role: 'user', content: 'hi' }], lastSeq: 0 },
      event => { if (event.type === 'text') events.push(event) },
    )
    const socket1 = FakeWebSocket.instances[0]
    socket1.open()
    socket1.emit({ type: 'turn_end', seq: 0 })
    socket1.emit({ type: 'turn_begin', turn_id: 'turn-1', seq: 1 })
    socket1.emit({ type: 'delta', seq: 1, block: { type: 'text', text: 'hi ' } })
    socket1.emit({ type: 'delta', seq: 1, block: { type: 'text', text: 'th' } })
    socket1.fail()

    await vi.advanceTimersByTimeAsync(1000)
    expect(FakeWebSocket.instances).toHaveLength(2)
    const socket2 = FakeWebSocket.instances[1]
    socket2.open()

    expect(frames(socket2)).toEqual([{ type: 'resume', last_seq: 0 }])
    expect(frames(socket2).some(frame => frame.type === 'user_msg')).toBe(false)

    socket2.emit({ type: 'block_end', seq: 1, block: { type: 'text', text: 'hi there' } })
    socket2.emit({ type: 'turn_end', seq: 1 })
    socket2.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 1 })
    await done

    let entry = makeEmptyEntry()
    for (const event of events) {
      entry = reduceEntry(entry, { type: 'text', text: event.text ?? '', ...(event.append ? { append: true as const } : {}), seq: event.seq }, 'ui-turn')
    }
    expect(entry.messages.filter(message => message.role === 'assistant').map(message => message.content)).toEqual(['hi there'])
  })
})

describe('socket auth protocol', () => {
  it('sends no protocols without a token, and kyaloon-auth with a token', async () => {
    const open = makeSession()
    const openDone = open.send(
      { messages: [{ role: 'user', content: 'hi' }], lastSeq: 0 },
      () => {},
    )
    const openSocket = FakeWebSocket.instances[0]
    expect(openSocket.protocols).toBeUndefined()
    openSocket.open()
    openSocket.emit({ type: 'turn_end' })
    openSocket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 1 })
    await openDone

    const authed = makeSession({ userId: 'auth-user-1', authToken: 'jwt.token.value' })
    const authedDone = authed.send(
      { messages: [{ role: 'user', content: 'hi' }], lastSeq: 0 },
      () => {},
    )
    const authedSocket = FakeWebSocket.instances[0]
    expect(authedSocket.protocols).toEqual(['kyaloon-auth', 'jwt.token.value'])
    expect(authedSocket.url).toContain('user_id=auth-user-1')
    authedSocket.open()
    authedSocket.emit({ type: 'turn_end' })
    authedSocket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 1 })
    await authedDone
  })
})

describe('resume cursor ignores deltas', () => {
  it('treats turn_id null as the resume sentinel', async () => {
    const session = makeSession()
    const done = session.send(
      { messages: [{ role: 'user', content: 'hello' }], lastSeq: 4 },
      () => {},
    )
    const socket = FakeWebSocket.instances[0]
    socket.open()
    socket.emit({ type: 'turn_end', turn_id: null, seq: 4 })
    expect(frames(socket).map(frame => frame.type)).toEqual(['resume', 'user_msg'])
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 5 })
    await done
  })

  it('advances the resume cursor from an echoed user block_end and does not render it', async () => {
    vi.useFakeTimers()
    const session = makeSession()
    const events: Array<{ type: string; text?: string }> = []
    const done = session.send(
      { messages: [{ role: 'user', content: 'hello' }], lastSeq: 0 },
      event => { if (event.type === 'text') events.push(event) },
    )
    const socket1 = FakeWebSocket.instances[0]
    socket1.open()
    socket1.emit({ type: 'turn_end', seq: 0 })
    socket1.emit({ type: 'block_end', seq: 6, block: { type: 'text', text: 'hello' } })
    expect(events).toEqual([])
    socket1.fail()
    await vi.advanceTimersByTimeAsync(1000)
    const socket2 = FakeWebSocket.instances[1]
    socket2.open()
    expect(frames(socket2)).toEqual([{ type: 'resume', last_seq: 6 }])
    expect(frames(socket2).some(frame => frame.type === 'user_msg')).toBe(false)
    socket2.emit({ type: 'turn_end', seq: 6 })
    socket2.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 7 })
    await done
    vi.useRealTimers()
  })
})

describe('fresh token and auth mismatch', () => {
  it('refreshes the access token before the first socket and again before reconnect', async () => {
    vi.useFakeTimers()
    const tokens = ['first-jwt', 'second-jwt']
    const session = makeSession({
      userId: 'auth-user-1',
      authToken: 'stale-jwt',
      refreshAuthToken: async () => tokens.shift() ?? null,
    })
    const done = session.send(
      { messages: [{ role: 'user', content: 'hi' }], lastSeq: 0 },
      () => {},
    )
    await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    expect(FakeWebSocket.instances[0].protocols).toEqual(['kyaloon-auth', 'first-jwt'])
    FakeWebSocket.instances[0].open()
    FakeWebSocket.instances[0].emit({ type: 'turn_end', seq: 0 })
    FakeWebSocket.instances[0].fail()
    await vi.advanceTimersByTimeAsync(1000)
    await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2))
    expect(FakeWebSocket.instances[1].protocols).toEqual(['kyaloon-auth', 'second-jwt'])
    FakeWebSocket.instances[1].open()
    FakeWebSocket.instances[1].emit({ type: 'turn_end', seq: 0 })
    expect(frames(FakeWebSocket.instances[1]).some(frame => frame.type === 'user_msg')).toBe(true)
    FakeWebSocket.instances[1].emit({ type: 'turn_end', turn_id: 'turn-1', seq: 1 })
    await done
    vi.useRealTimers()
  })

  it('retries a user-id mismatch once without rendering an assistant error', async () => {
    const session = makeSession({
      userId: 'auth-user-1',
      authToken: 'stale-jwt',
      refreshAuthToken: async () => 'fresh-jwt',
    })
    const events: Array<{ type: string }> = []
    const done = session.send(
      { messages: [{ role: 'user', content: 'hi' }], lastSeq: 0 },
      event => events.push(event),
    )
    await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    const socket1 = FakeWebSocket.instances[0]
    socket1.open()
    expect(frames(socket1).some(frame => frame.type === 'user_msg')).toBe(false)
    socket1.emit({
      type: 'error',
      code: 'proxy_error',
      message: 'user_id does not match authenticated user',
    })
    await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2))
    expect(events.some(event => event.type === 'error')).toBe(false)
    const socket2 = FakeWebSocket.instances[1]
    expect(socket2.protocols).toEqual(['kyaloon-auth', 'fresh-jwt'])
    socket2.open()
    socket2.emit({ type: 'turn_end', seq: 0 })
    expect(frames(socket2).some(frame => frame.type === 'user_msg')).toBe(true)
    socket2.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 1 })
    await done
  })

  it('refreshes once on authentication required, then reports failure', async () => {
    const onAuthFailed = vi.fn()
    let refreshed = false
    const session = makeSession({
      userId: 'auth-user-1',
      authToken: 'stale-jwt',
      refreshAuthToken: async () => refreshed ? 'refreshed-jwt' : 'still-stale',
      forceRefreshAuthToken: async () => {
        refreshed = true
        return 'refreshed-jwt'
      },
      onAuthFailed,
    })
    const done = session.send(
      { messages: [{ role: 'user', content: 'hi' }], lastSeq: 0 },
      () => {},
    ).then(() => null, (error: unknown) => error)
    await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    FakeWebSocket.instances[0].open()
    FakeWebSocket.instances[0].emit({
      type: 'error',
      code: 'proxy_error',
      message: 'authentication required',
    })
    await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2))
    expect(FakeWebSocket.instances[1].protocols).toEqual(['kyaloon-auth', 'refreshed-jwt'])
    expect(onAuthFailed).not.toHaveBeenCalled()
    FakeWebSocket.instances[1].open()
    FakeWebSocket.instances[1].emit({
      type: 'error',
      code: 'proxy_error',
      message: 'authentication required',
    })
    const error = await done
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('authentication required')
    expect(onAuthFailed).toHaveBeenCalledOnce()
  })
})

describe('block_end reconciliation', () => {
  it('replaces a bubble built from the same seq even when the final text is not a prefix', () => {
    let entry = makeEmptyEntry()
    entry = reduceEntry(entry, { type: 'text', text: 'Hel', append: true, seq: 5 }, 'ui-turn')
    entry = reduceEntry(entry, { type: 'text', text: 'COMPLETE', seq: 5 }, 'ui-turn')
    expect(entry.messages).toHaveLength(1)
    expect(entry.messages[0]?.content).toBe('COMPLETE')
  })

  it('appends a block_end that is a different block', () => {
    let entry = makeEmptyEntry()
    entry = reduceEntry(entry, { type: 'text', text: 'Hello', append: true, seq: 1 }, 'ui-turn')
    entry = reduceEntry(entry, { type: 'text', text: 'Next paragraph', seq: 9 }, 'ui-turn')
    expect(entry.messages.map(message => message.content)).toEqual(['Hello', 'Next paragraph'])
  })
})

describe('mentions block', () => {
  it('sends text and then a mentions block with items', async () => {
    const session = makeSession()
    const done = session.send(
      {
        messages: [{
          role: 'user',
          content: 'Hi @Whey',
          mentions: [{ id: 'p1', type: 'product', label: 'Whey' }],
        }],
        lastSeq: 0,
      },
      () => {},
    )
    const socket = FakeWebSocket.instances[0]
    socket.open()
    socket.emit({ type: 'turn_end', seq: 0 })
    expect(frames(socket)[1]).toEqual({
      type: 'user_msg',
      turn_id: 'turn-1',
      content: [
        { type: 'text', text: 'Hi @Whey' },
        { type: 'mentions', v: 1, items: [{ id: 'p1', type: 'product', label: 'Whey' }] },
      ],
    })
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 1 })
    await done
  })
})
