import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../../chat-types'
import { buildWorkerTurnFrame, workerFrameToEvent } from './worker-frames'

function user(content: string, mentions: ChatMessage['mentions']): ChatMessage {
  return { role: 'user', content, mentions, status: 'sending', created_at: '2026-10-02T00:00:00.000Z' }
}

describe('buildWorkerTurnFrame mentions', () => {
  it('sends one item per product across the messages of a turn', () => {
    const whey = { id: 'p1', type: 'product' as const, label: 'Whey' }
    const frame = buildWorkerTurnFrame({ turnId: 't1', messages: [user('@Whey', [whey]), user('@Whey again', [whey])] })
    expect(frame.content.at(-1)).toEqual({ type: 'mentions', v: 1, items: [whey] })
  })

  it('sends at most 10 items', () => {
    const items = Array.from({ length: 12 }, (_, index) => ({ id: `p${index}`, type: 'product' as const, label: `P${index}` }))
    const frame = buildWorkerTurnFrame({ turnId: 't1', messages: [user('many', items)] })
    const block = frame.content.at(-1)
    expect(block?.type === 'mentions' ? block.items : []).toHaveLength(10)
  })
})

describe('workerFrameToEvent device tools (N21-D29)', () => {
  const agent = {
    task_id: 'task_01JAAAAAAAAAAAAAAAAAAAAAAA',
    executor_id: '33333333-3333-4333-8333-333333333333',
    connection_id: 'conn-1',
    contracts: { name: 'agent-contracts', major: 1, hash: `sha256:${'a'.repeat(64)}` },
  }
  const toolUse = (id: string, name: string, input: Record<string, unknown>) => ({ type: 'tool_use', seq: 12, block: { type: 'tool_use', id, name, input } })

  it.each(['browser_step', 'confirm_listing', 'request_handoff', 'stop_at_payment'])('a device tool_use gives no render event (%s)', name => {
    expect(workerFrameToEvent({ ...toolUse('tu_12_0', name, {}), agent })).toBeNull()
    expect(workerFrameToEvent(toolUse('tu_12_0', name, {}))).toBeNull()
  })

  it('a render tool still gives its events', () => {
    expect(workerFrameToEvent(toolUse('tu_12_0', 'show_product_detail', { product_id: 'p1' })))
      .toEqual({ type: 'render', tool_use_id: 'tu_12_0', component: 'show_product_detail', input: { product_id: 'p1' }, seq: 12 })
    expect(workerFrameToEvent(toolUse('tu_12_1', 'start_purchase_task', {})))
      .toEqual({ type: 'render', tool_use_id: 'tu_12_1', component: 'start_purchase_task', input: {}, seq: 12 })
    expect(workerFrameToEvent({ type: 'tool_use_start', seq: 11, tool_use_id: 'tu_12_0', name: 'show_product_detail' }))
      .toEqual({ type: 'render_start', tool_use_id: 'tu_12_0', component: 'show_product_detail', seq: 11 })
  })

  it('a render_answer_card block_end gives a render event, as a render_products block_end does', () => {
    expect(workerFrameToEvent({ type: 'block_end', seq: 9, block: { type: 'tool_use', id: 'tu_9_0', name: 'render_answer_card', input: { find_id: 'find_1' } } }))
      .toEqual({ type: 'render', tool_use_id: 'tu_9_0', component: 'render_answer_card', input: { find_id: 'find_1' }, seq: 9 })
  })
})
