import type { AgentHello } from '../../../agent/agent-contracts'
import type { ChatMessage } from '../../chat-types'
import type { ChatStreamEvent } from './events'

export interface ChatTransportSendRequest {
  messages: ChatMessage[]
  lastSeq: number
  emitChatMeta?: boolean
  category?: string
  turnId?: string
}

export interface ChatTransportSession {
  send(turn: ChatTransportSendRequest, onEvent: (e: ChatStreamEvent) => void): Promise<void>
  abort(): void
  stop?(turnId: string): void
  close(): void
  readonly isOpen: boolean
  readonly isClosed: boolean
  readonly inFlight: boolean
  readonly confirmedSeq: number
}

export type AgentClaim = 'consumed' | 'pass'

export interface AgentLink {
  readonly chatId: string
  readonly connectionId: string
  readonly live: boolean
  send(text: string): boolean
  replace(reason: string): void
}

export interface SessionAgent {
  hello(): Promise<AgentHello | null>
  holds(chatId: string): boolean
  receive(link: AgentLink, frame: Readonly<Record<string, unknown>>): AgentClaim
}
