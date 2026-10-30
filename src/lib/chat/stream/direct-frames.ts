import type { AgentHello, AgentResume } from '../../../agent/agent-contracts'
import { MAX_MENTIONS, MESSAGE_TOO_LONG, TOO_MANY_MENTIONS } from '../../mentions/rules'
import type { WorkerTurnFrame } from './worker-frames'

export const DIRECT_PROTOCOL = 1

export interface SessionReadyFrame {
  type: 'session_ready'
  protocol: 1
  connection_id: string
  expires_at: number
  advertised: boolean
}

export interface ResumeBeginFrame {
  type: 'resume_begin'
  after_seq: number
}

export type DirectTurnStatus = 'not_found' | 'pending' | 'running' | 'waiting_input' | 'completed' | 'failed'

export interface ResumeCompleteFrame {
  type: 'resume_complete'
  replayed_through: number
  resume_seq: number
  turn: { turn_id: string; status: DirectTurnStatus } | null
}

export interface DirectResumeFrame {
  type: 'resume'
  last_seq: number
  turn_id?: string
}

export type DirectCloseAction =
  | { kind: 'auth' }
  | { kind: 'unavailable' }
  | { kind: 'throttled'; retryAfterMs: number | null }
  | { kind: 'invalid' }
  | { kind: 'transient' }

const TURN_STATUSES: ReadonlySet<string> = new Set(['not_found', 'pending', 'running', 'waiting_input', 'completed', 'failed'])

const MAX_FRAME_BYTES = 64 * 1024
const MAX_TEXT_UNITS = 8000
const MAX_TEXT_BLOCKS = 16
const MAX_MENTION_ID = 256
const MAX_MENTION_LABEL = 300

const NOT_ACCEPTED = 'This message has content that chat does not accept.'
const EMPTY_MESSAGE = 'Type a message first.'
const TOO_LARGE = 'This message is too large to send.'
const TOO_MANY_PARTS = 'This message has too many parts.'
const BAD_MENTION = 'A mention in this message is not valid.'

function isSeq(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isTurnStatus(value: unknown): value is DirectTurnStatus {
  return typeof value === 'string' && TURN_STATUSES.has(value)
}

export function parseSessionReady(raw: Record<string, unknown>): SessionReadyFrame | null {
  if (raw.type !== 'session_ready' || raw.protocol !== DIRECT_PROTOCOL) return null
  if (typeof raw.connection_id !== 'string' || raw.connection_id.length === 0) return null
  if (!isSeq(raw.expires_at) || raw.expires_at === 0) return null
  return {
    type: 'session_ready',
    protocol: DIRECT_PROTOCOL,
    connection_id: raw.connection_id,
    expires_at: raw.expires_at,
    advertised: raw.agent !== undefined,
  }
}

export function parseResumeBegin(raw: Record<string, unknown>): ResumeBeginFrame | null {
  if (raw.type !== 'resume_begin' || !isSeq(raw.after_seq)) return null
  return { type: 'resume_begin', after_seq: raw.after_seq }
}

function isAbortAckState(value: unknown): value is 'stopping' | 'ended' | 'unknown' {
  return value === 'stopping' || value === 'ended' || value === 'unknown'
}

export function parseAbortAck(raw: Record<string, unknown>): { turn_id: string; state: 'stopping' | 'ended' | 'unknown' } | null {
  if (raw.type !== 'abort_ack' || typeof raw.turn_id !== 'string' || !isAbortAckState(raw.state)) return null
  return { turn_id: raw.turn_id, state: raw.state }
}

export function parseResumeComplete(raw: Record<string, unknown>): ResumeCompleteFrame | null {
  if (raw.type !== 'resume_complete' || !isSeq(raw.replayed_through) || !isSeq(raw.resume_seq)) return null
  let turn: ResumeCompleteFrame['turn'] = null
  if (raw.turn !== null) {
    if (!isRecord(raw.turn) || typeof raw.turn.turn_id !== 'string' || !isTurnStatus(raw.turn.status)) return null
    turn = { turn_id: raw.turn.turn_id, status: raw.turn.status }
  }
  return { type: 'resume_complete', replayed_through: raw.replayed_through, resume_seq: raw.resume_seq, turn }
}

export function terminalResumeSeq(raw: Record<string, unknown>): number | null {
  return isSeq(raw.resume_seq) ? raw.resume_seq : null
}

export function buildDirectChatWsUrl(origin: string, chatId: string): string {
  const url = new URL('/v1/chat/ws', origin)
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:'
  url.searchParams.set('chat_id', chatId)
  return url.toString()
}

export function buildDirectResumeFrame(lastSeq: number, turnId: string | null, hello: AgentHello | null): DirectResumeFrame | AgentResume {
  const frame: DirectResumeFrame = turnId ? { type: 'resume', last_seq: lastSeq, turn_id: turnId } : { type: 'resume', last_seq: lastSeq }
  return hello ? { ...frame, agent: hello } : frame
}

export function classifyDirectClose(code: number | undefined, reason: string | undefined): DirectCloseAction {
  switch (code) {
    case 4401:
      return { kind: 'auth' }
    case 4403:
      return { kind: 'unavailable' }
    case 4429: {
      const text = reason?.trim() ?? ''
      return { kind: 'throttled', retryAfterMs: /^\d+$/.test(text) ? Number(text) * 1000 : null }
    }
    case 1008:
    case 1009:
      return { kind: 'invalid' }
    default:
      return { kind: 'transient' }
  }
}

function utf8Bytes(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}

export function checkDirectClientFrame(frame: WorkerTurnFrame): string | null {
  if (utf8Bytes(JSON.stringify(frame)) > MAX_FRAME_BYTES) return TOO_LARGE
  if (frame.type !== 'user_msg') return null

  let textBlocks = 0
  let units = 0
  let hasWords = false
  let mentionBlocks = 0
  for (const block of frame.content) {
    if (block.type === 'text') {
      textBlocks++
      units += block.text.length
      if (block.text.trim().length > 0) hasWords = true
      continue
    }
    if (block.type === 'mentions') {
      mentionBlocks++
      if (mentionBlocks > 1 || block.v !== 1) return NOT_ACCEPTED
      if (block.items.length > MAX_MENTIONS) return TOO_MANY_MENTIONS
      for (const item of block.items) {
        if (item.type !== 'product' && item.type !== 'category') return BAD_MENTION
        if (item.id.length === 0 || item.id.length > MAX_MENTION_ID) return BAD_MENTION
        if (item.label.length === 0 || item.label.length > MAX_MENTION_LABEL) return BAD_MENTION
      }
      continue
    }
    return NOT_ACCEPTED
  }
  if (textBlocks > MAX_TEXT_BLOCKS) return TOO_MANY_PARTS
  if (!hasWords) return EMPTY_MESSAGE
  if (units > MAX_TEXT_UNITS) return MESSAGE_TOO_LONG
  return null
}
