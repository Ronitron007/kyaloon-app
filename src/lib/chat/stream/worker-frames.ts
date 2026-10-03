import type { ChatMessage, MentionData, ToolUseContent } from '../../chat-types'
import { uniqueMentions, validMentionItems } from '../../mentions/items'
import { MAX_MENTIONS } from '../../mentions/rules'
import { isRenderTool } from '../history-decode'
import type { ChatStreamEvent } from './events'

export type WorkerContentBlock =
  | { type: 'text'; text: string }
  | { type: 'mentions'; v: 1; items: MentionData[] }
  | { type: 'thinking'; thinking: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: WorkerContentBlock[]; is_error?: boolean }
  | { type: 'json'; json: unknown }

export type WorkerTurnFrame =
  | { type: 'user_msg'; turn_id: string; content: WorkerContentBlock[] }
  | {
      type: 'tool_result'
      turn_id: string
      tool_use_id: string
      content: [{
        type: 'tool_result'
        tool_use_id: string
        content: [{ type: 'json'; json: unknown }]
      }]
    }

export function buildWorkerChatWsUrl(apiBase: string, userId: string, chatId: string): string {
  const url = new URL(apiBase)
  if (url.protocol === 'https:') url.protocol = 'wss:'
  if (url.protocol === 'http:') url.protocol = 'ws:'
  if (url.protocol !== 'wss:' && url.protocol !== 'ws:') {
    throw new Error('Worker chat API base must use http(s) or ws(s)')
  }
  url.pathname = `${url.pathname.replace(/\/$/, '')}/chat/ws`
  url.searchParams.set('user_id', userId)
  url.searchParams.set('chat_id', chatId)
  return url.toString()
}

/**
 * Build a Worker DO turn frame. The frame carries only the messages.
 * It does not include `category` from ChatTransportSendRequest.
 * The proxy reads the profile of the signed-in user from Supabase, and the Worker DO adds it to each turn.
 */
export function buildWorkerTurnFrame(params: {
  turnId: string
  messages: ChatMessage[]
}): WorkerTurnFrame {
  const first = params.messages[0]
  if (!first) {
    return { type: 'user_msg', turn_id: params.turnId, content: [] }
  }

  if (first.role === 'tool_use' && typeof first.content !== 'string') {
    const content = first.content as ToolUseContent
    if (content.tool_type === 'multiple_choice_answers') {
      return {
        type: 'tool_result',
        turn_id: params.turnId,
        tool_use_id: content.tool_use_id,
        content: [{
          type: 'tool_result',
          tool_use_id: content.tool_use_id,
          content: [{ type: 'json', json: { answers: content.answers } }],
        }],
      }
    }
  }

  const textBlocks = params.messages.flatMap(message => {
    if (message.role !== 'user' || typeof message.content !== 'string') return []
    return [{ type: 'text' as const, text: message.content }]
  })
  const items = uniqueMentions(params.messages.flatMap(message => {
    if (message.role !== 'user') return []
    return validMentionItems(message.mentions)
  }), MAX_MENTIONS)

  return {
    type: 'user_msg',
    turn_id: params.turnId,
    content: items.length > 0
      ? [...textBlocks, { type: 'mentions' as const, v: 1 as const, items }]
      : textBlocks,
  }
}

export function workerFrameToEvent(frame: unknown): ChatStreamEvent | null {
  if (!frame || typeof frame !== 'object') return null
  const f = frame as Record<string, unknown>

  if (f.type === 'delta') {
    const block = f.block
    if (!block || typeof block !== 'object') return null
    const b = block as Record<string, unknown>
    if (b.type === 'text' && typeof b.text === 'string') {
      return { type: 'text', text: b.text, append: true }
    }
    if (b.type === 'thinking' && typeof b.thinking === 'string') {
      return { type: 'reasoning', text: b.thinking, append: true }
    }
  }

  if (f.type === 'block_end') {
    const block = f.block
    if (!block || typeof block !== 'object') return null
    const b = block as Record<string, unknown>
    if (b.type === 'text' && typeof b.text === 'string') {
      return { type: 'text', text: b.text }
    }
    if (b.type === 'thinking' && typeof b.thinking === 'string') {
      return { type: 'reasoning', text: b.thinking }
    }
    // Resume replays persisted rows as block_end. Display tools then still become cards.
    if (b.type === 'tool_use' && typeof b.id === 'string' && typeof b.name === 'string' && isRenderTool(b.name)) {
      return {
        type: 'render',
        tool_use_id: b.id,
        component: b.name,
        input: isRecord(b.input) ? b.input : {},
        ...seqOf(f),
      }
    }
  }

  if (f.type === 'tool_use_start' && typeof f.tool_use_id === 'string' && typeof f.name === 'string') {
    return { type: 'render_start', tool_use_id: f.tool_use_id, component: f.name, ...seqOf(f) }
  }

  if (f.type === 'tool_use') {
    const block = f.block
    if (!block || typeof block !== 'object') return null
    const b = block as Record<string, unknown>
    if (b.type === 'tool_use' && typeof b.id === 'string' && typeof b.name === 'string') {
      return {
        type: 'render',
        tool_use_id: b.id,
        component: b.name,
        input: isRecord(b.input) ? b.input : {},
        ...seqOf(f),
      }
    }
  }

  if (f.type === 'tool_progress'
    && typeof f.tool_use_id === 'string'
    && typeof f.name === 'string'
    && (f.status === 'queued' || f.status === 'running' || f.status === 'executing' || f.status === 'complete' || f.status === 'error')) {
    const resultSummary = isRecord(f.result_summary) ? f.result_summary : null
    const topIds = Array.isArray(resultSummary?.top_ids)
      ? resultSummary.top_ids.filter((id): id is string => typeof id === 'string')
      : undefined
    return {
      type: 'tool_progress',
      tool_use_id: f.tool_use_id,
      name: f.name,
      status: f.status,
      ...(f.lane === 'tool_rpc' && { lane: f.lane }),
      ...(typeof f.message === 'string' && { message: f.message }),
      ...(resultSummary && {
        result_summary: {
          ...(typeof resultSummary.count === 'number' && { count: resultSummary.count }),
          ...(topIds && { top_ids: topIds }),
        },
      }),
      ...(typeof f.error_message === 'string' && { error_message: f.error_message }),
    }
  }

  if (f.type === 'agent_activity') {
    if (hasOnlyKeys(f, ['type', 'tool_use_id', 'name', 'label', 'status'])
      && typeof f.tool_use_id === 'string'
      && typeof f.name === 'string'
      && typeof f.label === 'string'
      && isAgentActivityStatus(f.status)) {
      return {
        type: 'agent_activity',
        tool_use_id: f.tool_use_id,
        name: f.name,
        label: f.label,
        status: f.status,
        ...seqOf(f),
      }
    }

    if (!hasOnlyKeys(f, ['type', 'seq', 'block']) || typeof f.seq !== 'number') return null
    const block = f.block
    if (!block || typeof block !== 'object' || Array.isArray(block)) return null
    const b = block as Record<string, unknown>
    if (!hasOnlyKeys(b, ['type', 'tool_use_id', 'name', 'label', 'status'])) return null
    if (b.type !== 'agent_activity') return null
    if (typeof b.tool_use_id !== 'string') return null
    if (typeof b.name !== 'string') return null
    if (typeof b.label !== 'string') return null
    if (!isAgentActivityStatus(b.status)) return null
    return {
      type: 'agent_activity',
      tool_use_id: b.tool_use_id,
      name: b.name,
      label: b.label,
      status: b.status,
      ...seqOf(f),
    }
  }

  if (f.type === 'chat_meta' && typeof f.chat_id === 'string') {
    return {
      type: 'chat_meta',
      chat_id: f.chat_id,
      version: typeof f.version === 'number' ? f.version : 0,
      title: typeof f.title === 'string' ? f.title : null,
    }
  }

  if (f.type === 'error') {
    const code = typeof f.code === 'string' ? f.code : ''
    return {
      type: 'error',
      message: typeof f.message === 'string' ? f.message : 'Chat websocket error',
      recoverable: code === 'rate_limited' || code === 'internal_error',
      ...(code === 'rate_limited' && { status: 429 }),
    }
  }

  return null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function seqOf(frame: Record<string, unknown>): { seq?: number } {
  return typeof frame.seq === 'number' ? { seq: frame.seq } : {}
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = Object.keys(value)
  return keys.length === allowed.length && keys.every(key => allowed.includes(key))
}

function isAgentActivityStatus(value: unknown): value is 'running' | 'complete' | 'error' {
  return value === 'running' || value === 'complete' || value === 'error'
}

export function isOutboundTextEcho(frame: Record<string, unknown>, outboundEchoTexts: Map<string, number>): boolean {
  if (frame.type !== 'block_end') return false
  const block = frame.block
  if (!block || typeof block !== 'object') return false
  const b = block as Record<string, unknown>
  if (b.type !== 'text' || typeof b.text !== 'string') return false

  const count = outboundEchoTexts.get(b.text) ?? 0
  if (count <= 0) return false
  if (count === 1) outboundEchoTexts.delete(b.text)
  else outboundEchoTexts.set(b.text, count - 1)
  return true
}
