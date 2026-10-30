import type { AgentStep } from './agent-steps'
import { applyAgentStep, stepFromAgentActivity, stepFromToolProgress } from './agent-steps'
import type { ChatEntry, ChatMessage } from '../chat-types'
import { renderToolContent } from './history-decode'
import type { ChatStreamEvent, RunEvent } from './stream/events'
import { TRACE_ENABLED } from '../trace-flag'

let localIdCounter = 0
function localId() {
  return `local-${Date.now()}-${++localIdCounter}`
}

function latestAssistantIndex(prev: ChatMessage[], turnId: string, kind: 'text' | 'reasoning'): number {
  for (let i = prev.length - 1; i >= 0; i--) {
    const msg = prev[i]
    if (msg.role === 'assistant' && msg.turn_id === turnId && (msg.kind ?? 'text') === kind && typeof msg.content === 'string') return i
  }
  return -1
}

function indexWithSeq(prev: ChatMessage[], turnId: string, kind: 'text' | 'reasoning', seq: number | undefined): number {
  if (seq === undefined) return -1
  for (let i = prev.length - 1; i >= 0; i--) {
    const msg = prev[i]
    if (msg.role !== 'assistant' || msg.turn_id !== turnId || (msg.kind ?? 'text') !== kind) continue
    if (typeof msg.content === 'string' && (msg.sourceSeqs ?? []).includes(seq)) return i
  }
  return -1
}

function bubble(
  text: string,
  turnId: string,
  kind: 'text' | 'reasoning',
  seq: number | undefined,
  finalized = false,
): ChatMessage {
  return {
    id: localId(),
    role: 'assistant',
    content: text,
    status: 'sent',
    created_at: new Date().toISOString(),
    turn_id: turnId,
    kind,
    ...(seq !== undefined ? { sourceSeqs: [seq], seq } : {}),
    ...(finalized ? { finalized: true } : {}),
  }
}

function rememberSeq(message: ChatMessage, seq: number | undefined): ChatMessage {
  if (seq === undefined) return message
  const seqs = message.sourceSeqs ?? []
  if (seqs.includes(seq)) return message
  return { ...message, sourceSeqs: [...seqs, seq] }
}

function replaceAt(prev: ChatMessage[], index: number, text: string, seq: number | undefined): ChatMessage[] {
  return prev.map((msg, i) => i === index
    ? rememberSeq({ ...msg, content: text, finalized: true }, seq)
    : msg)
}

export function appendAssistantBlock(
  prev: ChatMessage[],
  text: string,
  turnId: string,
  kind: 'text' | 'reasoning',
  append: boolean,
  seq?: number,
): ChatMessage[] {
  const index = latestAssistantIndex(prev, turnId, kind)
  if (append) {
    if (index === -1 || prev[index]?.finalized) return [...prev, bubble(text, turnId, kind, seq)]
    return prev.map((msg, i) => i === index
      ? rememberSeq({ ...msg, content: `${msg.content}${text}` }, seq)
      : msg)
  }
  const bySeq = indexWithSeq(prev, turnId, kind, seq)
  if (bySeq !== -1) return replaceAt(prev, bySeq, text, seq)
  if (index !== -1 && !prev[index]?.finalized) {
    const current = prev[index]
    const currentText = typeof current.content === 'string' ? current.content : ''
    const sameSeq = seq !== undefined && (current.sourceSeqs ?? []).includes(seq)
    if (sameSeq || text.startsWith(currentText)) return replaceAt(prev, index, text, seq)
  }
  return [...prev, bubble(text, turnId, kind, seq, true)]
}

function stampTurnStart(entry: ChatEntry, turnId: string, now: number): ChatEntry {
  if (entry.turnStartedAt[turnId] !== undefined) return entry
  return { ...entry, turnStartedAt: { ...entry.turnStartedAt, [turnId]: now } }
}

function openOrContinueReasoning(entry: ChatEntry, turnId: string, now: number): ChatEntry {
  const list = entry.reasoningTimings[turnId] ?? []
  const last = list[list.length - 1]
  if (last && last.completedAt === undefined) return entry
  const nextList = [...list, { startedAt: now }]
  return { ...entry, reasoningTimings: { ...entry.reasoningTimings, [turnId]: nextList } }
}

function closeOpenReasoning(entry: ChatEntry, turnId: string, now: number): ChatEntry {
  const list = entry.reasoningTimings[turnId]
  if (!list || list.length === 0) return entry
  const lastIdx = list.length - 1
  const last = list[lastIdx]
  if (last.completedAt !== undefined) return entry
  const nextList = list.map((timing, i) => i === lastIdx ? { ...timing, completedAt: now } : timing)
  return { ...entry, reasoningTimings: { ...entry.reasoningTimings, [turnId]: nextList } }
}

export function makeEmptyEntry(): ChatEntry {
  return {
    messages: [],
    version: 0,
    agentSteps: {},
    turnStartedAt: {},
    reasoningTimings: {},
    isStreaming: false,
    pendingToolUseId: null,
    retryTurn: null,
    needsReload: false,
    chatEnded: false,
    loadError: null,
  }
}

type ContentEvent = Extract<ChatStreamEvent, { type: 'text' | 'reasoning' | 'render' | 'render_start' | 'agent_activity' }>

function isContentEvent(event: ChatStreamEvent): event is ContentEvent {
  return event.type === 'text' || event.type === 'reasoning' || event.type === 'render'
    || event.type === 'render_start' || event.type === 'agent_activity'
}

function shownByAnotherTurn(entry: ChatEntry, turnId: string, seq: number | undefined): boolean {
  if (seq === undefined) return false
  return entry.messages.some(message => message.seq === seq && message.turn_id !== turnId)
}

function isPendingCard(message: ChatMessage, pendingToolUseId: string | null): boolean {
  if (!pendingToolUseId || message.role !== 'tool_use' || typeof message.content === 'string') return false
  return 'tool_use_id' in message.content && message.content.tool_use_id === pendingToolUseId
}

function finishStreamingProducts(messages: ChatMessage[], turnId: string): ChatMessage[] {
  let changed = false
  const next = messages.map(message => {
    if (message.turn_id !== turnId || message.role !== 'tool_use' || typeof message.content === 'string') return message
    if (!('tool_type' in message.content) || message.content.tool_type !== 'product_render' || message.content.streaming !== true) return message
    changed = true
    return { ...message, content: { ...message.content, streaming: false } }
  })
  return changed ? next : messages
}

function markStopped(messages: ChatMessage[], turnId: string, stopped: boolean): ChatMessage[] {
  if (!stopped) return messages
  const index = latestAssistantIndex(messages, turnId, 'text')
  if (index === -1) return [...messages, { ...bubble('', turnId, 'text', undefined, true), stopped: true }]
  return messages.map((message, i) => i === index ? { ...message, stopped: true } : message)
}

function rebuildTurn(entry: ChatEntry, turnId: string, afterSeq: number): ChatEntry {
  return {
    ...entry,
    messages: entry.messages.filter(message => {
      if (message.turn_id !== turnId || message.role === 'user') return true
      if (message.seq === undefined || message.seq <= afterSeq) return true
      return isPendingCard(message, entry.pendingToolUseId)
    }),
  }
}

export function reduceEntry(entry: ChatEntry, event: ChatStreamEvent, turnId: string): ChatEntry {
  if (isContentEvent(event) && shownByAnotherTurn(entry, turnId, event.seq)) return entry
  const now = Date.now()
  let next = stampTurnStart(entry, turnId, now)

  switch (event.type) {
    case 'text':
      next = closeOpenReasoning(next, turnId, now)
      return { ...next, messages: appendAssistantBlock(next.messages, event.text, turnId, 'text', event.append === true, event.seq) }
    case 'reasoning':
      if (!TRACE_ENABLED) return next
      next = event.append === true
        ? openOrContinueReasoning(next, turnId, now)
        : closeOpenReasoning(next, turnId, now)
      return { ...next, messages: appendAssistantBlock(next.messages, event.text, turnId, 'reasoning', event.append === true, event.seq) }
    case 'render_start': {
      next = closeOpenReasoning(next, turnId, now)
      return {
        ...next,
        messages: [...next.messages, {
          id: localId(),
          role: 'tool_use' as const,
          content: { tool_type: 'product_render' as const, tool_use_id: event.tool_use_id, products: [], streaming: true },
          status: 'sent' as const,
          created_at: new Date().toISOString(),
          turn_id: turnId,
          ...(event.seq !== undefined && { seq: event.seq }),
        }],
      }
    }
    case 'render': {
      next = closeOpenReasoning(next, turnId, now)
      const content = renderToolContent(event.component, event.input, event.tool_use_id)
      const idx = next.messages.findIndex(
        (message) => message.role === 'tool_use' && typeof message.content !== 'string'
          && 'tool_use_id' in message.content && message.content.tool_use_id === event.tool_use_id,
      )
      const nextMessages = idx === -1
        ? [...next.messages, {
            id: localId(),
            role: 'tool_use' as const,
            content,
            status: 'sent' as const,
            created_at: new Date().toISOString(),
            turn_id: turnId,
            ...(event.seq !== undefined && { seq: event.seq }),
          }]
        : next.messages.map((message, i) => i === idx
          ? { ...message, content, ...(message.seq === undefined && event.seq !== undefined && { seq: event.seq }) }
          : message)
      const nextPendingToolUseId = event.component === 'show_multiple_choice_questions' ? event.tool_use_id : next.pendingToolUseId
      return { ...next, messages: nextMessages, pendingToolUseId: nextPendingToolUseId }
    }
    case 'tool_progress':
      next = closeOpenReasoning(next, turnId, now)
      return { ...next, agentSteps: applyAgentStep(next.agentSteps, turnId, stepFromToolProgress(event), now) }
    case 'agent_activity':
      next = closeOpenReasoning(next, turnId, now)
      return { ...next, agentSteps: applyAgentStep(next.agentSteps, turnId, stepFromAgentActivity(event), now) }
    case 'chat_meta':
      return next
    case 'rebuild':
      return rebuildTurn(next, turnId, event.after_seq)
    case 'done':
      next = closeOpenReasoning(next, turnId, now)
      return {
        ...next,
        version: event.version,
        messages: markStopped(finishStreamingProducts(next.messages, turnId), turnId, event.stopped === true),
      }
    case 'error':
      next = closeOpenReasoning(next, turnId, now)
      return {
        ...next,
        messages: [...finishStreamingProducts(next.messages, turnId), {
          id: localId(),
          role: 'assistant' as const,
          content: `⚠ ${event.message}`,
          status: 'error' as const,
          created_at: new Date().toISOString(),
          turn_id: turnId,
        }],
      }
  }
}

export function reduceRunEvent(chats: Map<string, ChatEntry>, chatId: string, event: RunEvent, runId: string): Map<string, ChatEntry> {
  const entry = chats.get(chatId)
  if (entry === undefined) return chats
  const next = new Map(chats)
  next.set(chatId, reduceEntry(entry, event, runId))
  return next
}

export function stepsForTurn(entry: ChatEntry, turnId: string | undefined, historical: AgentStep[]): AgentStep[] {
  if (historical.length > 0) return historical
  if (!turnId) return []
  return entry.agentSteps[turnId] ?? []
}
