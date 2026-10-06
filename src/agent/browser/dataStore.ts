// Node 12, spec 6.1: one WKWebsiteDataStore per Kyaloon user, named by a random UUID
// in SecureStore. The UUID is never the auth user ID.

export const DATA_STORE_KEY = 'agent_browser_data_store_id'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The two SecureStore methods this module needs. */
export interface KeyStore {
  getItemAsync(key: string): Promise<string | null>
  setItemAsync(key: string, value: string): Promise<void>
}

/** Returns the stored data store ID. Makes and stores a new one when it is missing or not a UUID. */
export async function loadDataStoreId(store: KeyStore, newId: () => string): Promise<string> {
  const stored = await store.getItemAsync(DATA_STORE_KEY)
  if (stored !== null && UUID.test(stored)) return stored
  const id = newId()
  if (!UUID.test(id)) throw new Error('agent browser: newId must return a UUID')
  await store.setItemAsync(DATA_STORE_KEY, id)
  return id
}
