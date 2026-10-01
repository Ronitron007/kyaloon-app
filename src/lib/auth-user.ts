/** Keep the same user object when the id did not change, so token refresh cannot reload chat. */
export function retainUser<T extends { id: string } | null>(prev: T, next: T): T {
  if (prev && next && prev.id === next.id) return prev
  return next
}

/** Chat init reloads only when this key changes. A new session object with the same id does not. */
export function chatInitKey(userId: string | null | undefined): string | null {
  return userId ?? null
}

/**
 * A signed-in account leaves when the next key is a guest (null) or a different account.
 * A guest that signs in does not leave, so its profile can move to the account.
 * The previous key is undefined at app start.
 */
export function leavesSignedInAccount(previousKey: string | null | undefined, nextKey: string | null): boolean {
  return typeof previousKey === 'string' && previousKey !== nextKey
}
