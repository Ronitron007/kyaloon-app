import { readDeviceValue, removeDeviceValue, writeDeviceValue } from './secure-store-adapter'

const LAST_ACTIVE_KEY = 'kyaloon_last_active_chat_id'

/** Older builds kept a copy of the profile (health data) on the phone. The server copy is now the only copy. */
const LEGACY_PROFILE_KEY = 'kyaloon_user_profile'

interface LastActiveChat {
  user_id: string
  chat_id: string
}

/** The chat that the app opens at launch. A different account does not get it. */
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

/**
 * Removes the device state of a signed-in account that left.
 * Add each new per-account key here. If you do not, the key survives a sign-out.
 */
export async function clearAccountDeviceState(): Promise<void> {
  await forgetLastActiveChat()
}

/** The app calls this at each start, with or without a session, so an old copy cannot outlive a lost session. */
export async function removeLegacyDeviceProfile(): Promise<void> {
  await removeDeviceValue(LEGACY_PROFILE_KEY)
}
