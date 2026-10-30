import type { ComposerLock } from '../agent/agent-ui-state'
import type { ChatEntry } from '../../lib/chat-types'

export function composerStateOf(
  entry: ChatEntry,
  lock: ComposerLock | null,
  env: { initialized: boolean; authLoading: boolean },
): { send: 'enabled' | 'disabled'; editable: boolean; action: 'send' | 'stop' } {
  const blocked = !env.initialized
    || env.authLoading
    || entry.chatEnded
    || Boolean(entry.pendingToolUseId)
    || lock !== null
    || entry.isLoading === true
  if (blocked) return { send: 'disabled', editable: false, action: 'send' }
  if (entry.isStreaming) return { send: 'disabled', editable: true, action: 'stop' }
  return { send: 'enabled', editable: true, action: 'send' }
}
