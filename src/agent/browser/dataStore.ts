export const BROWSER_LAB_DATA_STORE_KEY = 'agent_browser_data_store_id'

export const AGENT_LAB_DATA_STORE_KEY = 'agent_browser_data_store_id.agent_lab'

const USER_KEY_PREFIX = 'agent_browser_data_store_id.user.'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const KEYCHAIN_SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/

export interface KeyStore {
  getItemAsync(key: string): Promise<string | null>
  setItemAsync(key: string, value: string): Promise<void>
}

export interface LoadedDataStore {
  readonly userId: string
  readonly id: string
}

export function userDataStoreKey(userId: string): string | null {
  return KEYCHAIN_SAFE_ID.test(userId) ? `${USER_KEY_PREFIX}${userId}` : null
}

export async function loadDataStoreId(store: KeyStore, key: string, newId: () => string): Promise<string> {
  const stored = await store.getItemAsync(key)
  if (stored !== null && UUID.test(stored)) return stored
  const id = newId()
  if (!UUID.test(id)) throw new Error('agent browser: newId must return a UUID')
  await store.setItemAsync(key, id)
  return id
}

export async function loadUserDataStore(store: KeyStore, userId: string, newId: () => string): Promise<LoadedDataStore | null> {
  const key = userDataStoreKey(userId)
  if (key === null) return null
  return { userId, id: await loadDataStoreId(store, key, newId) }
}

export function mountedDataStoreId(loaded: LoadedDataStore | null, userId: string | null): string | null {
  return loaded !== null && loaded.userId === userId ? loaded.id : null
}
