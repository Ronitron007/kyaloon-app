/**
 * Events streamed over one chat turn, from the Fastify proxy or from the Worker direct route.
 * Every turn ends with exactly one of {type:'done'} or {type:'error'}
 * from the client's point of view. A transport failure rejects the turn
 * promise instead of emitting either event.
 */
export type ChatStreamEvent =
  | ReasoningEvent
  | TextEvent
  | ToolProgressEvent
  | AgentActivityEvent
  | RenderEvent
  | RenderStartEvent
  | ChatMetaEvent
  | RebuildEvent
  | DoneEvent
  | ErrorEvent

export interface ReasoningEvent {
  type: 'reasoning'
  text: string
  append?: true
  /** Wire seq. Deltas share a seq with the later block_end under the Worker doc. */
  seq?: number
}

export interface TextEvent {
  type: 'text'
  text: string
  append?: true
  /** Wire seq. Deltas share a seq with the later block_end under the Worker doc. */
  seq?: number
}

export interface ToolProgressEvent {
  type: 'tool_progress'
  lane?: 'tool_rpc'
  tool_use_id: string
  name: string
  status: 'queued' | 'running' | 'executing' | 'complete' | 'error'
  message?: string
  result_summary?: {
    count?: number
    top_ids?: string[]
  }
  error_message?: string
}

export interface AgentActivityEvent {
  type: 'agent_activity'
  tool_use_id: string
  name: string
  label: string
  status: 'running' | 'complete' | 'error'
  /** Row seq from the frame. */
  seq?: number
}

export interface RenderEvent {
  type: 'render'
  tool_use_id: string
  component: string
  input: Record<string, unknown>
  /** Row seq from the frame. */
  seq?: number
}

export interface RenderStartEvent {
  type: 'render_start'
  tool_use_id: string
  component: string
  /** Row seq from the frame. */
  seq?: number
}

export interface ChatMetaEvent {
  type: 'chat_meta'
  chat_id: string
  version?: number
  title?: string | null
}

/**
 * Direct route only (spec 1 section 8). Replay starts after `after_seq`.
 * The app removes its provisional content of the turn above that seq before the replay arrives.
 */
export interface RebuildEvent {
  type: 'rebuild'
  after_seq: number
}

export interface DoneEvent {
  type: 'done'
  version: number
}

export interface ErrorEvent {
  type: 'error'
  message: string
  recoverable: boolean
  status?: number
}
