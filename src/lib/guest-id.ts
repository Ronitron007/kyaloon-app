/**
 * Guest ids must start with `temp-`. The web client keeps the uuid and drops
 * the first five characters (`temp-` + uuid.slice(5)), so a raw UUID is rejected
 * by the proxy.
 */
export function formatGuestUserId(uuid: string): string {
  return `temp-${uuid.slice(5)}`
}

/** Signed-in chats use the Supabase user id. Guests use the temp- id. */
export function resolveChatUserId(sessionUserId: string | null | undefined, guestId: string): string {
  if (sessionUserId) return sessionUserId
  return guestId
}

export const GUEST_ID_STORAGE_KEY = 'guest_user_id'
