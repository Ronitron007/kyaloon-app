import * as Crypto from 'expo-crypto'
import { formatGuestUserId, GUEST_ID_STORAGE_KEY } from './guest-id'
import { readDeviceValue, removeDeviceValue, writeDeviceValue } from './secure-store-adapter'
import type { StoredUserProfile, UserProfile } from './chat-types'

const PROFILE_KEY = 'kyaloon_user_profile'
export const LAST_ACTIVE_KEY = 'kyaloon_last_active_chat_id'
export const GUEST_LAST_ACTIVE_KEY = 'kyaloon_guest_last_active_chat_id'
export const CHAT_RETURN_INTENT_KEY = 'kyaloon_chat_return_intent'
export const CHAT_RETURN_INTENT_TTL_MS = 15 * 60 * 1000

let memoryGuestId: string | null = null

export function getGuestUserId(): string {
  if (memoryGuestId) return memoryGuestId
  memoryGuestId = formatGuestUserId(Crypto.randomUUID())
  void writeDeviceValue(GUEST_ID_STORAGE_KEY, memoryGuestId)
  return memoryGuestId
}

export async function hydrateGuestId(): Promise<string> {
  if (memoryGuestId) return memoryGuestId
  const stored = await readDeviceValue(GUEST_ID_STORAGE_KEY)
  if (stored && stored.startsWith('temp-')) {
    memoryGuestId = stored
    return stored
  }
  memoryGuestId = formatGuestUserId(Crypto.randomUUID())
  await writeDeviceValue(GUEST_ID_STORAGE_KEY, memoryGuestId)
  return memoryGuestId
}

export async function clearGuestUserId(): Promise<void> {
  memoryGuestId = null
  await removeDeviceValue(GUEST_ID_STORAGE_KEY)
}

export async function readStored(key: string): Promise<string | null> {
  return readDeviceValue(key)
}

export async function writeStored(key: string, value: string): Promise<void> {
  await writeDeviceValue(key, value)
}

export async function removeStored(key: string): Promise<void> {
  await removeDeviceValue(key)
}

export interface ChatReturnIntent {
  openDrawer: true
  guestChatId: string
  createdAt: number
}

export async function readChatReturnIntent(now = Date.now()): Promise<ChatReturnIntent | null> {
  const raw = await readStored(CHAT_RETURN_INTENT_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<ChatReturnIntent>
    if (parsed.openDrawer !== true || typeof parsed.guestChatId !== 'string' || typeof parsed.createdAt !== 'number') {
      await removeStored(CHAT_RETURN_INTENT_KEY)
      return null
    }
    if (now - parsed.createdAt > CHAT_RETURN_INTENT_TTL_MS) {
      await removeStored(CHAT_RETURN_INTENT_KEY)
      return null
    }
    return { openDrawer: true, guestChatId: parsed.guestChatId, createdAt: parsed.createdAt }
  } catch {
    await removeStored(CHAT_RETURN_INTENT_KEY)
    return null
  }
}

export async function writeChatReturnIntent(guestChatId: string): Promise<void> {
  const intent: ChatReturnIntent = { openDrawer: true, guestChatId, createdAt: Date.now() }
  await writeStored(CHAT_RETURN_INTENT_KEY, JSON.stringify(intent))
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
 * Removes the device state of a signed-in account that left, and starts a new guest id.
 * The profile holds health data. The next guest and the next account must not get it.
 * The old guest id can still own chats that did not move to the account.
 */
export async function clearAccountDeviceState(): Promise<void> {
  memoryGuestId = formatGuestUserId(Crypto.randomUUID())
  await Promise.all([
    writeDeviceValue(GUEST_ID_STORAGE_KEY, memoryGuestId),
    removeStored(PROFILE_KEY),
    removeStored(LAST_ACTIVE_KEY),
    removeStored(GUEST_LAST_ACTIVE_KEY),
    removeStored(CHAT_RETURN_INTENT_KEY),
  ])
}
