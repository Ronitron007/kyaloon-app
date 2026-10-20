import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadUserDataStore, type KeyStore } from './agent/browser/dataStore'
import { leavesSignedInAccount } from './lib/auth-user'
import {
  clearAccountDeviceState,
  readLastActiveChat,
  removeLegacyDeviceProfile,
  writeLastActiveChat,
} from './lib/device-store'

const { keychain } = vi.hoisted(() => ({ keychain: new Map<string, string>() }))

vi.mock('./lib/secure-store-adapter', () => ({
  readDeviceValue: async (key: string) => keychain.get(key) ?? null,
  writeDeviceValue: async (key: string, value: string) => { keychain.set(key, value) },
  removeDeviceValue: async (key: string) => { keychain.delete(key) },
}))

const legacyDeviceProfile = JSON.stringify({
  data: { name: 'Asha', age: 41, gender: 'female', goals: ['better sleep'], activity_level: 'light' },
  updated_at: '2026-10-01T09:00:00.000Z',
})

beforeEach(() => {
  keychain.clear()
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

describe('last open chat', () => {
  it('reopens for the same account', async () => {
    await writeLastActiveChat('user-a', 'chat-1')
    expect(await readLastActiveChat('user-a')).toBe('chat-1')
  })

  it('does not reopen for a different account', async () => {
    await writeLastActiveChat('user-a', 'chat-1')
    expect(await readLastActiveChat('user-b')).toBeNull()
  })

  it('ignores a plain chat id that an older build stored', async () => {
    keychain.set('kyaloon_last_active_chat_id', 'chat-1')
    expect(await readLastActiveChat('user-a')).toBeNull()
  })

  it('is gone after the account leaves', async () => {
    await writeLastActiveChat('user-a', 'chat-1')
    await clearAccountDeviceState('user-a')
    expect(await readLastActiveChat('user-a')).toBeNull()
  })
})

describe('the agent browser store of an account (AO13)', () => {
  const keychainStore: KeyStore = {
    getItemAsync: async (key) => keychain.get(key) ?? null,
    setItemAsync: async (key, value) => { keychain.set(key, value) },
  }
  let next = 0
  const newId = () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`

  it('is forgotten when the account leaves, and the next sign-in of that account gets a new store', async () => {
    const before = await loadUserDataStore(keychainStore, 'user-a', newId)
    await clearAccountDeviceState('user-a')
    const after = await loadUserDataStore(keychainStore, 'user-a', newId)
    expect(after?.id).not.toBe(before?.id)
  })

  it('stays for the other accounts on the phone', async () => {
    const other = await loadUserDataStore(keychainStore, 'user-b', newId)
    await loadUserDataStore(keychainStore, 'user-a', newId)
    await clearAccountDeviceState('user-a')
    expect(await loadUserDataStore(keychainStore, 'user-b', newId)).toEqual(other)
  })
})

describe('device profile from older builds', () => {
  it('is removed at app start, also when no account has a session', async () => {
    keychain.set('kyaloon_user_profile', legacyDeviceProfile)
    await removeLegacyDeviceProfile()
    expect(keychain.has('kyaloon_user_profile')).toBe(false)
  })
})
