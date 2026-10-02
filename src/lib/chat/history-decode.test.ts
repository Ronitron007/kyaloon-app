import { describe, expect, it } from 'vitest'
import { decodeChatHistory } from './history-decode'

describe('mention items in history', () => {
  it('copies valid items onto the user message', () => {
    const decoded = decodeChatHistory({
      version: 3,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: 'Hi @Whey' },
          {
            type: 'mentions',
            v: 1,
            items: [
              { id: 'p1', type: 'product', label: 'Whey' },
              { id: 'bad', type: 'brand', label: 'Nope' },
              { id: 'long', type: 'product', label: 'A'.repeat(301) },
            ],
          },
        ],
      }],
    })
    expect(decoded.messages[0]?.content).toBe('Hi @Whey')
    expect(decoded.messages[0]?.mentions).toEqual([{ id: 'p1', type: 'product', label: 'Whey' }])
  })

  it('does not copy items onto an assistant message', () => {
    const decoded = decodeChatHistory({
      version: 3,
      messages: [{
        role: 'assistant',
        content: [
          { type: 'text', text: 'Noted' },
          { type: 'mentions', v: 1, items: [{ id: 'p1', type: 'product', label: 'Whey' }] },
        ],
      }],
    })
    expect(decoded.messages[0]?.mentions).toBeUndefined()
  })
})
