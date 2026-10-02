import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AutocompleteResult, FetchResult } from '../catalog-api'
import { createMentionSearch, type MentionSearchState } from './search'

const RESULT: AutocompleteResult = { products: [], categories: [{ slug: 'whey', name: 'Whey', productCount: 3 }] }

function harness() {
  const states: MentionSearchState[] = []
  const calls: Array<{ query: string; signal: AbortSignal; resolve: (value: FetchResult<AutocompleteResult>) => void }> = []
  const search = createMentionSearch({
    fetch: (query, signal) => new Promise(resolve => { calls.push({ query, signal, resolve }) }),
    onState: state => { states.push(state) },
  })
  return { search, states, calls }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('createMentionSearch', () => {
  it('waits 200 ms after the last keystroke and fetches once', () => {
    const { search, calls } = harness()
    search.query('w')
    search.query('wh')
    search.query('whey')
    vi.advanceTimersByTime(199)
    expect(calls).toHaveLength(0)
    vi.advanceTimersByTime(1)
    expect(calls.map(call => call.query)).toEqual(['whey'])
  })

  it('reports loading and then the result', async () => {
    const { search, states, calls } = harness()
    search.query('whey')
    vi.advanceTimersByTime(200)
    calls[0]?.resolve({ ok: true, data: RESULT })
    await vi.runAllTimersAsync()
    expect(states).toEqual([
      { status: 'loading', query: 'whey' },
      { status: 'done', query: 'whey', result: RESULT },
    ])
  })

  it('aborts an older request and ignores its late result', async () => {
    const { search, states, calls } = harness()
    search.query('wh')
    vi.advanceTimersByTime(200)
    search.query('whey')
    expect(calls[0]?.signal.aborted).toBe(true)
    vi.advanceTimersByTime(200)
    calls[0]?.resolve({ ok: true, data: RESULT })
    calls[1]?.resolve({ ok: false, status: 500 })
    await vi.runAllTimersAsync()
    expect(states.at(-1)).toEqual({ status: 'error', query: 'whey' })
    expect(states.some(state => state.status === 'done')).toBe(false)
  })

  it('aborts after 8 seconds', () => {
    const { search, calls } = harness()
    search.query('whey')
    vi.advanceTimersByTime(200 + 8000)
    expect(calls[0]?.signal.aborted).toBe(true)
  })

  it('reports idle on cancel and drops the pending result', async () => {
    const { search, states, calls } = harness()
    search.query('whey')
    vi.advanceTimersByTime(200)
    search.cancel()
    calls[0]?.resolve({ ok: true, data: RESULT })
    await vi.runAllTimersAsync()
    expect(states.at(-1)).toEqual({ status: 'idle' })
  })
})
