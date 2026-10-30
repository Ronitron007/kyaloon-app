import { describe, expect, it } from 'vitest'
import { applyIfCurrent, createLoadGenerations } from './switch-load'

describe('load generations', () => {
  it('discards a stale load after a newer load of the same chat has resolved', () => {
    const gens = createLoadGenerations()
    const first = gens.begin('A')
    const second = gens.begin('A')
    let messages: string[] = []
    applyIfCurrent(gens, 'A', second, () => {
      messages = ['gen-2']
    })
    applyIfCurrent(gens, 'A', first, () => {
      messages = ['gen-1']
    })
    expect(first).toBe(1)
    expect(second).toBe(2)
    expect(gens.isCurrent('A', 1)).toBe(false)
    expect(messages).toEqual(['gen-2'])
  })

  it('keeps loads of different chats current', () => {
    const gens = createLoadGenerations()
    const a = gens.begin('A')
    const b = gens.begin('B')
    let appliedA = false
    let appliedB = false
    applyIfCurrent(gens, 'A', a, () => {
      appliedA = true
    })
    applyIfCurrent(gens, 'B', b, () => {
      appliedB = true
    })
    const a2 = gens.begin('A')
    expect(a).toBe(1)
    expect(b).toBe(1)
    expect(a2).toBe(2)
    expect(gens.isCurrent('A', a)).toBe(false)
    expect(gens.isCurrent('A', a2)).toBe(true)
    expect(gens.isCurrent('B', b)).toBe(true)
    expect(appliedA).toBe(true)
    expect(appliedB).toBe(true)
  })

  it('retires only the newest generation when that generation ends', () => {
    const gens = createLoadGenerations()
    const first = gens.begin('A')
    const second = gens.begin('A')
    const other = gens.begin('B')
    gens.end('A', first)
    expect(gens.isCurrent('A', second)).toBe(true)
    expect(gens.isCurrent('A', first)).toBe(false)
    expect(gens.isCurrent('B', other)).toBe(true)
    gens.end('A', second)
    expect(gens.isCurrent('A', second)).toBe(false)
    expect(gens.isCurrent('A', first)).toBe(false)
    expect(gens.isCurrent('B', other)).toBe(true)
    const third = gens.begin('A')
    expect(third).toBe(3)
    expect(gens.isCurrent('A', third)).toBe(true)
  })

  it('clears loading only when the finishing generation is still current', () => {
    const gens = createLoadGenerations()
    const first = gens.begin('A')
    const second = gens.begin('A')
    let isLoading = true
    applyIfCurrent(gens, 'A', first, () => {
      isLoading = false
    })
    expect(isLoading).toBe(true)
    expect(gens.isCurrent('A', first)).toBe(false)
    applyIfCurrent(gens, 'A', second, () => {
      isLoading = false
    })
    expect(isLoading).toBe(false)
    expect(gens.isCurrent('A', second)).toBe(true)
  })
})
