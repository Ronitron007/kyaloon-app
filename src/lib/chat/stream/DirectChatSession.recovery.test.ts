import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatTurnError } from './DirectChatSession'
import { CHAT_ID, FakeSocket, NOW_S, complete, latest, makeSession, settle, startTurn } from './direct-test-kit'

beforeEach(() => { vi.useFakeTimers({ now: NOW_S * 1000 }) })
afterEach(() => { vi.useRealTimers() })

function kindOf(value: unknown): string | null {
  return value instanceof ChatTurnError ? value.kind : null
}

describe('auth recovery (spec 1 section 9)', () => {
  it('refreshes once after 4401 and resumes the same turn with the new token', async () => {
    const { session, auth } = makeSession()
    startTurn(session, 'hi', 7)
    await settle()
    const first = latest()
    first.ready()
    complete(first, 7, { turn_id: 'turn-1', status: 'not_found' })
    first.serverClose(4401, 'auth_expired')
    await settle()
    expect(auth.forceRefresh).toHaveBeenCalledOnce()
    const second = latest()
    expect(second).not.toBe(first)
    expect(second.headers.Authorization).toBe('Bearer jwt-2')
    second.ready()
    expect(second.frames()).toEqual([{ type: 'resume', last_seq: 7, turn_id: 'turn-1' }])
  })

  it('shows sign-in after a second 4401 in one recovery cycle', async () => {
    const { session, onAuthFailed } = makeSession()
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    latest().serverClose(4401)
    await settle()
    latest().serverClose(4401)
    await settle()
    expect(kindOf(await outcome)).toBe('auth')
    expect(onAuthFailed).toHaveBeenCalledOnce()
  })

  it('treats a refresh that fails on the network as a retry, not as a sign-out', async () => {
    const { session, auth, onAuthFailed } = makeSession()
    auth.forceRefresh.mockResolvedValueOnce({ kind: 'unavailable' })
    startTurn(session, 'hi', 7)
    await settle()
    latest().serverClose(4401)
    await settle()
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1000)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
    expect(onAuthFailed).not.toHaveBeenCalled()
  })
})

describe('close codes', () => {
  it('stops on 4403 and does not retry', async () => {
    const { session } = makeSession()
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    latest().ready()
    latest().serverClose(4403)
    expect(kindOf(await outcome)).toBe('unavailable')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('waits the seconds in the 4429 close reason', async () => {
    const { session } = makeSession()
    startTurn(session, 'hi', 7)
    await settle()
    latest().ready()
    latest().serverClose(4429, '12')
    await vi.advanceTimersByTimeAsync(11_999)
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
  })

  it('stops on 1008 and does not send the turn again', async () => {
    const { session } = makeSession()
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 7, { turn_id: 'turn-1', status: 'not_found' })
    socket.serverClose(1008)
    expect(kindOf(await outcome)).toBe('invalid')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('retries a transient close at 1, 2 and 5 seconds, then offers a retry', async () => {
    const { session } = makeSession()
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    latest().ready()
    latest().serverClose(1006)
    for (const delay of [1000, 2000, 5000]) {
      await vi.advanceTimersByTimeAsync(delay - 1)
      const count = FakeSocket.all.length
      await vi.advanceTimersByTimeAsync(1)
      await settle()
      expect(FakeSocket.all).toHaveLength(count + 1)
      latest().ready()
      latest().serverClose(1011)
    }
    expect(kindOf(await outcome)).toBe('retryable')
  })
})

describe('opaque upgrade failure', () => {
  it('retries after 1 second when the session has no access check (phase 1)', async () => {
    const { session } = makeSession({ checkAccess: undefined })
    startTurn(session, 'hi', 7)
    await settle()
    latest().serverClose(1006)
    await vi.advanceTimersByTimeAsync(999)
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
  })

  it('calls the access check once per cycle with the same token, then retries', async () => {
    const { session, checkAccess } = makeSession()
    startTurn(session, 'hi', 7)
    await settle()
    latest().serverClose(1006)
    await settle()
    expect(checkAccess).toHaveBeenCalledWith(CHAT_ID, 'jwt-1')
    await vi.advanceTimersByTimeAsync(1000)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
    latest().serverClose(1006)
    await settle()
    expect(checkAccess).toHaveBeenCalledOnce()
  })

  it('ends the turn as unavailable when the access check finds no chat', async () => {
    const { session, checkAccess } = makeSession()
    checkAccess.mockResolvedValueOnce({ kind: 'unavailable' })
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    latest().serverClose(1006)
    expect(kindOf(await outcome)).toBe('unavailable')
  })

  it('refreshes once when the access check gives 401', async () => {
    const { session, checkAccess, auth } = makeSession()
    checkAccess.mockResolvedValueOnce({ kind: 'auth' })
    startTurn(session, 'hi', 7)
    await settle()
    latest().serverClose(1006)
    await settle()
    expect(auth.forceRefresh).toHaveBeenCalledOnce()
    expect(FakeSocket.all).toHaveLength(2)
  })
})

describe('setup deadline', () => {
  it('closes a socket with no resume_complete after 15 seconds and retries', async () => {
    const { session } = makeSession()
    startTurn(session, 'hi', 7)
    await settle()
    const first = latest()
    first.ready()
    await vi.advanceTimersByTimeAsync(14_999)
    expect(first.readyState).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(first.readyState).toBe(3)
    await vi.advanceTimersByTimeAsync(1000)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
  })
})

describe('invalid_cursor', () => {
  it('reloads the cursor once from the history get and resumes from it', async () => {
    const { session, fetchResumeSeq } = makeSession()
    fetchResumeSeq.mockResolvedValueOnce(5)
    startTurn(session, 'hi', 70)
    await settle()
    const first = latest()
    first.ready()
    first.emit({ type: 'error', code: 'invalid_cursor', message: 'bad cursor' })
    await settle()
    expect(fetchResumeSeq).toHaveBeenCalledOnce()
    const second = latest()
    expect(second).not.toBe(first)
    second.ready()
    expect(second.frames()).toEqual([{ type: 'resume', last_seq: 5, turn_id: 'turn-1' }])
  })
})
