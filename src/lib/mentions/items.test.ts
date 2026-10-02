import { describe, expect, it } from 'vitest'
import { mentionItemsFromBlocks, uniqueMentions, validMentionItems } from './items'

describe('validMentionItems', () => {
  it('keeps a product and a category and drops a bad row, an empty id, and an empty label', () => {
    expect(validMentionItems([
      { id: 'p1', type: 'product', label: 'Whey' },
      { id: 'creatine', type: 'category', label: 'Creatine' },
      { id: 'p2', type: 'brand', label: 'MB' },
      { type: 'product', label: 'No id' },
      { id: 'p3', type: 'product', label: 'A'.repeat(301) },
      { id: 'p4', type: 'product', label: 'A'.repeat(300) },
      { id: '', type: 'product', label: 'No id' },
      { id: 'p5', type: 'product', label: '' },
      null,
    ])).toEqual([
      { id: 'p1', type: 'product', label: 'Whey' },
      { id: 'creatine', type: 'category', label: 'Creatine' },
      { id: 'p4', type: 'product', label: 'A'.repeat(300) },
    ])
  })
})

describe('mentionItemsFromBlocks', () => {
  it('reads the first mentions block with v equal to 1', () => {
    expect(mentionItemsFromBlocks([
      { type: 'text', text: 'Hi' },
      { type: 'mentions', v: 2, items: [{ id: 'old', type: 'product', label: 'Old' }] },
      { type: 'mentions', v: 1, items: [{ id: 'p1', type: 'product', label: 'Whey' }, { id: '', type: 'product', label: 'Blank' }] },
    ])).toEqual([
      { id: 'p1', type: 'product', label: 'Whey' },
    ])
  })

  it('returns nothing when the block is missing', () => {
    expect(mentionItemsFromBlocks([{ type: 'text', text: 'Hi' }])).toEqual([])
    expect(mentionItemsFromBlocks(null)).toEqual([])
  })
})

describe('uniqueMentions', () => {
  it('keeps the first item per type and id', () => {
    expect(uniqueMentions([
      { id: 'p1', type: 'product', label: 'Whey' },
      { id: 'p1', type: 'product', label: 'Whey' },
      { id: 'p1', type: 'category', label: 'Same id, other type' },
    ])).toEqual([
      { id: 'p1', type: 'product', label: 'Whey' },
      { id: 'p1', type: 'category', label: 'Same id, other type' },
    ])
  })

  it('stops at the limit', () => {
    const items = Array.from({ length: 12 }, (_, index) => ({ id: `p${index}`, type: 'product' as const, label: `P${index}` }))
    expect(uniqueMentions(items, 10)).toHaveLength(10)
  })
})
