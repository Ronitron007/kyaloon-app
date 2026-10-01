import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { leavesSignedInAccount } from './lib/auth-user'
import type { UserProfile } from './lib/chat-types'
import {
  clearAccountDeviceState,
  LAST_ACTIVE_KEY,
  readLocalProfile,
  readStored,
  writeLocalProfile,
  writeStored,
} from './lib/device-store'
import { syncProfileAfterSignIn } from './lib/profile-sync'

// The Keychain is the only native part. A map takes its place.
const { keychain } = vi.hoisted(() => ({ keychain: new Map<string, string>() }))

vi.mock('./lib/secure-store-adapter', () => ({
  readDeviceValue: async (key: string) => keychain.get(key) ?? null,
  writeDeviceValue: async (key: string, value: string) => { keychain.set(key, value) },
  removeDeviceValue: async (key: string) => { keychain.delete(key) },
}))

const accountProfile: UserProfile = {
  name: 'Asha',
  age: 41,
  gender: 'female',
  goals: ['better sleep'],
  activity_level: 'light',
  medications: 'metformin',
  medical_conditions: 'type 2 diabetes',
}

const nextAccountServerProfile: UserProfile = {
  name: 'Meera',
  age: 52,
  gender: 'female',
  goals: ['joint health'],
  activity_level: 'sedentary',
}

const profileUrl = 'https://api.test/api/user/profile'
const notCancelled = () => false

interface SentRequest {
  method: string
  url: string
  authorization: string | null
  body: unknown
}

let sent: SentRequest[] = []

/** GET /user/profile gets `answer`. PUT /user/profile succeeds. Each request goes into `sent`. */
function stubProfileServer(answer: () => Promise<Response>) {
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    sent.push({
      method,
      url: String(input),
      authorization: new Headers(init?.headers).get('Authorization'),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    })
    if (method === 'GET') return answer()
    return new Response(null, { status: 204 })
  })
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

beforeEach(() => {
  keychain.clear()
  sent = []
  vi.stubEnv('EXPO_PUBLIC_API_URL', 'https://api.test/api')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('which auth changes clear the account state', () => {
  it.each([
    { change: 'app start with no session', previous: undefined, next: null, clears: false },
    { change: 'app start with a session', previous: undefined, next: 'user-a', clears: false },
    { change: 'a sign-in from the signed-out state', previous: null, next: 'user-a', clears: false },
    { change: 'a token refresh', previous: 'user-a', next: 'user-a', clears: false },
    { change: 'sign-out', previous: 'user-a', next: null, clears: true },
    { change: 'a switch to another account', previous: 'user-a', next: 'user-b', clears: true },
  ])('$change: clears is $clears', ({ previous, next, clears }) => {
    expect(leavesSignedInAccount(previous, next)).toBe(clears)
  })
})

describe('sign-out clears the device state of the account', () => {
  it('leaves no profile on the device', async () => {
    await writeLocalProfile(accountProfile)
    await clearAccountDeviceState()
    expect(await readLocalProfile()).toBeNull()
  })

  it('forgets the last chat of the account', async () => {
    await writeStored(LAST_ACTIVE_KEY, 'chat-of-user-a')
    await clearAccountDeviceState()
    expect(await readStored(LAST_ACTIVE_KEY)).toBeNull()
  })

})

describe('profile sync at sign-in', () => {
  it('uploads the device profile to an account that has no server profile', async () => {
    await writeLocalProfile(accountProfile)
    stubProfileServer(async () => jsonResponse({ profile: null }))

    await syncProfileAfterSignIn('token-a', notCancelled)

    expect(sent).toContainEqual({ method: 'PUT', url: profileUrl, authorization: 'Bearer token-a', body: accountProfile })
  })

  it('does not give the profile of a signed-out account to the next account', async () => {
    await writeLocalProfile(accountProfile)
    await clearAccountDeviceState()
    stubProfileServer(async () => jsonResponse({ profile: null }))

    await syncProfileAfterSignIn('token-b', notCancelled)

    expect(sent.filter(request => request.method === 'PUT')).toEqual([])
  })

  it('keeps the older server profile of the next account', async () => {
    await writeLocalProfile(accountProfile)
    await clearAccountDeviceState()
    stubProfileServer(async () => jsonResponse({ profile: nextAccountServerProfile, updated_at: '2026-01-01T00:00:00.000Z' }))

    await syncProfileAfterSignIn('token-b', notCancelled)

    expect(sent.filter(request => request.method === 'PUT')).toEqual([])
    expect((await readLocalProfile())?.data).toEqual(nextAccountServerProfile)
  })

  it('writes no profile when the account signs out during the profile request', async () => {
    let answer: (response: Response) => void = () => {}
    stubProfileServer(() => new Promise<Response>(resolve => { answer = resolve }))
    let signedOut = false

    const sync = syncProfileAfterSignIn('token-a', () => signedOut)
    signedOut = true
    await clearAccountDeviceState()
    answer(jsonResponse({ profile: accountProfile, updated_at: '2026-10-01T00:00:00.000Z' }))
    await sync

    expect(await readLocalProfile()).toBeNull()
  })
})
