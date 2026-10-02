import type { AutocompleteResult, FetchResult } from '../catalog-api'
import { SEARCH_DELAY_MS, SEARCH_TIMEOUT_MS } from './rules'

export type MentionSearchState =
  | { status: 'idle' }
  | { status: 'loading'; query: string }
  | { status: 'done'; query: string; result: AutocompleteResult }
  | { status: 'error'; query: string }

export interface MentionSearchDeps {
  fetch: (query: string, signal: AbortSignal) => Promise<FetchResult<AutocompleteResult>>
  onState: (state: MentionSearchState) => void
  delayMs?: number
  timeoutMs?: number
}

export interface MentionSearch {
  /** Search for the text after @. A newer call replaces an older one (spec 04b R4). */
  query: (text: string) => void
  /** Stop all work and report idle. */
  cancel: () => void
}

export function createMentionSearch(deps: MentionSearchDeps): MentionSearch {
  const delayMs = deps.delayMs ?? SEARCH_DELAY_MS
  const timeoutMs = deps.timeoutMs ?? SEARCH_TIMEOUT_MS
  let delay: ReturnType<typeof setTimeout> | null = null
  let timeout: ReturnType<typeof setTimeout> | null = null
  let controller: AbortController | null = null
  let generation = 0

  function stop(): void {
    if (delay) clearTimeout(delay)
    if (timeout) clearTimeout(timeout)
    delay = null
    timeout = null
    controller?.abort()
    controller = null
  }

  function run(text: string, id: number): void {
    const current = new AbortController()
    controller = current
    timeout = setTimeout(() => current.abort(), timeoutMs)
    deps.onState({ status: 'loading', query: text })
    void deps.fetch(text, current.signal).then(result => {
      if (id !== generation) return
      if (timeout) clearTimeout(timeout)
      timeout = null
      controller = null
      deps.onState(result.ok ? { status: 'done', query: text, result: result.data } : { status: 'error', query: text })
    })
  }

  return {
    query(text: string) {
      stop()
      generation += 1
      const id = generation
      delay = setTimeout(() => {
        delay = null
        run(text, id)
      }, delayMs)
    },
    cancel() {
      stop()
      generation += 1
      deps.onState({ status: 'idle' })
    },
  }
}
