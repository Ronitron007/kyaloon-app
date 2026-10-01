import { readDeviceValue, removeDeviceValue, writeDeviceValue } from './secure-store-adapter'
import type { StoredUserProfile, UserProfile } from './chat-types'

const PROFILE_KEY = 'kyaloon_user_profile'
export const LAST_ACTIVE_KEY = 'kyaloon_last_active_chat_id'

export async function readStored(key: string): Promise<string | null> {
  return readDeviceValue(key)
}

export async function writeStored(key: string, value: string): Promise<void> {
  await writeDeviceValue(key, value)
}

export async function removeStored(key: string): Promise<void> {
  await removeDeviceValue(key)
}

export async function readLocalProfile(): Promise<StoredUserProfile | null> {
  const raw = await readStored(PROFILE_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as StoredUserProfile
    if (!parsed?.data) return null
    return parsed
  } catch {
    return null
  }
}

export async function writeLocalProfile(data: UserProfile): Promise<void> {
  const stored: StoredUserProfile = { data, updated_at: new Date().toISOString() }
  await writeStored(PROFILE_KEY, JSON.stringify(stored))
}

/**
 * Removes the device state of a signed-in account that left.
 * The profile holds health data. The next account must not get it.
 */
export async function clearAccountDeviceState(): Promise<void> {
  await Promise.all([
    removeStored(PROFILE_KEY),
    removeStored(LAST_ACTIVE_KEY),
  ])
}
