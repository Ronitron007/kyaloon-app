import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatTurnError } from './DirectChatSession'
import { CHAT_ID, FakeSocket, NOW_S, complete, latest, makeSession, settle, startTurn } from './direct-test-kit'

beforeEach(() => { vi.useFakeTimers({ now: NOW_S * 1000 }) })
afterEach(() => { vi.useRealTimers() })

describe('direct handshake (spec 1 section 6)', () => {
  it('opens the socket with a bearer header, no subprotocol, and only chat_id in the URL', async () => {
    const { session } = makeSession()
    startTurn(session)
    await settle()
    const socket = latest()
    expect(socket.url).toBe(`wss://chat.example.com/v1/chat/ws?chat_id=${CHAT_ID}`)
    expect(socket.protocols).toBeUndefined()
    expect(socket.headers).toEqual({ Authorization: 'Bearer jwt-1' })
  })

  it('sends nothing before session_ready, then resumes with the cursor and the turn id', async () => {
    const { session } = makeSession()
    startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.open()
    expect(socket.frames()).toEqual([])
    socket.emit({ type: 'session_ready', protocol: 1, connection_id: 'c1', expires_at: NOW_S + 3600 })
    expect(socket.frames()).toEqual([{ type: 'resume', last_seq: 7, turn_id: 'turn-1' }])
  })

  it('refuses a frame over the limits before a socket opens', async () => {
    const { session } = makeSession()
    const { outcome } = startTurn(session, 'a'.repeat(8001))
    const error = await outcome
    expect(error).toBeInstanceOf(ChatTurnError)
    expect((error as ChatTurnError).kind).toBe('invalid')
    await settle()
    expect(FakeSocket.all).toHaveLength(0)
  })
})

describe('turn status at resume_complete (spec 1 section 8)', () => {
  it('sends the turn for not_found and ends it at the terminal turn_end with its resume_seq', async () => {
    const { session } = makeSession()
    const { events, outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    socket.emit({ type: 'resume_begin', after_seq: 7 })
    complete(socket, 7, { turn_id: 'turn-1', status: 'not_found' })
    expect(socket.frames()[1]).toEqual({ type: 'user_msg', turn_id: 'turn-1', content: [{ type: 'text', text: 'hi' }] })

    socket.emit({ type: 'block_end', seq: 8, block: { type: 'text', text: 'hi' } })
    socket.emit({ type: 'turn_begin', turn_id: 'turn-1', seq: 8 })
    socket.emit({ type: 'delta', seq: 9, block: { type: 'text', text: 'Hel' } })
    socket.emit({ type: 'block_end', seq: 9, block: { type: 'text', text: 'Hello' } })
    expect(session.confirmedSeq).toBe(7)
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 9, resume_seq: 9 })

    expect(await outcome).toBe('resolved')
    expect(session.confirmedSeq).toBe(9)
    expect(events).toEqual([
      { type: 'rebuild', after_seq: 7 },
      { type: 'text', text: 'Hel', append: true, seq: 9 },
      { type: 'text', text: 'Hello', seq: 9 },
      { type: 'done', version: 9 },
    ])
  })

  it('treats a missing turn as not_found', async () => {
    const { session } = makeSession()
    startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 7, null)
    expect(socket.frames().map(frame => frame.type)).toEqual(['resume', 'user_msg'])
  })

  it('observes a running turn and does not send it again', async () => {
    const { session } = makeSession()
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 7, { turn_id: 'turn-1', status: 'running' })
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 9, resume_seq: 9 })
    expect(await outcome).toBe('resolved')
    expect(socket.frames().map(frame => frame.type)).toEqual(['resume'])
  })

  it('ends a completed turn after the replay, with no live turn_end, and drops the replayed user row', async () => {
    const { session } = makeSession()
    const { events, outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    socket.emit({ type: 'resume_begin', after_seq: 7 })
    socket.emit({ type: 'block_end', seq: 8, block: { type: 'text', text: 'hi' } })
    socket.emit({ type: 'block_end', seq: 9, block: { type: 'text', text: 'Fish oil.' } })
    complete(socket, 9, { turn_id: 'turn-1', status: 'completed' })
    expect(await outcome).toBe('resolved')
    expect(events).toEqual([
      { type: 'rebuild', after_seq: 7 },
      { type: 'text', text: 'Fish oil.', seq: 9 },
      { type: 'done', version: 9 },
    ])
    expect(socket.frames().some(frame => frame.type === 'user_msg')).toBe(false)
  })

  it('shows one generic failure for a failed turn and sends nothing more', async () => {
    const { session } = makeSession()
    const { events, outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 8, { turn_id: 'turn-1', status: 'failed' })
    expect(await outcome).toBe('resolved')
    expect(events).toEqual([{ type: 'error', message: expect.any(String), recoverable: false }])
    expect(socket.frames().map(frame => frame.type)).toEqual(['resume'])
  })

  it('ends the local turn at waiting_input and keeps the replayed question card', async () => {
    const { session } = makeSession()
    const { events, outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    socket.emit({ type: 'resume_begin', after_seq: 7 })
    const question = { type: 'tool_use', id: 'q1', name: 'show_multiple_choice_questions', input: { title: 'Pick', questions: [] } }
    socket.emit({ type: 'tool_use', seq: 9, block: question })
    complete(socket, 8, { turn_id: 'turn-1', status: 'waiting_input' }, 9)
    expect(await outcome).toBe('resolved')
    expect(events).toEqual([
      { type: 'rebuild', after_seq: 7 },
      { type: 'render', tool_use_id: 'q1', component: 'show_multiple_choice_questions', input: { title: 'Pick', questions: [] }, seq: 9 },
      { type: 'done', version: 8 },
    ])
    expect(socket.frames().map(frame => frame.type)).toEqual(['resume'])
  })

  it('drops replayed rows when the server does not know the turn', async () => {
    const { session } = makeSession()
    const { events } = startTurn(session, 'What dose?', 4)
    await settle()
    const socket = latest()
    socket.ready()
    socket.emit({ type: 'resume_begin', after_seq: 4 })
    socket.emit({ type: 'block_end', seq: 5, block: { type: 'text', text: 'Is creatine safe?' } })
    socket.emit({ type: 'block_end', seq: 6, block: { type: 'text', text: 'Creatine is safe for most adults.' } })
    complete(socket, 6, { turn_id: 'turn-1', status: 'not_found' })
    expect(events.filter(event => event.type === 'text')).toEqual([])
    expect(socket.frames().map(frame => frame.type)).toEqual(['resume', 'user_msg'])
  })

  it('holds replayed rows until resume_complete', async () => {
    const { session } = makeSession()
    const { events } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    socket.emit({ type: 'resume_begin', after_seq: 7 })
    socket.emit({ type: 'block_end', seq: 9, block: { type: 'text', text: 'Fish oil.' } })
    expect(events).toEqual([])
    complete(socket, 7, { turn_id: 'turn-1', status: 'running' })
    expect(events).toEqual([
      { type: 'rebuild', after_seq: 7 },
      { type: 'text', text: 'Fish oil.', seq: 9 },
    ])
  })

  it('ends the turn with an error bubble on a business error frame', async () => {
    const { session } = makeSession()
    const { events, outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 7, { turn_id: 'turn-1', status: 'not_found' })
    socket.emit({ type: 'error', code: 'tool_pending', message: 'Answer the question first.', turn_id: 'turn-1' })
    expect(await outcome).toBe('resolved')
    expect(events).toEqual([{ type: 'error', message: 'Answer the question first.', recoverable: false }])
  })
})

describe('preconnect', () => {
  it('resumes without a turn id, and a later send goes out at once on the ready socket', async () => {
    const { session } = makeSession()
    session.preconnect(40)
    await settle()
    const socket = latest()
    socket.ready()
    expect(socket.frames()).toEqual([{ type: 'resume', last_seq: 40 }])
    complete(socket, 40, null)
    startTurn(session, 'next', 40)
    expect(socket.frames()[1]).toEqual({ type: 'user_msg', turn_id: 'turn-1', content: [{ type: 'text', text: 'next' }] })
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('sends a turn that comes during setup at resume_complete', async () => {
    const { session } = makeSession()
    session.preconnect(40)
    await settle()
    const socket = latest()
    socket.ready()
    startTurn(session, 'next', 40)
    expect(socket.frames().map(frame => frame.type)).toEqual(['resume'])
    complete(socket, 40, null)
    expect(socket.frames().map(frame => frame.type)).toEqual(['resume', 'user_msg'])
  })

  it('never moves the cursor from content frames', async () => {
    const { session } = makeSession()
    session.preconnect(40)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 40, null)
    socket.emit({ type: 'block_end', seq: 41, block: { type: 'text', text: 'x' } })
    socket.emit({ type: 'tool_use', seq: 42, block: { type: 'tool_use', id: 't', name: 'render_products', input: {} } })
    socket.emit({ type: 'chat_meta', chat_id: CHAT_ID, version: 99 })
    expect(session.confirmedSeq).toBe(40)
  })
})

describe('fork', () => {
  it('adopts the chat id from chat_meta and passes the event to the turn', async () => {
    const { session, onChatIdChange } = makeSession()
    const { events } = startTurn(session, 'hi', 0)
    await settle()
    const socket = latest()
    socket.ready()
    socket.emit({ type: 'chat_meta', chat_id: 'fork-1', version: 3, title: 'Sleep' })
    expect(onChatIdChange).toHaveBeenCalledWith(CHAT_ID, 'fork-1')
    expect(session.chatId).toBe('fork-1')
    expect(events).toContainEqual({ type: 'chat_meta', chat_id: 'fork-1', version: 3, title: 'Sleep' })
  })
})
