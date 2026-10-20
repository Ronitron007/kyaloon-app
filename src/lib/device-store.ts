import { userDataStoreKey } from '../agent/browser/dataStore'
import { readDeviceValue, removeDeviceValue, writeDeviceValue } from './secure-store-adapter'

const LAST_ACTIVE_KEY = 'kyaloon_last_active_chat_id'

const LEGACY_PROFILE_KEY = 'kyaloon_user_profile'

interface LastActiveChat {
  user_id: string
  chat_id: string
}

export async function readLastActiveChat(userId: string): Promise<string | null> {
  const raw = await readDeviceValue(LAST_ACTIVE_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<LastActiveChat> | null
    return parsed?.user_id === userId && typeof parsed.chat_id === 'string' ? parsed.chat_id : null
  } catch {
    return null
  }
}

export async function writeLastActiveChat(userId: string, chatId: string): Promise<void> {
  const value: LastActiveChat = { user_id: userId, chat_id: chatId }
  await writeDeviceValue(LAST_ACTIVE_KEY, JSON.stringify(value))
}

export async function forgetLastActiveChat(): Promise<void> {
  await removeDeviceValue(LAST_ACTIVE_KEY)
}

export async function clearAccountDeviceState(userId: string | null): Promise<void> {
  await forgetLastActiveChat()
  const dataStoreKey = userId === null ? null : userDataStoreKey(userId)
  if (dataStoreKey !== null) await removeDeviceValue(dataStoreKey)
}

export async function removeLegacyDeviceProfile(): Promise<void> {
  await removeDeviceValue(LEGACY_PROFILE_KEY)
}
