import { describe, expect, it } from 'vitest'
import { ObserveCall } from './bridge'
import { DOCUMENT_REF_SPAN, RefRegistry } from './refs'

const BASE = 3 * DOCUMENT_REF_SPAN

describe('RefRegistry', () => {
  it('shares its window with the bridge schema, so every base is a multiple of the window', () => {
    expect(ObserveCall.safeParse({ ref_base: BASE, payment_hosts: [] }).success).toBe(true)
    expect(ObserveCall.safeParse({ ref_base: BASE + 1, payment_hosts: [] }).success).toBe(false)
  })

  it('numbers each element once, from the base of the call that gives the first ref', () => {
    const registry = new RefRegistry<object>()
    registry.setBase(BASE)
    const first = {}
    const second = {}
    expect(registry.refFor(first)).toBe(BASE + 1)
    registry.setBase(BASE + DOCUMENT_REF_SPAN)
    expect(registry.refFor(second)).toBe(BASE + 2)
    expect(registry.refFor(first)).toBe(BASE + 1)
    expect(registry.element(BASE + 2)).toBe(second)
    expect(registry.element(BASE + 3)).toBeUndefined()
  })

  it('gives the last numbers of its window, then no number, and never throws', () => {
    const registry = new RefRegistry<object>(DOCUMENT_REF_SPAN - 3)
    registry.setBase(BASE)
    const first = {}
    expect(registry.refFor(first)).toBe(BASE + DOCUMENT_REF_SPAN - 2)
    expect(registry.refFor({})).toBe(BASE + DOCUMENT_REF_SPAN - 1)
    expect(registry.refFor({})).toBeUndefined()
    expect(registry.refFor({})).toBeUndefined()
    expect(registry.refFor(first)).toBe(BASE + DOCUMENT_REF_SPAN - 2)
    expect(registry.nextRef()).toBeUndefined()
  })

  it('marks an element fresh only when the reader first noticed it after the previous observe', () => {
    const registry = new RefRegistry<object>()
    registry.setBase(BASE)
    const old = {}
    const scrolled = {}
    const listed = {}
    const added = {}

    registry.beginObserve()
    registry.notice(old)
    registry.notice(scrolled)
    registry.refFor(old)
    expect(registry.isFresh(old)).toBe(false)
    registry.endObserve()

    registry.refFor(listed)

    registry.beginObserve()
    registry.notice(old)
    registry.notice(scrolled)
    registry.notice(added)
    registry.refFor(scrolled)
    registry.refFor(added)
    expect([old, scrolled, listed, added].map((element) => registry.isFresh(element))).toEqual([false, false, true, true])
    registry.endObserve()

    registry.beginObserve()
    expect([old, scrolled, listed, added].map((element) => registry.isFresh(element))).toEqual([false, false, false, false])
    registry.endObserve()
  })
})
