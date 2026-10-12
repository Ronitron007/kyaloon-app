import type { NativeAction } from '../../agent-contracts'
import { coverage, scroller, viewport } from '../reader/layout'
import { normalizeWhiteSpace } from '../text'
import { isElementVisible, parentElementOrShadowHost } from '../vendor/playwright/injected/domUtils'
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
const SCROLLABLE = /^(?:auto|scroll|overlay)$/
const LOCKED = /^(?:hidden|clip)$/
const EDGE = 1

export function prepareScroll(action: ScrollAction): Prepared {
  if ('direction' in action) return { run: () => scrollPage(action.direction, action.screens ?? 1) }
  const resolved = resolveTarget(action)
  if ('status' in resolved) return resolved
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

/** Scrolls by `screens` × 90 % of the viewport. True when something moved. */
export function scrollBy(direction: Direction, screens: number): Promise<boolean> {
  const top = (direction === 'down' ? 1 : -1) * SCREEN * window.innerHeight * screens
  return move(direction, (box) => box.scrollBy({ top, behavior: 'instant' }))
}

/** Scrolls to the top (`up`) or the bottom (`down`). True when something moved. */
export function scrollToEdge(direction: Direction): Promise<boolean> {
  return move(direction, (box) => box.scrollTo({ top: direction === 'down' ? box.scrollHeight : 0, behavior: 'instant' }))
}

/**
 * Moves the page, or the inner scroll box in view when the page is locked or already at its edge. A shop locks the
 * page with `overflow: hidden` while a sheet or a drawer is open, and a script can still move such a page, but the
 * user sees no change, so a locked page never counts as a move.
 */
async function move(direction: Direction, moveBox: (box: Element) => void): Promise<boolean> {
  const moved = (!pageLocked() && moves(scroller(), moveBox)) || moves(innerScrollBox(direction), moveBox)
  await nextFrame()
  return moved
}

function moves(box: Element | undefined, moveBox: (box: Element) => void): boolean {
  if (box === undefined) return false
  const before = box.scrollTop
  moveBox(box)
  return Math.abs(box.scrollTop - before) >= EDGE
}

function pageLocked(): boolean {
  const root = getComputedStyle(document.documentElement).overflowY
  // The viewport takes the overflow of the root element, or of the body when the root element shows its overflow.
  const overflow = root === 'visible' && document.body !== null ? getComputedStyle(document.body).overflowY : root
  return LOCKED.test(overflow)
}

/**
 * The inner scroll box that a thumb would move: the nearest one around the center of the viewport, else the one that
 * covers the most of the viewport. Only a box that can still move in the direction counts.
 */
function innerScrollBox(direction: Direction): Element | undefined {
  const vp = viewport()
  const center = document.elementFromPoint(vp.width / 2, vp.height / 2) ?? undefined
  for (let node = center; node !== undefined; node = parentElementOrShadowHost(node)) {
    if (isScrollBox(node, direction)) return node
  }
  let best: Element | undefined
  let bestCover = 0
  for (const node of document.body?.querySelectorAll('*') ?? []) {
    if (!isScrollBox(node, direction)) continue
    const rect = node.getBoundingClientRect()
    const cover = coverage({ x: rect.x, y: rect.y, width: rect.width, height: rect.height }, vp)
    if (cover > bestCover) {
      best = node
      bestCover = cover
    }
  }
  return best
}

function isScrollBox(node: Element, direction: Direction): boolean {
  if (node === scroller() || !canMove(node, direction)) return false
  return SCROLLABLE.test(getComputedStyle(node).overflowY) && isElementVisible(node)
}

function canMove(box: Element, direction: Direction): boolean {
  return direction === 'down' ? box.scrollTop + box.clientHeight < box.scrollHeight - EDGE : box.scrollTop >= EDGE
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
