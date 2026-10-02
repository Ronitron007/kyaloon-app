import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../../chat-types'
import { buildWorkerTurnFrame } from './worker-frames'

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
