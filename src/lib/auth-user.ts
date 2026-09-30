/** Keep the same user object when the id did not change, so token refresh cannot reload chat. */
export function retainUser<T extends { id: string } | null>(prev: T, next: T): T {
  if (prev && next && prev.id === next.id) return prev
  return next
}

/** Chat init reloads only when this key changes. A new session object with the same id does not. */
export function chatInitKey(userId: string | null | undefined): string | null {
  return userId ?? null
}
