// Adversarial scenarios from internal/opus-code-review.md (subagent bc-d817d896-36f2-5589-b9a2-7e4d78010286).
// Ran against kyaloon-ios-chat@d30d5d6 via absolute imports: A1, A2, C, D, E fail; the positive case passes.
// Drop into src/ as-is; imports are relative to src/.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatSession } from './lib/chat/stream/ChatSession'
import { makeEmptyEntry, reduceEntry } from './lib/chat/reduce-entry'
import type { ChatStreamEvent } from './lib/chat/stream/events'

class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  readonly sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: (() => void) | null = null
  readyState = 0
  constructor(readonly url: string, readonly protocols?: string | string[]) { FakeWebSocket.instances.push(this) }
  send(data: string) { this.sent.push(data) }
  close() { this.readyState = 3; this.onclose?.() }
  open() { this.readyState = 1; this.onopen?.() }
  emit(data: unknown) { this.onmessage?.({ data: JSON.stringify(data) }) }
}

const CHAT_ID = '11111111-1111-4111-8111-111111111111'
function makeSession() {
  FakeWebSocket.instances = []
  return new ChatSession({
    apiBase: 'https://api.example.com/api',
    chatId: CHAT_ID,
    userId: 'temp-guest',
    createWebSocket: (url, protocols) => new FakeWebSocket(url, protocols) as unknown as WebSocket,
    makeTurnId: () => 'turn-1',
  })
}
const types = (s: FakeWebSocket) => s.sent.map(r => (JSON.parse(r) as { type: string }).type)
function render(events: ChatStreamEvent[]) {
  let entry = makeEmptyEntry()
  for (const e of events) entry = reduceEntry(entry, e, 'ui-turn')
  return entry.messages.filter(m => m.role === 'assistant').map(m => m.content)
}

afterEach(() => { vi.useRealTimers() })

describe('A: text -> data tool -> text in one turn', () => {
  it('A1 shared seq per block (Worker doc): first block survives', async () => {
    const s = makeSession()
    const events: ChatStreamEvent[] = []
    const done = s.send({ messages: [{ role: 'user', content: 'hi' }], lastSeq: 10 }, e => events.push(e))
    const ws = FakeWebSocket.instances[0]
    ws.open(); ws.emit({ type: 'turn_end', seq: 10 })
    ws.emit({ type: 'block_end', seq: 11, block: { type: 'text', text: 'hi' } })
    ws.emit({ type: 'turn_begin', turn_id: 'turn-1', seq: 12 })
    ws.emit({ type: 'delta', seq: 12, block: { type: 'text', text: 'Let me ' } })
    ws.emit({ type: 'delta', seq: 12, block: { type: 'text', text: 'search.' } })
    ws.emit({ type: 'block_end', seq: 12, block: { type: 'text', text: 'Let me search.' } })
    ws.emit({ type: 'tool_progress', tool_use_id: 't1', name: 'search_products', status: 'running' })
    ws.emit({ type: 'tool_progress', tool_use_id: 't1', name: 'search_products', status: 'complete' })
    ws.emit({ type: 'block_end', seq: 14, block: { type: 'tool_result', tool_use_id: 't1', content: [] } })
    ws.emit({ type: 'delta', seq: 15, block: { type: 'text', text: 'Here ' } })
    ws.emit({ type: 'delta', seq: 15, block: { type: 'text', text: 'are three.' } })
    ws.emit({ type: 'block_end', seq: 15, block: { type: 'text', text: 'Here are three.' } })
    ws.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 15 })
    await done
    const shown = render(events).join('\n')
    expect(shown).toContain('Let me search.')
    expect(shown).toContain('Here are three.')
  })

  it('A2 distinct seq per delta (old web test model): second block not duplicated', async () => {
    const s = makeSession()
    const events: ChatStreamEvent[] = []
    const done = s.send({ messages: [{ role: 'user', content: 'hi' }], lastSeq: 0 }, e => events.push(e))
    const ws = FakeWebSocket.instances[0]
    ws.open(); ws.emit({ type: 'turn_end', seq: 0 })
    ws.emit({ type: 'delta', seq: 1, block: { type: 'text', text: 'Let me ' } })
    ws.emit({ type: 'delta', seq: 2, block: { type: 'text', text: 'search.' } })
    ws.emit({ type: 'block_end', seq: 3, block: { type: 'text', text: 'Let me search.' } })
    ws.emit({ type: 'tool_progress', tool_use_id: 't1', name: 'search_products', status: 'complete' })
    ws.emit({ type: 'delta', seq: 5, block: { type: 'text', text: 'Here ' } })
    ws.emit({ type: 'delta', seq: 6, block: { type: 'text', text: 'are three.' } })
    ws.emit({ type: 'block_end', seq: 7, block: { type: 'text', text: 'Here are three.' } })
    ws.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 7 })
    await done
    const shown = render(events).join('\n')
    expect(shown.split('Here are three.').length - 1).toBe(1)
  })
})

describe('C: socket drops before the resume sentinel on the first open', () => {
  it('user_msg is eventually sent', async () => {
    vi.useFakeTimers()
    const s = makeSession()
    const done = s.send({ messages: [{ role: 'user', content: 'hi' }], lastSeq: 0 }, () => {})
    done.catch(() => {})
    const ws1 = FakeWebSocket.instances[0]
    ws1.open()
    ws1.close()
    await vi.advanceTimersByTimeAsync(1000)
    const ws2 = FakeWebSocket.instances[1]
    ws2.open(); ws2.emit({ type: 'turn_end', seq: 0 })
    expect(types(ws2)).toContain('user_msg')
  })
})

describe('D: drop after user_msg, before the echo arrives', () => {
  it('replayed user row is not rendered as assistant text', async () => {
    vi.useFakeTimers()
    const s = makeSession()
    const events: ChatStreamEvent[] = []
    const done = s.send({ messages: [{ role: 'user', content: 'best omega-3?' }], lastSeq: 10 }, e => events.push(e))
    const ws1 = FakeWebSocket.instances[0]
    ws1.open(); ws1.emit({ type: 'turn_end', seq: 10 })
    ws1.close()
    await vi.advanceTimersByTimeAsync(1000)
    const ws2 = FakeWebSocket.instances[1]
    ws2.open()
    ws2.emit({ type: 'block_end', seq: 11, block: { type: 'text', text: 'best omega-3?' } })
    ws2.emit({ type: 'block_end', seq: 13, block: { type: 'text', text: 'Fish oil with EPA.' } })
    ws2.emit({ type: 'turn_end', seq: 13 })
    ws2.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 13 })
    await done
    expect(render(events)).not.toContain('best omega-3?')
  })
})

describe('E: preconnect on an existing chat, send before the sentinel', () => {
  it('resumes at the chat version and does not render history into the new turn', async () => {
    const s = makeSession()
    s.preconnect(40)
    const ws = FakeWebSocket.instances[0]
    ws.open()
    const resume = JSON.parse(ws.sent[0]) as { last_seq: number }
    const events: ChatStreamEvent[] = []
    const done = s.send({ messages: [{ role: 'user', content: 'next q' }], lastSeq: 40 }, e => events.push(e))
    ws.emit({ type: 'block_end', seq: 1, block: { type: 'text', text: 'old user question' } })
    ws.emit({ type: 'block_end', seq: 3, block: { type: 'text', text: 'old assistant answer' } })
    ws.emit({ type: 'turn_end', seq: 40 })
    ws.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 42 })
    await done
    // Needs preconnect(lastSeq) to pass the first half.
    expect({ resume_last_seq: resume.last_seq, rendered: render(events) }).toEqual({ resume_last_seq: 40, rendered: [] })
  })
})

describe('Positive: shared-seq drop mid-block then replay', () => {
  it('replaces the partial with the replayed full block', async () => {
    vi.useFakeTimers()
    const s = makeSession()
    const events: ChatStreamEvent[] = []
    const done = s.send({ messages: [{ role: 'user', content: 'q' }], lastSeq: 10 }, e => events.push(e))
    const ws1 = FakeWebSocket.instances[0]
    ws1.open(); ws1.emit({ type: 'turn_end', seq: 10 })
    ws1.emit({ type: 'block_end', seq: 11, block: { type: 'text', text: 'q' } })
    ws1.emit({ type: 'turn_begin', turn_id: 'turn-1', seq: 12 })
    ws1.emit({ type: 'delta', seq: 12, block: { type: 'text', text: 'Magnes' } })
    ws1.close()
    await vi.advanceTimersByTimeAsync(1000)
    const ws2 = FakeWebSocket.instances[1]
    ws2.open()
    const resume = JSON.parse(ws2.sent[0]) as { last_seq: number }
    ws2.emit({ type: 'block_end', seq: 12, block: { type: 'text', text: 'Magnesium glycinate.' } })
    ws2.emit({ type: 'turn_end', seq: 12 })
    ws2.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 12 })
    await done
    expect({ last_seq: resume.last_seq, rendered: render(events) }).toEqual({ last_seq: 11, rendered: ['Magnesium glycinate.'] })
  })
})
