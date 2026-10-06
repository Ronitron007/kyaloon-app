export function retainUser<T extends { id: string } | null>(prev: T, next: T): T {
  if (prev && next && prev.id === next.id) return prev
  return next
}

export function chatInitKey(userId: string | null | undefined): string | null {
  return userId ?? null
}

export function leavesSignedInAccount(previousKey: string | null | undefined, nextKey: string | null): boolean {
  return typeof previousKey === 'string' && previousKey !== nextKey
}
