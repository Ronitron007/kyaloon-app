import type { NativeAction } from '../../agent-contracts'
import type { RefRegistry } from '../refs'
import { normalizeWhiteSpace } from '../text'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'
import { pageRoot, ReadLines, READ_KINDS, READ_UNITS, textBlocks, type Block } from './reads'
import { bringIntoView, resolveTarget, type Done, type Prepared } from './targets'
import { nextFrame, quietFor } from './wait'

type ScrollAction = Extract<NativeAction, { type: 'scroll' }>
type ScrollToTextAction = Extract<NativeAction, { type: 'scroll_to_text' }>
type CollectAction = Extract<NativeAction, { type: 'scroll_and_collect' }>
type Direction = 'up' | 'down'

const SCREEN = 0.9
const COLLECT_SCROLLS = 10
const COLLECT_QUIET_MS = 150
const COLLECT_WAIT_MS = 1000

export function prepareScroll(action: ScrollAction, registry: RefRegistry): Prepared {
  if ('direction' in action) return { run: () => scrollPage(action.direction, action.screens ?? 1) }
  const resolved = resolveTarget(action, registry)
  if ('reason' in resolved) return { status: 'not_run', reason: resolved.reason }
  const { element } = resolved
  if (!isElementVisible(element)) return { status: 'not_run', reason: 'hidden' }
  return {
    run: async () => {
      bringIntoView(element)
      await nextFrame()
      return { status: 'ok' }
    },
  }
}

export function prepareScrollToText(action: ScrollToTextAction): Prepared {
  const needle = normalizeWhiteSpace(action.text).toLowerCase()
  const block = textBlocks(pageRoot()).find((candidate) => candidate.text.toLowerCase().includes(needle))
  if (block === undefined) return { status: 'not_run', reason: 'text_not_found' }
  const anchor = block.nodes.find((node) => normalizeWhiteSpace(node.data).toLowerCase().includes(needle))?.parentElement ?? block.element
  return {
    run: async () => {
      anchor.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
      await nextFrame()
      return { status: 'ok' }
    },
  }
}

export function prepareCollect(action: CollectAction): Prepared {
  return { run: () => collect(action.direction, action.max_scrolls ?? COLLECT_SCROLLS) }
}

async function scrollPage(direction: Direction, screens: number): Promise<Done> {
  return (await scrollBy(direction, screens)) ? { status: 'ok' } : { status: 'no_effect', reason: 'no_change' }
}

async function scrollBy(direction: Direction, screens: number): Promise<boolean> {
  const before = window.scrollY
  window.scrollBy({ top: (direction === 'down' ? 1 : -1) * SCREEN * window.innerHeight * screens, behavior: 'instant' })
  await nextFrame()
  return window.scrollY !== before
}

async function collect(direction: Direction, maxScrolls: number): Promise<Done> {
  const out = new ReadLines(READ_UNITS)
  const taken = new Map<Text, string>()
  const take = (): void => {
    for (const block of textBlocks(pageRoot())) {
      const first = block.nodes[0]
      if (first === undefined || taken.get(first) === block.text || !inView(block)) continue
      taken.set(first, block.text)
      out.text(block.text)
    }
  }
  take()
  let scrolls = 0
  while (scrolls < maxScrolls && !out.full && (await scrollBy(direction, 1))) {
    scrolls += 1
    await quietFor(COLLECT_QUIET_MS, COLLECT_WAIT_MS)
    take()
  }
  return { status: 'ok', detail: `scrolls:${scrolls}`, read: out.read(READ_KINDS.scroll_and_collect) }
}

function inView(block: Block): boolean {
  const first = block.nodes[0]
  const last = block.nodes.at(-1)
  if (first === undefined || last === undefined) return false
  const range = document.createRange()
  range.setStart(first, 0)
  range.setEnd(last, last.length)
  const rect = range.getBoundingClientRect()
  return rect.bottom > 0 && rect.top < window.innerHeight
}
