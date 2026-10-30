import type { ChatEntry } from '../chat-types'
import type { Logger } from '../logger'

export function takeBusyDraft(entry: ChatEntry, turnId: string): { entry: ChatEntry; draft: string } | null {
  const user = entry.messages.find(message => message.role === 'user' && message.turn_id === turnId)
  if (!user) return null
  return {
    entry: {
      ...entry,
      messages: entry.messages.filter(message => message.turn_id !== turnId),
      isStreaming: false,
    },
    draft: typeof user.content === 'string' ? user.content : '',
  }
}

export function logTurnSettled(
  log: Pick<Logger, 'info' | 'warn'>,
  outcome: { turnId: string; stopped: boolean; busy: boolean },
): void {
  if (outcome.busy) log.info('chat.turn_busy', { turnId: outcome.turnId })
  else if (outcome.stopped) log.info('chat.turn_stopped', { turnId: outcome.turnId })
}
