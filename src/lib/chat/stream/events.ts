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

export type RunEvent = Exclude<ChatStreamEvent, ChatMetaEvent | ErrorEvent | RebuildEvent>

export interface ReasoningEvent {
  type: 'reasoning'
  text: string
  append?: true
  seq?: number
}

export interface TextEvent {
  type: 'text'
  text: string
  append?: true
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
  seq?: number
}

export interface RenderEvent {
  type: 'render'
  tool_use_id: string
  component: string
  input: Record<string, unknown>
  seq?: number
}

export interface RenderStartEvent {
  type: 'render_start'
  tool_use_id: string
  component: string
  seq?: number
}

export interface ChatMetaEvent {
  type: 'chat_meta'
  chat_id: string
  version?: number
  title?: string | null
}

export interface RebuildEvent {
  type: 'rebuild'
  after_seq: number
}

export interface DoneEvent {
  type: 'done'
  version: number
  stopped?: true
}

export interface ErrorEvent {
  type: 'error'
  message: string
  recoverable: boolean
  status?: number
}
