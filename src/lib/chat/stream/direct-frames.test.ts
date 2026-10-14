import { describe, expect, it } from 'vitest'
import { CONTRACT_MAJOR, CONTRACT_NAME, parseContract, type AgentHello } from '../../../agent/agent-contracts'
import { MESSAGE_TOO_LONG, TOO_MANY_MENTIONS } from '../../mentions/rules'
import {
  buildDirectChatWsUrl,
  buildDirectResumeFrame,
  checkDirectClientFrame,
  classifyDirectClose,
  parseResumeBegin,
  parseResumeComplete,
  parseSessionReady,
  terminalResumeSeq,
} from './direct-frames'
import type { WorkerContentBlock, WorkerTurnFrame } from './worker-frames'

const CHAT = '11111111-1111-4111-8111-111111111111'
const TURN = '22222222-2222-4222-8222-222222222222'
const HELLO: AgentHello = {
  protocol: 1,
  contracts: { name: CONTRACT_NAME, major: CONTRACT_MAJOR, hash: `sha256:${'a'.repeat(64)}` },
  executor_id: '33333333-3333-4333-8333-333333333333',
}

function userMsg(content: WorkerContentBlock[]): WorkerTurnFrame {
  return { type: 'user_msg', turn_id: 't1', content }
}

describe('direct control frames', () => {
  it('parses session_ready and rejects another protocol or a bad field', () => {
    const ready = { type: 'session_ready', protocol: 1, connection_id: 'c1', expires_at: 1_791_000_000 }
    expect(parseSessionReady(ready)).toEqual({ ...ready, advertised: false })
    expect(parseSessionReady({ ...ready, protocol: 2 })).toBeNull()
    expect(parseSessionReady({ ...ready, connection_id: '' })).toBeNull()
    expect(parseSessionReady({ ...ready, expires_at: 1.5 })).toBeNull()
  })

  it('parseSessionReady keeps advertised true when agent is present and false when absent', () => {
    const ready = { type: 'session_ready', protocol: 1, connection_id: 'c1', expires_at: 1_791_000_000 }
    const agent = { protocol: 1, contracts: HELLO.contracts }
    expect(parseSessionReady({ ...ready, agent })?.advertised).toBe(true)
    expect(parseSessionReady(ready)?.advertised).toBe(false)
  })

  it('parses resume_begin', () => {
    expect(parseResumeBegin({ type: 'resume_begin', after_seq: 4 })).toEqual({ type: 'resume_begin', after_seq: 4 })
    expect(parseResumeBegin({ type: 'resume_begin', after_seq: -1 })).toBeNull()
  })

  it('parses resume_complete with and without a turn', () => {
    const base = { type: 'resume_complete', replayed_through: 48, resume_seq: 42 }
    expect(parseResumeComplete({ ...base, turn: null })).toEqual({ ...base, turn: null })
    expect(parseResumeComplete({ ...base, turn: { turn_id: 't1', status: 'running' } }))
      .toEqual({ ...base, turn: { turn_id: 't1', status: 'running' } })
    expect(parseResumeComplete({ ...base, turn: { turn_id: 't1', status: 'lost' } })).toBeNull()
    expect(parseResumeComplete({ type: 'resume_complete', replayed_through: 48, turn: null })).toBeNull()
  })

  it('reads resume_seq from a direct terminal turn_end', () => {
    expect(terminalResumeSeq({ type: 'turn_end', turn_id: 't1', seq: 9, resume_seq: 9 })).toBe(9)
    expect(terminalResumeSeq({ type: 'turn_end', turn_id: 't1', seq: 9 })).toBeNull()
  })
})

describe('direct socket URL and resume frame', () => {
  it('builds a wss URL with only chat_id', () => {
    expect(buildDirectChatWsUrl('https://chat.example.com', CHAT)).toBe(`wss://chat.example.com/v1/chat/ws?chat_id=${CHAT}`)
    expect(buildDirectChatWsUrl('http://localhost:8787', CHAT)).toBe(`ws://localhost:8787/v1/chat/ws?chat_id=${CHAT}`)
  })

  it('adds turn_id only when a turn is open', () => {
    expect(buildDirectResumeFrame(42, null, null)).toEqual({ type: 'resume', last_seq: 42 })
    expect(buildDirectResumeFrame(42, 't1', null)).toEqual({ type: 'resume', last_seq: 42, turn_id: 't1' })
  })

  it('buildDirectResumeFrame with a hello parses as AgentResume', () => {
    const withTurn = buildDirectResumeFrame(42, TURN, HELLO)
    const idle = buildDirectResumeFrame(0, null, HELLO)
    expect(parseContract('AgentResume', withTurn)).toEqual({ ok: true, value: { type: 'resume', last_seq: 42, turn_id: TURN, agent: HELLO } })
    expect(parseContract('AgentResume', idle)).toEqual({ ok: true, value: { type: 'resume', last_seq: 0, agent: HELLO } })
  })

  it('buildDirectResumeFrame without a hello is the v1 frame', () => {
    const frame = buildDirectResumeFrame(42, TURN, null)
    expect(frame).toEqual({ type: 'resume', last_seq: 42, turn_id: TURN })
    expect('agent' in frame).toBe(false)
    expect(parseContract('AgentResume', frame).ok).toBe(false)
  })
})

describe('classifyDirectClose', () => {
  it.each([
    [4401, '', { kind: 'auth' }],
    [4403, '', { kind: 'unavailable' }],
    [4429, '12', { kind: 'throttled', retryAfterMs: 12_000 }],
    [4429, 'busy', { kind: 'throttled', retryAfterMs: null }],
    [1008, '', { kind: 'invalid' }],
    [1009, '', { kind: 'invalid' }],
    [1006, '', { kind: 'transient' }],
    [1011, '', { kind: 'transient' }],
    [1012, '', { kind: 'transient' }],
    [1000, '', { kind: 'transient' }],
  ])('code %i reason %j gives %j', (code, reason, action) => {
    expect(classifyDirectClose(code, reason)).toEqual(action)
  })

  it('treats a close with no code as transient', () => {
    expect(classifyDirectClose(undefined, undefined)).toEqual({ kind: 'transient' })
  })
})

describe('checkDirectClientFrame (spec 1 section 10)', () => {
  const whey = { id: 'p1', type: 'product' as const, label: 'Whey' }

  it('accepts text with one mentions block', () => {
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: 'Hi @Whey' }, { type: 'mentions', v: 1, items: [whey] }]))).toBeNull()
  })

  it('accepts 8,000 characters and refuses 8,001', () => {
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: 'a'.repeat(8000) }]))).toBeNull()
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: 'a'.repeat(8001) }]))).toBe(MESSAGE_TOO_LONG)
  })

  it('refuses a message with only white space, or with no text', () => {
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: '  \n ' }]))).not.toBeNull()
    expect(checkDirectClientFrame(userMsg([{ type: 'mentions', v: 1, items: [whey] }]))).not.toBeNull()
  })

  it('refuses 17 text blocks', () => {
    const blocks = Array.from({ length: 17 }, (): WorkerContentBlock => ({ type: 'text', text: 'x' }))
    expect(checkDirectClientFrame(userMsg(blocks))).not.toBeNull()
  })

  it('refuses 11 mentions, a long label, a long id, and two mentions blocks', () => {
    const many = Array.from({ length: 11 }, (_, index) => ({ id: `p${index}`, type: 'product' as const, label: `P${index}` }))
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: 'x' }, { type: 'mentions', v: 1, items: many }]))).toBe(TOO_MANY_MENTIONS)
    const longLabel = { ...whey, label: 'L'.repeat(301) }
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: 'x' }, { type: 'mentions', v: 1, items: [longLabel] }]))).not.toBeNull()
    const longId = { ...whey, id: 'i'.repeat(257) }
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: 'x' }, { type: 'mentions', v: 1, items: [longId] }]))).not.toBeNull()
    const two: WorkerContentBlock[] = [{ type: 'text', text: 'x' }, { type: 'mentions', v: 1, items: [whey] }, { type: 'mentions', v: 1, items: [whey] }]
    expect(checkDirectClientFrame(userMsg(two))).not.toBeNull()
  })

  it('refuses a tool_use or thinking block in a user message', () => {
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: 'x' }, { type: 'tool_use', id: 'u1', name: 'search_products', input: {} }]))).not.toBeNull()
    expect(checkDirectClientFrame(userMsg([{ type: 'thinking', thinking: 'x' }]))).not.toBeNull()
  })

  it('accepts a small answer frame and refuses a frame over 64 KiB', () => {
    const answer = (text: string): WorkerTurnFrame => ({
      type: 'tool_result',
      turn_id: 't2',
      tool_use_id: 'q1',
      content: [{ type: 'tool_result', tool_use_id: 'q1', content: [{ type: 'json', json: { answers: [text] } }] }],
    })
    expect(checkDirectClientFrame(answer('Yes'))).toBeNull()
    expect(checkDirectClientFrame(answer('é'.repeat(33_000)))).not.toBeNull()
  })
})
