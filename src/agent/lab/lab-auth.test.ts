import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOW_S, latest, makeSession, settle } from '../../lib/chat/stream/direct-test-kit'
import { labAuth } from './lab-auth'

const NOW_MS = NOW_S * 1000

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('labAuth (N21-D42)', () => {
  it('labAuth gives a token that is valid for one hour', async () => {
    const auth = labAuth(() => NOW_MS)
    const expected = { kind: 'token', token: 'agent-lab', expiresAt: NOW_S + 3600 }
    expect(await auth.token('agent-lab-user')).toEqual(expected)
    expect(await auth.forceRefresh('agent-lab-user')).toEqual(expected)
    const { session } = makeSession({ auth, userId: 'agent-lab-user', now: () => NOW_MS })
    session.preconnect()
    await settle()
    const socket = latest()
    expect(socket.headers).toEqual({ Authorization: 'Bearer agent-lab' })
    socket.ready()
    expect(socket.frames()).toEqual([{ type: 'resume', last_seq: 0 }])
    session.close()
  })
})
