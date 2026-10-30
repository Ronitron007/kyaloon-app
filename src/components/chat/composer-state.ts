import type { ComposerLock } from '../agent/agent-ui-state'
import type { ChatEntry } from '../../lib/chat-types'

export function composerStateOf(
  entry: ChatEntry,
  lock: ComposerLock | null,
  env: { initialized: boolean; authLoading: boolean },
): { send: 'enabled' | 'disabled'; editable: boolean } {
  const blocked = !env.initialized
    || env.authLoading
    || entry.isStreaming
    || entry.chatEnded
    || Boolean(entry.pendingToolUseId)
    || lock !== null
    || entry.isLoading === true
  if (blocked) return { send: 'disabled', editable: false }
  return { send: 'enabled', editable: true }
}
