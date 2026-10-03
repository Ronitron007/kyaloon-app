import type { ChatMessage } from '../../chat-types'
import type { ChatStreamEvent } from './events'

export interface ChatTransportSendRequest {
  messages: ChatMessage[]
  lastSeq: number
  emitChatMeta?: boolean
  category?: string
  /** Wire turn id. The direct session uses it, and a retry sends the same id again. The legacy session makes its own. */
  turnId?: string
}

/**
 * Per-chat persistent session abstraction. Implementations:
 * - ChatSession: the Railway proxy socket (legacy transport)
 * - DirectChatSession: the Worker direct route (spec 1)
 */
export interface ChatTransportSession {
  send(turn: ChatTransportSendRequest, onEvent: (e: ChatStreamEvent) => void): Promise<void>
  abort(): void
  close(): void
  readonly isOpen: boolean
  readonly isClosed: boolean
  readonly inFlight: boolean
  /** Highest seq confirmed by block_end, tool_use, or a turn-matching turn_end. */
  readonly confirmedSeq: number
}
