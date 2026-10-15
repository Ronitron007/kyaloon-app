import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONTRACT_MAJOR, CONTRACT_NAME, type AgentHello } from '../../../agent/agent-contracts'
import type { AgentClaim, AgentLink, SessionAgent } from './ChatTransportSession'
import type { RunEvent } from './events'
import { ChatTurnError } from './DirectChatSession'
import type { ChatTokenResult } from '../auth-coordinator'
import { CHAT_ID, FakeSocket, NOW_S, complete, fakeLifecycle, latest, makeSession, settle, startTurn } from './direct-test-kit'

beforeEach(() => { vi.useFakeTimers({ now: NOW_S * 1000 }) })
afterEach(() => { vi.useRealTimers() })

const HELLO: AgentHello = {
  protocol: 1,
  contracts: { name: CONTRACT_NAME, major: CONTRACT_MAJOR, hash: `sha256:${'a'.repeat(64)}` },
  executor_id: '33333333-3333-4333-8333-333333333333',
}

const DELIVERY = {
  type: 'tool_use',
  seq: 12,
  block: { type: 'tool_use', id: 'tu_12_0', name: 'browser_step', input: {} },
  agent: { task_id: 'task_01JAAAAAAAAAAAAAAAAAAAAAAA', executor_id: HELLO.executor_id, connection_id: 'conn-1', contracts: HELLO.contracts },
}

interface Received {
  readonly link: AgentLink
  readonly frame: Readonly<Record<string, unknown>>
}

function fakeAgent(options: { hello?: () => Promise<AgentHello | null>; claim?: (frame: Readonly<Record<string, unknown>>) => AgentClaim } = {}) {
  const received: Received[] = []
  const held = new Set<string>()
  const agent: SessionAgent = {
    hello: options.hello ?? (async () => HELLO),
    holds: chatId => held.has(chatId),
    receive: (link, frame) => {
      received.push({ link, frame })
      return options.claim?.(frame) ?? 'pass'
    },
  }
  return { agent, received, held }
}

function readyAdvertised(socket: FakeSocket, connectionId = 'conn-1') {
  socket.open()
  socket.emit({
    type: 'session_ready',
    protocol: 1,
    connection_id: connectionId,
    expires_at: NOW_S + 3600,
    agent: { protocol: 1, contracts: HELLO.contracts },
  })
}

function agentComplete(socket: FakeSocket, resumeSeq: number, turn: { turn_id: string; status: string } | null) {
  socket.emit({
    type: 'resume_complete',
    replayed_through: resumeSeq,
    resume_seq: resumeSeq,
    turn,
    agent: { status: 'ready', contracts: HELLO.contracts },
    task: null,
  })
}

function linkOf(received: readonly Received[]): AgentLink {
  const link = received[0]?.link
  if (!link) throw new Error('no link reached the agent')
  return link
}

function kindOf(value: unknown): string | null {
  return value instanceof ChatTurnError ? value.kind : null
}

async function failOpenSocket(): Promise<void> {
  await settle()
  const socket = latest()
  socket.open()
  socket.serverClose(1006)
  await settle()
}

describe('the agent hello (N21-D28)', () => {
  it('connect awaits hello before it opens the socket', async () => {
    let release: (hello: AgentHello | null) => void = () => {}
    const gate = new Promise<AgentHello | null>(resolve => { release = resolve })
    const fake = fakeAgent({ hello: () => gate })
    const { session } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    expect(FakeSocket.all).toHaveLength(0)
    release(HELLO)
    await settle()
    expect(FakeSocket.all).toHaveLength(1)
    readyAdvertised(latest())
    expect(latest().frames()).toEqual([{ type: 'resume', last_seq: 4, agent: HELLO }])
  })

  it('the resume carries agent only after session_ready.agent', async () => {
    const fake = fakeAgent()
    const { session } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    latest().ready()
    expect(latest().frames()).toEqual([{ type: 'resume', last_seq: 4 }])
    complete(latest(), 4, null)
    latest().serverClose(1006)
    session.preconnect(4)
    await settle()
    readyAdvertised(latest(), 'conn-2')
    expect(latest().frames()).toEqual([{ type: 'resume', last_seq: 4, agent: HELLO }])
  })

  it('a session with no agent sends the v1 resume', async () => {
    const plain = makeSession()
    plain.session.preconnect(4)
    await settle()
    readyAdvertised(latest())
    expect(latest().frames()).toEqual([{ type: 'resume', last_seq: 4 }])

    const empty = makeSession({ agent: () => null })
    startTurn(empty.session, 'hi', 4)
    await settle()
    readyAdvertised(latest())
    expect(latest().frames()).toEqual([{ type: 'resume', last_seq: 4, turn_id: 'turn-1' }])
  })

  it('a hello that rejects sends the v1 resume, and the agent still gets the ready resume_complete', async () => {
    const fake = fakeAgent({ hello: () => Promise.reject(new Error('ledger closed')) })
    const { session } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    readyAdvertised(latest())
    expect(latest().frames()).toEqual([{ type: 'resume', last_seq: 4 }])
    agentComplete(latest(), 4, null)
    expect(fake.received.map(entry => entry.frame.type)).toEqual(['resume_complete'])
  })

  it('a session made before the agent exists reads the agent at its next connect', async () => {
    let current: SessionAgent | null = null
    const { session } = makeSession({ agent: () => current })
    session.preconnect(4)
    await settle()
    readyAdvertised(latest())
    expect(latest().frames()).toEqual([{ type: 'resume', last_seq: 4 }])
    agentComplete(latest(), 4, null)
    const fake = fakeAgent()
    current = fake.agent
    latest().serverClose(1006)
    session.preconnect(4)
    await settle()
    readyAdvertised(latest(), 'conn-2')
    expect(latest().frames()).toEqual([{ type: 'resume', last_seq: 4, agent: HELLO }])
  })
})

describe('the hello upgrade (AO14)', () => {
  it('refreshAgent replaces a ready connection that went out with no hello, and the new resume carries the hello', async () => {
    let current: SessionAgent | null = null
    const { session } = makeSession({ agent: () => current })
    session.preconnect(4)
    await settle()
    const first = latest()
    readyAdvertised(first)
    agentComplete(first, 4, null)
    current = fakeAgent().agent
    session.refreshAgent()
    await settle()
    const second = latest()
    expect(second).not.toBe(first)
    expect(first.closedWith).toEqual({ code: 1000, reason: 'agent_hello' })
    readyAdvertised(second, 'conn-2')
    expect(second.frames()).toEqual([{ type: 'resume', last_seq: 4, agent: HELLO }])
  })

  it('refreshAgent keeps a ready connection whose Worker does not advertise the agent', async () => {
    const { session } = makeSession({ agent: () => fakeAgent().agent })
    session.preconnect(4)
    await settle()
    const first = latest()
    first.ready()
    complete(first, 4, null)
    session.refreshAgent()
    await settle()
    expect([FakeSocket.all.length, first.closedWith]).toEqual([1, null])
  })

  it('refreshAgent keeps a connection that already sent the hello, a connection with no agent, and an open turn', async () => {
    const fake = fakeAgent()
    const withHello = makeSession({ agent: () => fake.agent })
    withHello.session.preconnect(4)
    await settle()
    const helloSocket = latest()
    readyAdvertised(helloSocket)
    agentComplete(helloSocket, 4, null)
    withHello.session.refreshAgent()
    await settle()
    expect(latest()).toBe(helloSocket)

    const noAgent = makeSession({ agent: () => null })
    noAgent.session.preconnect(4)
    await settle()
    const plainSocket = latest()
    plainSocket.ready()
    complete(plainSocket, 4, null)
    noAgent.session.refreshAgent()
    await settle()
    expect(latest()).toBe(plainSocket)

    let current: SessionAgent | null = null
    const busy = makeSession({ agent: () => current })
    startTurn(busy.session)
    await settle()
    const turnSocket = latest()
    turnSocket.ready()
    complete(turnSocket, 4, null)
    current = fake.agent
    busy.session.refreshAgent()
    await settle()
    expect(latest()).toBe(turnSocket)
  })

  it('a refreshAgent call that lands while the connection is still connecting replaces that connection once it is ready, and the new resume carries the hello', async () => {
    let attached = false
    const fake = fakeAgent({ hello: async () => (attached ? HELLO : null) })
    const { session } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    const first = latest()
    attached = true
    session.refreshAgent()
    await settle()
    expect(latest()).toBe(first)
    readyAdvertised(first)
    expect(first.frames()).toEqual([{ type: 'resume', last_seq: 4 }])
    complete(first, 4, null)
    await settle()
    const second = latest()
    expect(second).not.toBe(first)
    expect(first.closedWith).toEqual({ code: 1000, reason: 'agent_hello' })
    readyAdvertised(second, 'conn-2')
    expect(second.frames()).toEqual([{ type: 'resume', last_seq: 4, agent: HELLO }])
  })

  it('a refreshAgent call that lands during an open turn replaces the connection when the turn ends', async () => {
    let attached = false
    const fake = fakeAgent({ hello: async () => (attached ? HELLO : null) })
    const { session } = makeSession({ agent: () => fake.agent })
    const { outcome } = startTurn(session, 'hi', 4)
    await settle()
    const first = latest()
    readyAdvertised(first)
    complete(first, 4, { turn_id: 'turn-1', status: 'not_found' })
    attached = true
    session.refreshAgent()
    await settle()
    expect(latest()).toBe(first)
    first.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 6, resume_seq: 6 })
    expect(await outcome).toBe('resolved')
    await settle()
    const second = latest()
    expect(second).not.toBe(first)
    expect(first.closedWith).toEqual({ code: 1000, reason: 'agent_hello' })
    readyAdvertised(second, 'conn-2')
    expect(second.frames()).toEqual([{ type: 'resume', last_seq: 6, agent: HELLO }])
  })

  it('a refreshAgent call during the handshake of a connection that already sent the hello replaces nothing', async () => {
    const fake = fakeAgent()
    const { session } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    const socket = latest()
    session.refreshAgent()
    readyAdvertised(socket)
    expect(socket.frames()).toEqual([{ type: 'resume', last_seq: 4, agent: HELLO }])
    agentComplete(socket, 4, null)
    await settle()
    expect([latest(), socket.closedWith]).toEqual([socket, null])
  })
})

describe('the agent link and receive-first routing (N21-D28)', () => {
  it('no link exists during resuming, so a replayed tool_use with agent never reaches receive', async () => {
    const fake = fakeAgent()
    const { session } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    const socket = latest()
    readyAdvertised(socket)
    socket.emit({ type: 'resume_begin', after_seq: 4 })
    socket.emit(DELIVERY)
    expect(fake.received).toEqual([])
    agentComplete(socket, 12, null)
    expect(fake.received.map(entry => entry.frame.type)).toEqual(['resume_complete'])
    socket.emit({ ...DELIVERY, seq: 13 })
    expect(fake.received.map(entry => entry.frame)).toEqual([expect.objectContaining({ type: 'resume_complete' }), { ...DELIVERY, seq: 13 }])
  })

  it('the ready resume_complete opens a link and passes the raw frame to receive', async () => {
    const fake = fakeAgent()
    const { session } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    const socket = latest()
    readyAdvertised(socket, 'conn-7')
    agentComplete(socket, 4, null)
    expect(fake.received.map(entry => entry.frame)).toEqual([{
      type: 'resume_complete',
      replayed_through: 4,
      resume_seq: 4,
      turn: null,
      agent: { status: 'ready', contracts: HELLO.contracts },
      task: null,
    }])
    const link = linkOf(fake.received)
    expect([link.chatId, link.connectionId, link.live]).toEqual([CHAT_ID, 'conn-7', true])
    expect(link.send('{"type":"heartbeat"}')).toBe(true)
    expect(socket.sent.at(-1)).toBe('{"type":"heartbeat"}')
  })

  it('a session that sent no hello still opens a link and passes the ready resume_complete to the agent (AO15)', async () => {
    const fake = fakeAgent()
    const { session } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    const socket = latest()
    socket.ready(NOW_S + 3600, 'conn-3')
    expect(socket.frames()).toEqual([{ type: 'resume', last_seq: 4 }])
    complete(socket, 4, null)
    expect(fake.received.map(entry => entry.frame)).toEqual([{ type: 'resume_complete', replayed_through: 4, resume_seq: 4, turn: null }])
    const link = linkOf(fake.received)
    expect([link.chatId, link.connectionId, link.live]).toEqual([CHAT_ID, 'conn-3', true])
    socket.emit(DELIVERY)
    expect(fake.received.map(entry => entry.frame.type)).toEqual(['resume_complete', 'tool_use'])
  })

  it('a hello-less link leaves an ordinary turn to the session when the agent passes (AO15)', async () => {
    const fake = fakeAgent()
    const { session } = makeSession({ agent: () => fake.agent })
    const { events, outcome } = startTurn(session, 'hi', 4)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 4, { turn_id: 'turn-1', status: 'not_found' })
    expect(socket.frames().at(-1)).toMatchObject({ type: 'user_msg', turn_id: 'turn-1' })
    socket.emit({ type: 'turn_begin', turn_id: 'turn-1', seq: 5 })
    socket.emit({ type: 'block_end', seq: 6, block: { type: 'text', text: 'Hello' } })
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 6, resume_seq: 6 })
    expect(await outcome).toBe('resolved')
    expect(events).toEqual([{ type: 'text', text: 'Hello', seq: 6 }, { type: 'done', version: 6 }])
    expect(fake.received.map(entry => entry.frame.type)).toEqual(['resume_complete', 'turn_begin', 'block_end', 'turn_end'])
  })

  it('a device tool_use during an open turn makes no render event and keeps the turn open', async () => {
    const fake = fakeAgent({ claim: frame => (frame.type === 'tool_use' && frame.agent !== undefined ? 'consumed' : 'pass') })
    const { session } = makeSession({ agent: () => fake.agent })
    const { events, outcome } = startTurn(session, 'hi', 4)
    await settle()
    const socket = latest()
    readyAdvertised(socket)
    agentComplete(socket, 4, { turn_id: 'turn-1', status: 'not_found' })
    socket.emit(DELIVERY)
    expect(events).toEqual([])
    expect(session.inFlight).toBe(true)
    expect(fake.received.map(entry => entry.frame.type)).toEqual(['resume_complete', 'tool_use'])
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 14, resume_seq: 14 })
    expect(await outcome).toBe('resolved')
  })

  it('a consumed buying error without turn_id leaves the open turn open', async () => {
    const fake = fakeAgent({ claim: frame => (frame.type === 'error' && frame.code === 'executor_mismatch' ? 'consumed' : 'pass') })
    const { session } = makeSession({ agent: () => fake.agent })
    const { events, outcome } = startTurn(session, 'hi', 4)
    await settle()
    const socket = latest()
    readyAdvertised(socket)
    agentComplete(socket, 4, { turn_id: 'turn-1', status: 'not_found' })
    socket.emit({ type: 'error', code: 'executor_mismatch', message: 'This phone is not bound to the task.' })
    expect(events).toEqual([])
    expect(session.inFlight).toBe(true)
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 14, resume_seq: 14 })
    expect(await outcome).toBe('resolved')
  })

  it('a chat error that the agent passes still ends the turn', async () => {
    const fake = fakeAgent()
    const { session } = makeSession({ agent: () => fake.agent })
    const { events, outcome } = startTurn(session, 'hi', 4)
    await settle()
    const socket = latest()
    readyAdvertised(socket)
    agentComplete(socket, 4, { turn_id: 'turn-1', status: 'not_found' })
    socket.emit({ type: 'error', code: 'internal_error', message: 'boom' })
    expect(await outcome).toBe('resolved')
    expect(events).toEqual([{ type: 'error', message: 'boom', recoverable: true }])
    expect(fake.received.map(entry => entry.frame.type)).toEqual(['resume_complete', 'error'])
  })
})

describe('the keep-alive of a held chat (N21-D28)', () => {
  it('a held chat reconnects after a close with no turn', async () => {
    const fake = fakeAgent()
    fake.held.add(CHAT_ID)
    const { session } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    readyAdvertised(latest())
    agentComplete(latest(), 4, null)
    latest().serverClose(1006)
    await vi.advanceTimersByTimeAsync(999)
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
    readyAdvertised(latest(), 'conn-2')
    expect(latest().frames()).toEqual([{ type: 'resume', last_seq: 4, agent: HELLO }])
  })

  it('with no turn and not held, a close does not reconnect', async () => {
    const fake = fakeAgent()
    const { session } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    readyAdvertised(latest())
    agentComplete(latest(), 4, null)
    latest().serverClose(1006)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('a held chat keeps trying past three failures at 5 s', async () => {
    const fake = fakeAgent()
    fake.held.add(CHAT_ID)
    const { session } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    await failOpenSocket()
    for (const delay of [1000, 2000, 5000]) {
      await vi.advanceTimersByTimeAsync(delay)
      await failOpenSocket()
    }
    expect(FakeSocket.all).toHaveLength(4)
    for (const count of [5, 6, 7]) {
      await vi.advanceTimersByTimeAsync(4999)
      expect(FakeSocket.all).toHaveLength(count - 1)
      await vi.advanceTimersByTimeAsync(1)
      await settle()
      expect(FakeSocket.all).toHaveLength(count)
      await failOpenSocket()
    }
  })

  it('failTurn after three retries keeps the reconnect of a held chat', async () => {
    const fake = fakeAgent()
    fake.held.add(CHAT_ID)
    const { session } = makeSession({ agent: () => fake.agent })
    const { outcome } = startTurn(session, 'hi', 4)
    await settle()
    await failOpenSocket()
    for (const delay of [1000, 2000, 5000]) {
      await vi.advanceTimersByTimeAsync(delay)
      await failOpenSocket()
    }
    expect(kindOf(await outcome)).toBe('retryable')
    expect(FakeSocket.all).toHaveLength(4)
    await vi.advanceTimersByTimeAsync(5000)
    await settle()
    expect(FakeSocket.all).toHaveLength(5)
    readyAdvertised(latest(), 'conn-5')
    expect(latest().frames()).toEqual([{ type: 'resume', last_seq: 4, agent: HELLO }])
  })

  it('a held chat waits in the background and reconnects at foreground', async () => {
    const life = fakeLifecycle()
    const fake = fakeAgent()
    fake.held.add(CHAT_ID)
    const { session } = makeSession({ agent: () => fake.agent, lifecycle: life.lifecycle })
    session.preconnect(4)
    await settle()
    readyAdvertised(latest())
    agentComplete(latest(), 4, null)
    life.set(false)
    latest().serverClose(1006)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(FakeSocket.all).toHaveLength(1)
    life.set(true)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
  })

  it('a held chat refreshes the token after 4401 and reconnects', async () => {
    const fake = fakeAgent()
    fake.held.add(CHAT_ID)
    const { session } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    readyAdvertised(latest())
    agentComplete(latest(), 4, null)
    latest().serverClose(4401, 'auth_expired')
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
    expect(latest().headers.Authorization).toBe('Bearer jwt-2')
  })

  it('a held chat with a ready connection reconnects at foreground', async () => {
    const life = fakeLifecycle()
    const fake = fakeAgent()
    fake.held.add(CHAT_ID)
    const { session } = makeSession({ agent: () => fake.agent, lifecycle: life.lifecycle })
    session.preconnect(4)
    await settle()
    const first = latest()
    readyAdvertised(first)
    agentComplete(first, 4, null)
    life.set(false)
    life.set(true)
    await settle()
    expect(first.closedWith).toEqual({ code: 1000, reason: 'agent_foreground' })
    expect(FakeSocket.all).toHaveLength(2)
    readyAdvertised(latest(), 'conn-2')
    expect(latest().frames()).toEqual([{ type: 'resume', last_seq: 4, agent: HELLO }])
  })

  it('link.send returns false after the connection drops', async () => {
    const fake = fakeAgent()
    fake.held.add(CHAT_ID)
    const { session } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    const first = latest()
    readyAdvertised(first)
    agentComplete(first, 4, null)
    const link = linkOf(fake.received)
    first.serverClose(1006)
    expect(link.send('late')).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    await settle()
    const second = latest()
    readyAdvertised(second, 'conn-2')
    agentComplete(second, 4, null)
    expect(link.send('late')).toBe(false)
    expect([...first.sent, ...second.sent]).not.toContain('late')
  })

  it('link.replace drops the ready connection and reconnects once, and a stale link replaces nothing', async () => {
    const fake = fakeAgent()
    fake.held.add(CHAT_ID)
    const { session } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    const first = latest()
    readyAdvertised(first)
    agentComplete(first, 4, null)
    const link = linkOf(fake.received)
    link.replace('ack_timeout')
    await settle()
    const second = latest()
    expect(second).not.toBe(first)
    expect(first.closedWith).toEqual({ code: 1000, reason: 'ack_timeout' })
    expect(link.live).toBe(false)
    readyAdvertised(second, 'conn-2')
    agentComplete(second, 4, null)
    link.replace('stale')
    await settle()
    expect(latest()).toBe(second)
  })

  it('link.live is false for a replaced connection', async () => {
    const life = fakeLifecycle()
    const fake = fakeAgent()
    fake.held.add(CHAT_ID)
    const { session } = makeSession({ agent: () => fake.agent, lifecycle: life.lifecycle })
    session.preconnect(4)
    await settle()
    readyAdvertised(latest())
    agentComplete(latest(), 4, null)
    const first = linkOf(fake.received)
    expect(first.live).toBe(true)
    life.set(false)
    life.set(true)
    await settle()
    expect(first.live).toBe(false)
    readyAdvertised(latest(), 'conn-2')
    agentComplete(latest(), 4, null)
    const second = fake.received.at(-1)?.link
    expect(second?.connectionId).toBe('conn-2')
    expect(second?.live).toBe(true)
    expect(first.live).toBe(false)
  })
})

describe('a held chat never acts for the user without a user action (AO16)', () => {
  it('a held chat with no turn never calls onAuthFailed after a second 4401, and stops reconnecting', async () => {
    const fake = fakeAgent()
    fake.held.add(CHAT_ID)
    const { session, onAuthFailed } = makeSession({ agent: () => fake.agent })
    session.preconnect(4)
    await settle()
    readyAdvertised(latest())
    agentComplete(latest(), 4, null)
    latest().serverClose(4401, 'auth_expired')
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
    latest().open()
    latest().serverClose(4401, 'auth_expired')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(onAuthFailed).not.toHaveBeenCalled()
    expect(FakeSocket.all).toHaveLength(2)
  })

  it('a held chat with no turn never calls onAuthFailed when the account has no session', async () => {
    const fake = fakeAgent()
    fake.held.add(CHAT_ID)
    const signedOut = async (): Promise<ChatTokenResult> => ({ kind: 'signed_out' })
    const { session, onAuthFailed } = makeSession({ agent: () => fake.agent, auth: { token: signedOut, forceRefresh: signedOut } })
    session.preconnect(4)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(onAuthFailed).not.toHaveBeenCalled()
    expect(FakeSocket.all).toHaveLength(0)
  })

  it('a held chat with an open user turn still asks for sign-in after a second 4401', async () => {
    const fake = fakeAgent()
    fake.held.add(CHAT_ID)
    const { session, onAuthFailed } = makeSession({ agent: () => fake.agent })
    const { outcome } = startTurn(session, 'hi', 4)
    await settle()
    latest().open()
    latest().serverClose(4401, 'auth_expired')
    await settle()
    latest().open()
    latest().serverClose(4401, 'auth_expired')
    await settle()
    expect(kindOf(await outcome)).toBe('auth')
    expect(onAuthFailed).toHaveBeenCalledTimes(1)
  })

  it('the foreground keeps the ready connection of a held chat while a user turn is open', async () => {
    const life = fakeLifecycle()
    const fake = fakeAgent()
    fake.held.add(CHAT_ID)
    const { session } = makeSession({ agent: () => fake.agent, lifecycle: life.lifecycle })
    const { events, outcome } = startTurn(session, 'hi', 4)
    await settle()
    const socket = latest()
    readyAdvertised(socket)
    agentComplete(socket, 4, { turn_id: 'turn-1', status: 'not_found' })
    life.set(false)
    life.set(true)
    await settle()
    expect(socket.closedWith).toBeNull()
    expect(FakeSocket.all).toHaveLength(1)
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 5, resume_seq: 5 })
    expect(await outcome).toBe('resolved')
    expect(events).toEqual([{ type: 'done', version: 5 }])
  })
})

describe('the frames of a run that no client turn owns (N21-D53)', () => {
  function runSession(held: boolean) {
    const fake = fakeAgent()
    if (held) fake.held.add(CHAT_ID)
    const events: Array<[string, RunEvent, string]> = []
    const made = makeSession({ agent: () => fake.agent, onRunEvent: (chatId, event, runId) => { events.push([chatId, event, runId]) } })
    return { ...made, events }
  }

  function emitRun(socket: FakeSocket): void {
    socket.emit({ type: 'turn_begin', turn_id: 'run-7', seq: 20 })
    socket.emit({ type: 'delta', seq: 21, block: { type: 'text', text: 'Opening ' } })
    socket.emit({ type: 'block_end', seq: 21, block: { type: 'text', text: 'Opening the product.' } })
    socket.emit({ type: 'agent_activity', seq: 22, block: { type: 'agent_activity', tool_use_id: 'tu_22_0', name: 'browser_step', label: 'Open the product', status: 'running' } })
    socket.emit({ type: 'turn_end', turn_id: 'run-7', seq: 23, resume_seq: 23 })
  }

  it('a held chat with no open turn sends the content frames of the run to the run listener under the run turn_id', async () => {
    const { session, events } = runSession(true)
    session.preconnect(4)
    await settle()
    readyAdvertised(latest())
    agentComplete(latest(), 4, null)
    emitRun(latest())
    expect(events).toEqual([
      [CHAT_ID, { type: 'text', text: 'Opening ', append: true, seq: 21 }, 'run-7'],
      [CHAT_ID, { type: 'text', text: 'Opening the product.', seq: 21 }, 'run-7'],
      [CHAT_ID, { type: 'agent_activity', tool_use_id: 'tu_22_0', name: 'browser_step', label: 'Open the product', status: 'running', seq: 22 }, 'run-7'],
      [CHAT_ID, { type: 'done', version: 23 }, 'run-7'],
    ])
    expect(session.confirmedSeq).toBe(23)
  })

  it('a chat that the agent does not hold sends nothing to the run listener', async () => {
    const { session, events } = runSession(false)
    session.preconnect(4)
    await settle()
    readyAdvertised(latest())
    agentComplete(latest(), 4, null)
    emitRun(latest())
    expect(events).toEqual([])
  })

  it('a frame of a run that began before this connection goes to the run listener under the connection run id', async () => {
    const { session, events } = runSession(true)
    session.preconnect(4)
    await settle()
    readyAdvertised(latest(), 'conn-9')
    agentComplete(latest(), 4, null)
    latest().emit({ type: 'block_end', seq: 30, block: { type: 'text', text: 'Added to the cart.' } })
    expect(events).toEqual([[CHAT_ID, { type: 'text', text: 'Added to the cart.', seq: 30 }, 'run-conn-9']])
  })
})
