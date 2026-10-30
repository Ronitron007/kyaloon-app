import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeSocket, NOW_S, complete, latest, makeSession, settle, startTurn } from './direct-test-kit'

beforeEach(() => { vi.useFakeTimers({ now: NOW_S * 1000 }) })
afterEach(() => { vi.useRealTimers() })

function sentTurnIds(session: object): string[] {
  return [...(session as unknown as { sentTurnIds: Set<string> }).sentTurnIds]
}

function wrote(session: object, value: unknown): boolean {
  const api = session as unknown as {
    conn: { socket: FakeSocket | null }
    sendJson(conn: object, value: unknown): boolean
  }
  return api.sendJson(api.conn, value)
}

async function readyConnection() {
  const { session } = makeSession()
  session.preconnect(7)
  await settle()
  const socket = latest()
  socket.ready()
  complete(socket, 7, null)
  return { session, socket }
}

describe('failed socket write (R-P0-6)', () => {
  it('treats a throwing socket write as a lost connection and resends the user_msg once after resume', async () => {
    const { session, socket } = await readyConnection()
    socket.send = () => { throw new Error('write failed') }
    const { outcome } = startTurn(session, 'hi', 7)
    void outcome.then(() => undefined, () => undefined)
    expect(sentTurnIds(session)).not.toContain('turn-1')
    expect(socket.frames().some(frame => frame.type === 'user_msg')).toBe(false)
    expect(session.inFlight).toBe(true)
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(999)
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
    expect(socket.closedWith).toEqual({ code: 1000, reason: 'lost' })
    expect(sentTurnIds(session)).not.toContain('turn-1')
    expect(session.inFlight).toBe(true)
    const next = latest()
    expect(next).not.toBe(socket)
    next.ready()
    expect(next.frames()).toEqual([{ type: 'resume', last_seq: 7, turn_id: 'turn-1' }])
    complete(next, 7, { turn_id: 'turn-1', status: 'not_found' })
    expect(next.frames()).toEqual([
      { type: 'resume', last_seq: 7, turn_id: 'turn-1' },
      { type: 'user_msg', turn_id: 'turn-1', content: [{ type: 'text', text: 'hi' }] },
    ])
    expect(sentTurnIds(session)).toContain('turn-1')
  })

  it('treats a socket that is not open as a lost connection and resends the user_msg once after resume', async () => {
    const { session, socket } = await readyConnection()
    const sentBefore = socket.sent.length
    socket.readyState = 0
    const { outcome } = startTurn(session, 'hi', 7)
    void outcome.then(() => undefined, () => undefined)
    expect(sentTurnIds(session)).not.toContain('turn-1')
    expect(socket.sent.length).toBe(sentBefore)
    expect(session.inFlight).toBe(true)
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(999)
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
    expect(socket.closedWith).toEqual({ code: 1000, reason: 'lost' })
    expect(session.inFlight).toBe(true)
    const next = latest()
    expect(next).not.toBe(socket)
    next.ready()
    complete(next, 7, { turn_id: 'turn-1', status: 'not_found' })
    expect(next.frames()).toEqual([
      { type: 'resume', last_seq: 7, turn_id: 'turn-1' },
      { type: 'user_msg', turn_id: 'turn-1', content: [{ type: 'text', text: 'hi' }] },
    ])
    expect(sentTurnIds(session)).toContain('turn-1')
  })

  it('returns true from sendJson only when an open socket accepts the write', async () => {
    const { session, socket } = await readyConnection()
    const marker = { type: 'ping', n: 1 }
    expect(wrote(session, marker)).toBe(true)
    expect(socket.frames().at(-1)).toEqual(marker)
    const written = socket.sent.length
    socket.send = () => { throw new Error('write failed') }
    expect(wrote(session, { type: 'ping', n: 2 })).toBe(false)
    expect(socket.sent.length).toBe(written)
    expect(socket.readyState).toBe(1)
    expect(FakeSocket.all).toHaveLength(1)
    socket.send = (data: string) => { socket.sent.push(data) }
    socket.readyState = 2
    expect(wrote(session, { type: 'ping', n: 3 })).toBe(false)
    expect(socket.sent.length).toBe(written)
    const api = session as unknown as { conn: { socket: FakeSocket | null } }
    api.conn.socket = null
    expect(wrote(session, { type: 'ping', n: 4 })).toBe(false)
  })
})
