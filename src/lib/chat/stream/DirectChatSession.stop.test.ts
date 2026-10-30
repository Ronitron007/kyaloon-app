import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatTurnError } from './DirectChatSession'
import { FakeSocket, NOW_S, complete, fakeLifecycle, latest, makeSession, settle, startTurn } from './direct-test-kit'

beforeEach(() => { vi.useFakeTimers({ now: NOW_S * 1000 }) })
afterEach(() => { vi.useRealTimers() })

const ABORT = { type: 'abort', turn_id: 'turn-1' }
const RESUME = { type: 'resume', last_seq: 7, turn_id: 'turn-1' }
const USER_MSG = { type: 'user_msg', turn_id: 'turn-1', content: [{ type: 'text', text: 'hi' }] }

function kindOf(value: unknown): string | null {
  return value instanceof ChatTurnError ? value.kind : null
}

function callStop(session: { stop?: (turnId: string) => void }, turnId: string): void {
  session.stop?.call(session, turnId)
}

function requireStop(session: { stop?: (turnId: string) => void }): (turnId: string) => void {
  expect(session.stop).toEqual(expect.any(Function))
  const stop = session.stop
  if (typeof stop !== 'function') throw new Error('stop missing')
  return stop.bind(session)
}

function abortFrames(socket: FakeSocket): Array<Record<string, unknown>> {
  return socket.frames().filter(frame => frame.type === 'abort')
}

async function settledState(outcome: Promise<unknown>): Promise<unknown> {
  await settle()
  return Promise.race([outcome, Promise.resolve('pending')])
}

async function openTurn() {
  const { session } = makeSession()
  const { events, outcome } = startTurn(session, 'hi', 7)
  await settle()
  const socket = latest()
  return { session, events, outcome, socket }
}

async function readyRunning() {
  const opened = await openTurn()
  opened.socket.ready()
  complete(opened.socket, 7, { turn_id: 'turn-1', status: 'running' })
  return opened
}

describe('direct session stop', () => {
  it('adds stop on the direct session and keeps abort as a local reject', async () => {
    const { session, outcome, socket } = await readyRunning()
    requireStop(session)
    session.abort()
    const error = await settledState(outcome)
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(ChatTurnError)
    expect(abortFrames(socket)).toEqual([])
    expect(socket.readyState).toBe(1)
    expect(session.inFlight).toBe(false)
  })

  it('writes an abort frame for the open turn and leaves send pending', async () => {
    const { session, outcome, socket } = await readyRunning()
    callStop(session, 'turn-1')
    expect(socket.frames().at(-1)).toEqual(ABORT)
    expect(session.inFlight).toBe(true)
    expect(await settledState(outcome)).toBe('pending')
  })

  it('writes nothing on a second stop while the turn is already stopping', async () => {
    const { session, outcome, socket } = await readyRunning()
    callStop(session, 'turn-1')
    callStop(session, 'turn-1')
    expect(abortFrames(socket)).toEqual([ABORT])
    expect(await settledState(outcome)).toBe('pending')
  })

  it('writes nothing when stop is called for a turn that is not open', async () => {
    const { session, outcome, socket } = await readyRunning()
    callStop(session, 'other-turn')
    expect(abortFrames(socket)).toEqual([])
    callStop(session, 'turn-1')
    expect(abortFrames(socket)).toEqual([ABORT])
    expect(await settledState(outcome)).toBe('pending')
  })

  it('sends a queued abort as the first frame after resume when the socket dropped mid-turn', async () => {
    const { session, outcome, socket: first } = await readyRunning()
    first.serverClose(1006)
    callStop(session, 'turn-1')
    await vi.advanceTimersByTimeAsync(999)
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    const second = latest()
    expect(second).not.toBe(first)
    second.ready()
    expect(second.frames()).toEqual([RESUME])
    complete(second, 7, { turn_id: 'turn-1', status: 'running' })
    expect(second.frames()).toEqual([RESUME, ABORT])
    expect(await settledState(outcome)).toBe('pending')
  })

  it('holds abort until resume_complete and sends it before a user_msg', async () => {
    const { session, outcome, socket } = await openTurn()
    socket.ready()
    expect(socket.frames()).toEqual([RESUME])
    callStop(session, 'turn-1')
    expect(socket.frames()).toEqual([RESUME])
    complete(socket, 7, { turn_id: 'turn-1', status: 'not_found' })
    expect(socket.frames()).toEqual([RESUME, ABORT, USER_MSG])
    expect(await settledState(outcome)).toBe('pending')
  })

  it('drops a queued abort when resume_complete says the turn completed', async () => {
    const { session, events, outcome, socket: first } = await readyRunning()
    const stop = requireStop(session)
    first.serverClose(1006)
    stop('turn-1')
    await vi.advanceTimersByTimeAsync(999)
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
    const second = latest()
    second.ready()
    complete(second, 9, { turn_id: 'turn-1', status: 'completed' })
    expect(second.frames().some(frame => frame.type === 'abort')).toBe(false)
    expect(events).toEqual([{ type: 'done', version: 9 }])
    expect(await settledState(outcome)).toBe('resolved')
  })

  it('drops a queued abort when resume_complete says the turn failed', async () => {
    const { session, events, outcome, socket: first } = await readyRunning()
    const stop = requireStop(session)
    first.serverClose(1006)
    stop('turn-1')
    await vi.advanceTimersByTimeAsync(1000)
    await settle()
    const second = latest()
    second.ready()
    complete(second, 8, { turn_id: 'turn-1', status: 'failed' })
    expect(second.frames().some(frame => frame.type === 'abort')).toBe(false)
    expect(events).toEqual([{
      type: 'error',
      message: 'The answer could not be completed. Send your message again.',
      recoverable: false,
    }])
    expect(await settledState(outcome)).toBe('resolved')
  })

  it('settles the open turn when abort_ack says unknown', async () => {
    const { session, events, outcome, socket } = await readyRunning()
    callStop(session, 'turn-1')
    socket.emit({ type: 'abort_ack', turn_id: 'other', state: 'unknown' })
    expect(await settledState(outcome)).toBe('pending')
    socket.emit({ type: 'abort_ack', turn_id: 'turn-1', state: 'unknown' })
    expect(events.at(-1)).toEqual({ type: 'done', version: 7 })
    expect(session.inFlight).toBe(false)
    expect(await settledState(outcome)).toBe('resolved')
    await vi.advanceTimersByTimeAsync(10_000)
    await settle()
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('replaces the connection after 10 seconds without an ack and settles from resume_complete', async () => {
    const { session, events, outcome, socket: first } = await readyRunning()
    callStop(session, 'turn-1')
    await vi.advanceTimersByTimeAsync(9_999)
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
    expect(first.readyState).toBe(3)
    expect(abortFrames(first)).toEqual([ABORT])
    const second = latest()
    expect(second).not.toBe(first)
    second.ready()
    complete(second, 9, { turn_id: 'turn-1', status: 'completed' })
    expect(second.frames()).toEqual([RESUME])
    expect(events).toEqual([{ type: 'done', version: 9 }])
    expect(await settledState(outcome)).toBe('resolved')
  })

  it('sends abort once more when resume_complete still says the turn is running', async () => {
    const { session, outcome, socket: first } = await readyRunning()
    callStop(session, 'turn-1')
    await vi.advanceTimersByTimeAsync(9_999)
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
    const second = latest()
    second.ready()
    complete(second, 7, { turn_id: 'turn-1', status: 'running' })
    expect(second.frames()).toEqual([RESUME, ABORT])
    expect(await settledState(outcome)).toBe('pending')
    expect(session.inFlight).toBe(true)
  })

  it('marks done stopped after abort_ack stopping', async () => {
    const { session, events, outcome, socket } = await readyRunning()
    callStop(session, 'turn-1')
    socket.emit({ type: 'abort_ack', turn_id: 'turn-1', state: 'stopping' })
    callStop(session, 'turn-1')
    expect(abortFrames(socket)).toEqual([ABORT])
    expect(await settledState(outcome)).toBe('pending')
    await vi.advanceTimersByTimeAsync(10_000)
    await settle()
    expect(FakeSocket.all).toHaveLength(1)
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 9, resume_seq: 9 })
    expect(events.at(-1)).toEqual({ type: 'done', version: 9, stopped: true })
    expect(await settledState(outcome)).toBe('resolved')
  })

  it('marks done stopped when turn_end reason is aborted', async () => {
    const { session, events, outcome } = await readyRunning()
    callStop(session, 'turn-1')
    socketEmitEnd(session)
    expect(events.at(-1)).toEqual({ type: 'done', version: 9, stopped: true })
    expect(await settledState(outcome)).toBe('resolved')
    await vi.advanceTimersByTimeAsync(10_000)
    await settle()
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('does not mark done stopped after abort_ack ended', async () => {
    const { session, events, outcome, socket } = await readyRunning()
    callStop(session, 'turn-1')
    expect(abortFrames(socket)).toEqual([ABORT])
    socket.emit({ type: 'abort_ack', turn_id: 'turn-1', state: 'ended' })
    expect(await settledState(outcome)).toBe('pending')
    await vi.advanceTimersByTimeAsync(10_000)
    await settle()
    expect(FakeSocket.all).toHaveLength(1)
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 9, resume_seq: 9 })
    expect(events.at(-1)).toEqual({ type: 'done', version: 9 })
    expect(events.at(-1)).not.toHaveProperty('stopped')
    expect(await settledState(outcome)).toBe('resolved')
  })

  it('rejects the open turn with a busy ChatTurnError on turn_busy', async () => {
    const { session, outcome, socket } = await readyRunning()
    socket.emit({ type: 'error', code: 'turn_busy', message: 'A turn is already running.', turn_id: 'other' })
    expect(await settledState(outcome)).toBe('pending')
    socket.emit({ type: 'error', code: 'turn_busy', message: 'A turn is already running.', turn_id: 'turn-1' })
    const error = await settledState(outcome)
    expect(error).toBeInstanceOf(ChatTurnError)
    expect(kindOf(error)).toBe('busy')
    expect(session.inFlight).toBe(false)
  })

  it('does not send abort when the lifecycle goes background and then foreground', async () => {
    const life = fakeLifecycle()
    const { session } = makeSession({ lifecycle: life.lifecycle })
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 7, { turn_id: 'turn-1', status: 'running' })
    life.set(false)
    life.set(true)
    await settle()
    expect(abortFrames(socket)).toEqual([])
    expect(FakeSocket.all).toHaveLength(1)
    expect(socket.readyState).toBe(1)
    callStop(session, 'turn-1')
    expect(abortFrames(socket)).toEqual([ABORT])
    expect(await settledState(outcome)).toBe('pending')
  })
})

function socketEmitEnd(session: { stop?: (turnId: string) => void }): void {
  const socket = latest()
  void session
  socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 9, resume_seq: 9, reason: 'aborted' })
}
