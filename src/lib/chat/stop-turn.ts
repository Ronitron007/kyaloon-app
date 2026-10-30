import type { ChatEntry } from '../chat-types'
import type { ChatTransportSession } from './stream/ChatTransportSession'

export function runningTurnIdOf(entry: ChatEntry): string | null {
  if (!entry.isStreaming) return null
  for (let i = entry.messages.length - 1; i >= 0; i--) {
    const message = entry.messages[i]
    if (message.role === 'user') return message.turn_id ?? null
  }
  return null
}

export function canStop(entry: ChatEntry, session: Pick<ChatTransportSession, 'stop'> | null | undefined): boolean {
  return runningTurnIdOf(entry) !== null && typeof session?.stop === 'function'
}
