/**
 * One token source for every chat HTTP call and every chat socket (spec 1 section 9).
 * A forced refresh runs once at a time. Callers that come while it runs get the same result,
 * so they do not all rotate the same refresh token.
 */

export interface AuthSessionSnapshot {
  userId: string
  accessToken: string
  /** Unix seconds. */
  expiresAt: number
}

export type AuthSourceResult =
  | { kind: 'session'; session: AuthSessionSnapshot }
  | { kind: 'signed_out' }
  | { kind: 'unavailable' }

export interface AuthSource {
  /** The current session. Supabase refreshes it first when it expires within 90 seconds. */
  getSession(): Promise<AuthSourceResult>
  /** A new access token from the refresh token. */
  refreshSession(): Promise<AuthSourceResult>
}

export type ChatTokenResult =
  | { kind: 'token'; token: string; expiresAt: number }
  | { kind: 'signed_out' }
  | { kind: 'wrong_user' }
  | { kind: 'unavailable' }

export interface ChatAuth {
  /** A token for this user that stays valid for 60 seconds or more, when the server issues one. */
  token(userId: string): Promise<ChatTokenResult>
  /** One forced refresh at a time. */
  forceRefresh(userId: string): Promise<ChatTokenResult>
}

export const TOKEN_MIN_VALID_MS = 60_000

async function safely(read: () => Promise<AuthSourceResult>): Promise<AuthSourceResult> {
  try {
    return await read()
  } catch {
    return { kind: 'unavailable' }
  }
}

/** A session of another account is never used. The caller stops, because the account changed. */
function forUser(result: AuthSourceResult, userId: string): ChatTokenResult {
  if (result.kind !== 'session') return result
  if (result.session.userId !== userId) return { kind: 'wrong_user' }
  return { kind: 'token', token: result.session.accessToken, expiresAt: result.session.expiresAt }
}

export function createChatAuth(source: AuthSource, now: () => number = Date.now): ChatAuth {
  let refreshing: Promise<AuthSourceResult> | null = null

  const forceRefresh = async (userId: string): Promise<ChatTokenResult> => {
    if (!refreshing) {
      refreshing = safely(() => source.refreshSession()).finally(() => { refreshing = null })
    }
    return forUser(await refreshing, userId)
  }

  return {
    async token(userId) {
      const current = forUser(await safely(() => source.getSession()), userId)
      if (current.kind !== 'token') return current
      if (current.expiresAt * 1000 - now() >= TOKEN_MIN_VALID_MS) return current
      // A short-lived refreshed token is still the newest token. Do not refresh in a loop.
      return forceRefresh(userId)
    },
    forceRefresh,
  }
}
