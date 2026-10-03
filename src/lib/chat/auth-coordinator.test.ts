import { describe, expect, it, vi } from 'vitest'
import { createChatAuth, type AuthSource, type AuthSourceResult } from './auth-coordinator'

const NOW = 1_800_000_000_000

function session(userId: string, token: string, secondsLeft: number): AuthSourceResult {
  return { kind: 'session', session: { userId, accessToken: token, expiresAt: NOW / 1000 + secondsLeft } }
}

function source(current: AuthSourceResult, refreshed: AuthSourceResult = current) {
  const getSession = vi.fn(async () => current)
  const refreshSession = vi.fn(async () => refreshed)
  const value: AuthSource = { getSession, refreshSession }
  return { value, getSession, refreshSession }
}

describe('createChatAuth', () => {
  it('gives the current token when it stays valid for 60 seconds or more', async () => {
    const s = source(session('u1', 'jwt-a', 60))
    const auth = createChatAuth(s.value, () => NOW)
    expect(await auth.token('u1')).toEqual({ kind: 'token', token: 'jwt-a', expiresAt: NOW / 1000 + 60 })
    expect(s.refreshSession).not.toHaveBeenCalled()
  })

  it('refreshes first when the token expires within 60 seconds', async () => {
    const s = source(session('u1', 'jwt-old', 59), session('u1', 'jwt-new', 3600))
    const auth = createChatAuth(s.value, () => NOW)
    expect(await auth.token('u1')).toMatchObject({ kind: 'token', token: 'jwt-new' })
    expect(s.refreshSession).toHaveBeenCalledOnce()
  })

  it('gives a short-lived refreshed token and does not refresh again', async () => {
    const s = source(session('u1', 'jwt-old', 10), session('u1', 'jwt-short', 30))
    const auth = createChatAuth(s.value, () => NOW)
    expect(await auth.token('u1')).toMatchObject({ kind: 'token', token: 'jwt-short' })
    expect(s.refreshSession).toHaveBeenCalledOnce()
  })

  it('shares one forced refresh between concurrent callers', async () => {
    let finish: (value: AuthSourceResult) => void = () => {}
    const refreshSession = vi.fn(() => new Promise<AuthSourceResult>(resolve => { finish = resolve }))
    const auth = createChatAuth({ getSession: async () => session('u1', 'a', 3600), refreshSession }, () => NOW)
    const calls = [auth.forceRefresh('u1'), auth.forceRefresh('u1'), auth.forceRefresh('u1')]
    finish(session('u1', 'jwt-shared', 3600))
    const results = await Promise.all(calls)
    expect(refreshSession).toHaveBeenCalledOnce()
    expect(results.every(result => result.kind === 'token' && result.token === 'jwt-shared')).toBe(true)
  })

  it('starts a new forced refresh after the previous one ends', async () => {
    const s = source(session('u1', 'a', 3600), session('u1', 'b', 3600))
    const auth = createChatAuth(s.value, () => NOW)
    await auth.forceRefresh('u1')
    await auth.forceRefresh('u1')
    expect(s.refreshSession).toHaveBeenCalledTimes(2)
  })

  it('reports wrong_user when the session belongs to another account', async () => {
    const s = source(session('u2', 'jwt-b', 3600))
    const auth = createChatAuth(s.value, () => NOW)
    expect(await auth.token('u1')).toEqual({ kind: 'wrong_user' })
    expect(await auth.forceRefresh('u1')).toEqual({ kind: 'wrong_user' })
  })

  it('passes signed_out and unavailable through, and maps a thrown error to unavailable', async () => {
    expect(await createChatAuth(source({ kind: 'signed_out' }).value).token('u1')).toEqual({ kind: 'signed_out' })
    expect(await createChatAuth(source({ kind: 'unavailable' }).value).token('u1')).toEqual({ kind: 'unavailable' })
    const throwing: AuthSource = {
      getSession: async () => { throw new Error('offline') },
      refreshSession: async () => { throw new Error('offline') },
    }
    expect(await createChatAuth(throwing).token('u1')).toEqual({ kind: 'unavailable' })
    expect(await createChatAuth(throwing).forceRefresh('u1')).toEqual({ kind: 'unavailable' })
  })
})
