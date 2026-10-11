import { describe, expect, it } from 'vitest'
import { DOCUMENT_REF_SPAN, RefRegistry } from '../refs'
import { toItem, type ElementDraft } from './items'

function button(name: string): ElementDraft {
  return { kind: 'element', role: 'button', name, attrs: {}, options: [] }
}

describe('toItem', () => {
  it('gives element items while the window has numbers, then text items with the name, and never throws', () => {
    const registry = new RefRegistry<object>(DOCUMENT_REF_SPAN - 2)
    registry.setBase(10_000_000)
    const items = ['ADD', 'View cart', '', 'Notify me'].map((name) => toItem(button(name), registry.refFor({}), false))
    expect(items).toEqual([
      { kind: 'element', role: 'button', name: 'ADD', attrs: {}, options: [], ref: 19_999_999, fresh: false },
      { kind: 'text', text: 'View cart' },
      undefined,
      { kind: 'text', text: 'Notify me' },
    ])
  })

  it('keeps a static item as it is', () => {
    expect(toItem({ kind: 'heading', level: 2, text: 'Reviews' }, undefined, false)).toEqual({ kind: 'heading', level: 2, text: 'Reviews' })
  })
})
