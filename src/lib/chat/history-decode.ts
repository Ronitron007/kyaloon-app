import type { ChatMessage, ToolUseContent } from '../chat-types'
import { mentionItemsFromBlocks } from '../mentions/items'
import { TRACE_ENABLED } from '../trace-flag'
import { labelForProxyTool, PROXY_DATA_TOOLS, type AgentStep } from './agent-steps'

/**
 * Decode the Worker chat history envelope into the frontend's `ChatMessage[]`.
 * Used for history replay (switchConversation) and 409 version-conflict resync.
 *
 * Worker returns Anthropic-style blocks (`{type:'text'}`, `{type:'tool_use'}`,
 * `{type:'tool_result'}`, `{type:'thinking'}`).
 * We flatten this to the legacy ChatMessage shape so the existing renderer can display it.
 *
 * Blocks skipped or collapsed in UI:
 *   - thinking: hidden by default. Surfaced as a "Thinking" dropdown when
 *     NEXT_PUBLIC_CLAUDE_TRACE=1 (TRACE_ENABLED).
 *   - data toolUse (search_products, etc.) and agent_activity blocks: collapsed
 *     into a single agent_steps row per assistant message.
 *   - toolResult: internal dummy ack or real data result; not user-facing.
 */

export type ChatHistoryContentBlock =
  | { type: 'text'; text: string }
  | { type: 'agent_activity'; tool_use_id: string; name: string; label: string; status: 'running' | 'complete' | 'error' }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: ChatHistoryContentBlock[]; is_error?: boolean }
  | { type: 'thinking'; thinking: string }
  | { type: 'json'; json: unknown }
  | { [key: string]: unknown }

export interface ChatHistoryMessage {
  role: 'user' | 'assistant'
  content: ChatHistoryContentBlock[]
  seq?: number
}

export interface ChatHistoryEnvelope {
  version: number
  /** Direct route only: all public content at or below this seq is settled (spec 1 section 8). */
  resume_seq?: number
  messages: ChatHistoryMessage[]
}

/**
 * Render-tool name → frontend dispatcher `tool_type`.
 * Must stay in sync with the Worker frontend tool surface.
 *
 * `show_user_profile_form` intentionally absent — per ADR 2026-04-14 decision 4,
 * the form is triggered by a future `form_request` SSE event, not a render tool.
 */
export const RENDER_TOOL_MAP: Record<string, string> = {
  render_products: 'product_render',
  show_product_recommendations: 'product_recommendations',
  show_product_detail: 'product_detail_inline',
  show_product_comparison: 'product_comparison_inline',
  show_supplement_suggestions: 'supplement_suggestions',
  show_multiple_choice_questions: 'multiple_choice_questions',
  show_safety_verdict: 'safety_verdict',
  suggest_followups: 'conversation_starters',
}

export function isRenderTool(name: string): boolean {
  return name in RENDER_TOOL_MAP
}

let decodedIdCounter = 0
function decodedId(): string {
  return `decoded-${Date.now()}-${++decodedIdCounter}`
}

export function renderToolToChatMessage(
  toolName: string,
  input: Record<string, unknown>,
  seq?: number,
): ChatMessage {
  const tool_type = RENDER_TOOL_MAP[toolName] ?? toolName
  return {
    id: decodedId(),
    role: 'tool_use',
    content: { tool_type, ...input } as unknown as ToolUseContent,
    status: 'sent',
    created_at: new Date().toISOString(),
    ...(seq !== undefined && { seq }),
  }
}


function extractToolResultJson(block: ChatHistoryContentBlock): unknown {
  if (!block || typeof block !== 'object' || block.type !== 'tool_result') return undefined
  const content = (block as { content?: unknown }).content
  if (!Array.isArray(content)) return undefined
  const first = content[0]
  if (!first || typeof first !== 'object') return undefined
  const firstBlock = first as Record<string, unknown>
  if (firstBlock.type === 'json') return firstBlock.json
  if (firstBlock.type === 'text' && typeof firstBlock.text === 'string') {
    try { return JSON.parse(firstBlock.text) } catch { return undefined }
  }
  return undefined
}

function collectErrorToolResults(...contents: Array<ChatHistoryContentBlock[] | undefined>): Set<string> {
  const ids = new Set<string>()
  for (const content of contents) {
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (!block || typeof block !== 'object' || block.type !== 'tool_result') continue
      if (block.is_error === true && typeof block.tool_use_id === 'string') ids.add(block.tool_use_id)
    }
  }
  return ids
}

function upsertStep(steps: AgentStep[], step: AgentStep): AgentStep[] {
  const index = steps.findIndex(existing => existing.tool_use_id === step.tool_use_id)
  if (index === -1) return [...steps, step]
  return steps.map((existing, i) => i === index ? { ...existing, ...step } : existing)
}

function isAgentActivityBlock(block: ChatHistoryContentBlock): block is Extract<ChatHistoryContentBlock, { type: 'agent_activity' }> {
  if (!block || typeof block !== 'object' || block.type !== 'agent_activity') return false
  return typeof block.tool_use_id === 'string'
    && typeof block.name === 'string'
    && typeof block.label === 'string'
    && (block.status === 'running' || block.status === 'complete' || block.status === 'error')
}

/** Decode a full `{version, messages}` envelope into {version, messages: ChatMessage[]}.
 *  Second pass pairs `show_multiple_choice_questions` toolUse blocks with their
 *  matching tool_result (by tool_use_id) and attaches the answers for read-only render.
 */
export function decodeChatHistory(env: ChatHistoryEnvelope): {
  version: number
  /** The resume cursor: resume_seq on the direct route, else version. */
  resumeSeq: number
  messages: ChatMessage[]
} {
  // Pass 1: collect MCQ tool_results by tool_use_id.
  const mcqResults = new Map<string, unknown>()
  for (const msg of env.messages ?? []) {
    if (msg.role !== 'user' || !Array.isArray(msg.content)) continue
    for (const block of msg.content) {
      if (!block || typeof block !== 'object' || block.type !== 'tool_result') continue
      const jsonContent = extractToolResultJson(block)
      if (typeof block.tool_use_id === 'string' && jsonContent && typeof jsonContent === 'object' && 'answers' in jsonContent) {
        mcqResults.set(block.tool_use_id, (jsonContent as { answers: unknown }).answers)
      }
    }
  }

  // Pass 2: decode messages, inject `submitted` into MCQ blocks when paired,
  // and synthesize one collapsed agent_steps row for worker/proxy tool activity.
  const messages: ChatMessage[] = []
  const historyMessages = env.messages ?? []
  for (let msgIndex = 0; msgIndex < historyMessages.length; msgIndex++) {
    const msg = historyMessages[msgIndex]
    if (!Array.isArray(msg.content)) continue
    const rowSeq = typeof msg.seq === 'number' ? msg.seq : undefined
    const seqField = rowSeq !== undefined ? { seq: rowSeq } : {}

    const decodedForMessage: ChatMessage[] = []
    let steps: AgentStep[] = []
    const storedMentions = msg.role === 'user' ? mentionItemsFromBlocks(msg.content) : []
    const pairedErrorIds = collectErrorToolResults(msg.content, historyMessages[msgIndex + 1]?.content)

    for (const block of msg.content) {
      if (!block || typeof block !== 'object') continue

      if (msg.role === 'assistant' && isAgentActivityBlock(block)) {
        steps = upsertStep(steps, {
          tool_use_id: block.tool_use_id,
          source: 'worker',
          name: block.name,
          label: block.label,
          status: block.status,
        })
        continue
      }

      if (block.type === 'text' && typeof block.text === 'string' && block.text.length > 0) {
        const row: ChatMessage = {
          id: decodedId(),
          role: msg.role,
          content: block.text,
          status: 'sent',
          created_at: new Date().toISOString(),
          ...seqField,
        }
        const rowText = block.text
        const own = storedMentions.filter(mention => rowText.includes(`@${mention.label}`))
        if (own.length > 0) row.mentions = own
        decodedForMessage.push(row)
        continue
      }

      if (TRACE_ENABLED && block.type === 'thinking' && typeof block.thinking === 'string' && block.thinking.length > 0) {
        messages.push({
          id: decodedId(),
          role: msg.role,
          content: block.thinking,
          status: 'sent',
          created_at: new Date().toISOString(),
          kind: 'reasoning',
          ...seqField,
        })
        continue
      }

      if (block.type === 'tool_use' && typeof block.id === 'string' && typeof block.name === 'string') {
        const input = block.input && typeof block.input === 'object' && !Array.isArray(block.input)
          ? block.input as Record<string, unknown>
          : {}
        if (msg.role === 'assistant' && PROXY_DATA_TOOLS.has(block.name)) {
          steps = upsertStep(steps, {
            tool_use_id: block.id,
            source: 'proxy',
            name: block.name,
            label: labelForProxyTool(block.name),
            status: pairedErrorIds.has(block.id) ? 'error' : 'complete',
          })
          continue
        }
        if (block.name === 'show_multiple_choice_questions') {
          const submitted = mcqResults.get(block.id)
          const content = {
            tool_type: 'multiple_choice_questions',
            tool_use_id: block.id,
            ...input,
            ...(submitted ? { submitted } : {}),
          } as unknown as ToolUseContent
          decodedForMessage.push({
            id: decodedId(),
            role: 'tool_use',
            content,
            status: 'sent',
            created_at: new Date().toISOString(),
            ...seqField,
          })
          continue
        }
        if (isRenderTool(block.name)) {
          decodedForMessage.push(renderToolToChatMessage(block.name, input, rowSeq))
        }
        continue
      }
      // tool_result / thinking / unknown — skip.
    }
    if (msg.role === 'assistant' && steps.length > 0) {
      messages.push({
        id: decodedId(),
        role: 'agent_steps',
        content: { steps },
        status: 'sent',
        created_at: new Date().toISOString(),
        ...seqField,
      })
    }
    messages.push(...decodedForMessage)
  }
  const resumeSeq = typeof env.resume_seq === 'number' && Number.isInteger(env.resume_seq) && env.resume_seq >= 0
    ? env.resume_seq
    : env.version
  return { version: env.version, resumeSeq, messages }
}
