import type { ChatMessage, RetryTurn } from '../chat-types'

export function isVersionConflict(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { status?: unknown }).status === 409
}

export function conflictVersion(err: unknown): number {
  if (!err || typeof err !== 'object') return 0
  const data = (err as { data?: unknown }).data
  if (!data || typeof data !== 'object') return 0
  const version = (data as { version?: unknown }).version
  return typeof version === 'number' && Number.isFinite(version) ? version : 0
}

export function mergeResync(
  local: ChatMessage[],
  server: ChatMessage[],
  turnId: string,
): { messages: ChatMessage[]; found: boolean } {
  const serverTurnIds = new Set<string>()
  for (const message of server) {
    if (typeof message.turn_id === 'string') serverTurnIds.add(message.turn_id)
  }
  const found = server.some(message => message.turn_id === turnId)
  const kept: ChatMessage[] = []
  for (const message of local) {
    if (typeof message.turn_id !== 'string') continue
    if (serverTurnIds.has(message.turn_id)) continue
    const missingTurn = !found && message.turn_id === turnId && (message.role === 'user' || message.role === 'tool_use')
    kept.push(missingTurn ? { ...message, status: 'error' } : message)
  }
  return { messages: [...server, ...kept], found }
}

export function resolveConflict(
  local: ChatMessage[],
  server: ChatMessage[],
  turnId: string,
  outbound: ChatMessage[],
): { messages: ChatMessage[]; ok: boolean; retryTurn: RetryTurn | null } {
  const merged = mergeResync(local, server, turnId)
  return {
    messages: merged.messages,
    ok: merged.found,
    retryTurn: merged.found ? null : { turnId, messages: outbound },
  }
}
