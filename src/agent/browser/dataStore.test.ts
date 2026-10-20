import { describe, expect, it } from 'vitest'
import {
  BROWSER_LAB_DATA_STORE_KEY,
  loadDataStoreId,
  loadUserDataStore,
  mountedDataStoreId,
  userDataStoreKey,
  type KeyStore,
} from './dataStore'
import { AGENT_LAB_DATA_STORE_KEY } from '../lab/lab-driver'

const STORED = '0f8fad5b-d9cb-469f-a165-70867728950e'

function memoryStore(initial: ReadonlyArray<readonly [string, string]> = []): KeyStore & { values: Map<string, string> } {
  const values = new Map<string, string>(initial)
  return {
    values,
    getItemAsync: async (key) => values.get(key) ?? null,
    setItemAsync: async (key, value) => {
      values.set(key, value)
    },
  }
}

function idSource() {
  let next = 0
  return () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`
}

describe('data store ID', () => {
  it('keeps a stored UUID', async () => {
    const store = memoryStore([[BROWSER_LAB_DATA_STORE_KEY, STORED]])
    expect(await loadDataStoreId(store, BROWSER_LAB_DATA_STORE_KEY, idSource())).toBe(STORED)
  })

  it('makes and stores a UUID when none is stored', async () => {
    const store = memoryStore()
    const id = await loadDataStoreId(store, BROWSER_LAB_DATA_STORE_KEY, idSource())
    expect(id).toBe('00000000-0000-4000-8000-000000000001')
    expect(store.values.get(BROWSER_LAB_DATA_STORE_KEY)).toBe(id)
  })

  it('replaces a stored value that is not a UUID', async () => {
    const store = memoryStore([[BROWSER_LAB_DATA_STORE_KEY, 'user-123']])
    expect(await loadDataStoreId(store, BROWSER_LAB_DATA_STORE_KEY, idSource())).toBe('00000000-0000-4000-8000-000000000001')
  })
})

describe('one data store per account (AO13)', () => {
  it('gives two accounts on one phone two stores, and each account keeps its own store', async () => {
    const store = memoryStore()
    const newId = idSource()
    const a = await loadUserDataStore(store, 'user-a', newId)
    const b = await loadUserDataStore(store, 'user-b', newId)
    expect(a).toEqual({ userId: 'user-a', id: '00000000-0000-4000-8000-000000000001' })
    expect(b).toEqual({ userId: 'user-b', id: '00000000-0000-4000-8000-000000000002' })
    expect(await loadUserDataStore(store, 'user-a', newId)).toEqual(a)
    expect(await loadUserDataStore(store, 'user-b', newId)).toEqual(b)
  })

  it('never gives an account the store of the labs', async () => {
    const store = memoryStore([
      [BROWSER_LAB_DATA_STORE_KEY, STORED],
      [AGENT_LAB_DATA_STORE_KEY, '9b2f4c1e-7d3a-4e8b-a1c6-5f0d2e9b8a74'],
    ])
    const user = await loadUserDataStore(store, 'user-a', idSource())
    expect(user?.id).toBe('00000000-0000-4000-8000-000000000001')
    expect(AGENT_LAB_DATA_STORE_KEY).not.toBe(BROWSER_LAB_DATA_STORE_KEY)
    expect([BROWSER_LAB_DATA_STORE_KEY, AGENT_LAB_DATA_STORE_KEY]).not.toContain(userDataStoreKey('user-a'))
  })

  it('gives no store to a user ID that is not a safe keychain key, and writes nothing', async () => {
    const store = memoryStore()
    expect(await loadUserDataStore(store, 'a/b', idSource())).toBeNull()
    expect(await loadUserDataStore(store, '', idSource())).toBeNull()
    expect(userDataStoreKey('a.b')).toBeNull()
    expect(store.values.size).toBe(0)
  })

  it('mounts the loaded store only for the account that loaded it', () => {
    const loaded = { userId: 'user-a', id: STORED }
    expect(mountedDataStoreId(loaded, 'user-a')).toBe(STORED)
    expect(mountedDataStoreId(loaded, 'user-b')).toBeNull()
    expect(mountedDataStoreId(loaded, null)).toBeNull()
    expect(mountedDataStoreId(null, 'user-a')).toBeNull()
  })
})
