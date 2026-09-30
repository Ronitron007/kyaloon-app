import type { ChatMessage } from '../../chat-types'
import type { ChatStreamEvent } from './events'

export interface ChatTransportSendRequest {
  messages: ChatMessage[]
  lastSeq: number
  emitChatMeta?: boolean
  user_context?: import('../../chat-types').UserProfile
  category?: string
}

/**
 * Per-chat persistent session abstraction. Implementations:
 * - ChatSession: WebSocket-backed (worker_ws transport)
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
