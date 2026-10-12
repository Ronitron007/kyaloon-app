import { describe, expect, it } from 'vitest'
import { DOCUMENT_REF_SPAN as BRIDGE_SPAN, ObserveCall } from './bridge'
import { DOCUMENT_REF_SPAN, RefRegistry } from './refs'

function numbered(registry: RefRegistry<object>, element: object): number {
  const ref = registry.refFor(element)
  if (ref === undefined) throw new Error('the registry gave no number')
  return ref
}

describe('RefRegistry', () => {
  it('uses the window of the bridge schema, so the largest base keeps every ref valid', () => {
    expect(DOCUMENT_REF_SPAN).toBe(10_000_000)
    expect(BRIDGE_SPAN).toBe(DOCUMENT_REF_SPAN)
    expect(ObserveCall.safeParse({ ref_base: 213 * DOCUMENT_REF_SPAN, payment_hosts: [] }).success).toBe(true)
    expect(213 * DOCUMENT_REF_SPAN + DOCUMENT_REF_SPAN - 1).toBeLessThanOrEqual(2_147_483_647)
  })

  it('numbers each element once, from the first base of the document', () => {
    const registry = new RefRegistry<object>()
    registry.setBase(30_000_000)
    registry.setBase(40_000_000)
    const first = {}
    const second = {}
    expect(registry.refFor(first)).toBe(30_000_001)
    expect(registry.refFor(second)).toBe(30_000_002)
    expect(registry.refFor(first)).toBe(30_000_001)
    expect(registry.element(30_000_002)).toBe(second)
    expect(registry.element(30_000_003)).toBeUndefined()
  })

  it('looks up the ref of an element without giving a new number', () => {
    const registry = new RefRegistry<object>()
    registry.setBase(30_000_000)
    const known = {}
    const unknown = {}
    const ref = numbered(registry, known)
    expect(registry.existingRef(known)).toBe(ref)
    expect(registry.existingRef(unknown)).toBeUndefined()
    expect(registry.refFor(unknown)).toBe(ref + 1)
  })

  it('knows each ref that it gave in this document, and no other number', () => {
    const registry = new RefRegistry<object>()
    registry.setBase(30_000_000)
    const ref = numbered(registry, {})
    expect(registry.knows(ref)).toBe(true)
    expect(registry.knows(ref + 1)).toBe(false)
    expect(registry.knows(12)).toBe(false)
    expect(registry.knows(40_000_001)).toBe(false)
  })

  it('refuses a base that is not a multiple of 10,000,000 from 0 to 2,130,000,000', () => {
    expect(() => new RefRegistry<object>().setBase(300_000)).toThrow(RangeError)
    expect(() => new RefRegistry<object>().setBase(-10_000_000)).toThrow(RangeError)
    expect(() => new RefRegistry<object>().setBase(2_140_000_000)).toThrow(RangeError)
    expect(ObserveCall.safeParse({ ref_base: 2_140_000_000, payment_hosts: [] }).success).toBe(false)
    expect(() => new RefRegistry<object>().setBase(2_130_000_000)).not.toThrow()
    expect(() => new RefRegistry<object>().setBase(0)).not.toThrow()
  })

  it('gives the last numbers of its window, then no number, and never throws', () => {
    const registry = new RefRegistry<object>(DOCUMENT_REF_SPAN - 3)
    registry.setBase(20_000_000)
    const first = {}
    expect(registry.refFor(first)).toBe(29_999_998)
    expect(registry.refFor({})).toBe(29_999_999)
    expect(registry.refFor({})).toBeUndefined()
    expect(registry.refFor({})).toBeUndefined()
    expect(registry.refFor(first)).toBe(29_999_998)
  })

  it('marks an element fresh only when the reader first saw it after the previous observe', () => {
    const registry = new RefRegistry<object>()
    registry.setBase(10_000_000)
    const old = {}
    const scrolled = {}
    const listed = {}
    const added = {}

    registry.beginObserve()
    registry.see(old)
    registry.see(scrolled)
    const oldRef = numbered(registry, old)
    registry.endObserve()
    expect(registry.isFresh(oldRef)).toBe(false)

    const listedRef = numbered(registry, listed)

    registry.beginObserve()
    registry.see(old)
    registry.see(scrolled)
    registry.see(added)
    const scrolledRef = numbered(registry, scrolled)
    const addedRef = numbered(registry, added)
    expect([oldRef, scrolledRef, listedRef, addedRef].map((ref) => registry.isFresh(ref))).toEqual([false, false, true, true])
    registry.endObserve()

    registry.beginObserve()
    expect([oldRef, scrolledRef, listedRef, addedRef].map((ref) => registry.isFresh(ref))).toEqual([false, false, false, false])
    registry.endObserve()
  })
})
