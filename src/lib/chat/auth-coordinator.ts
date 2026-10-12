export interface AuthSessionSnapshot {
  userId: string
  accessToken: string
  expiresAt: number
}

export type AuthSourceResult =
  | { kind: 'session'; session: AuthSessionSnapshot }
  | { kind: 'signed_out' }
  | { kind: 'unavailable' }

export interface AuthSource {
  getSession(): Promise<AuthSourceResult>
  refreshSession(): Promise<AuthSourceResult>
}

export type ChatTokenResult =
  | { kind: 'token'; token: string; expiresAt: number }
  | { kind: 'signed_out' }
  | { kind: 'wrong_user' }
  | { kind: 'unavailable' }

export interface ChatAuth {
  token(userId: string): Promise<ChatTokenResult>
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
      return forceRefresh(userId)
    },
    forceRefresh,
  }
}
