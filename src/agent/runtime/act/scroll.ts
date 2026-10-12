import { boxOf, readViewport, visiblePart } from '../reader/layout'
import { findLine } from '../reader/lines'
import { getElementComputedStyle, isElementVisible, parentElementOrShadowHost } from '../vendor/playwright/injected/domUtils'
import { normalizeWhiteSpace } from '../vendor/playwright/isomorphic/stringUtils'
import { scrollIntoViewIfNeeded } from './targets'

export type Direction = 'up' | 'down'

/** One screen of `scroll` is 90 % of the viewport height (spec 5.6), so the next screen repeats the last lines. */
const SCREEN_SHARE = 0.9
const SCROLLABLE = /^(?:auto|scroll|overlay)$/
const LOCKED = /^(?:hidden|clip)$/
const EDGE = 1

/**
 * The page is locked when the viewport hides its overflow, for example `overflow: hidden` on the body under an open
 * sheet. A script can still move such a window, but the user cannot see the move, so the window counts as not moving.
 */
function windowLocked(): boolean {
  const root = getElementComputedStyle(document.documentElement)
  const body = document.body === null ? undefined : getElementComputedStyle(document.body)
  // The viewport takes the overflow of the root element, or the overflow of the body when the root shows its overflow.
  const overflow = root !== undefined && root.overflowY !== 'visible' ? root.overflowY : body?.overflowY
  return overflow !== undefined && LOCKED.test(overflow)
}

function moveWindow(move: () => void): boolean {
  if (windowLocked()) return false
  const before = window.scrollY
  move()
  return Math.abs(window.scrollY - before) >= EDGE
}

function canMove(element: Element, direction: Direction): boolean {
  return direction === 'down' ? element.scrollTop + element.clientHeight < element.scrollHeight - EDGE : element.scrollTop >= EDGE
}

function isScrollBox(element: Element, direction: Direction): boolean {
  if (element === document.documentElement || element === document.scrollingElement) return false
  if (element.scrollHeight <= element.clientHeight + EDGE || !canMove(element, direction)) return false
  const style = getElementComputedStyle(element)
  return style !== undefined && SCROLLABLE.test(style.overflowY) && isElementVisible(element)
}

/**
 * The inner scroll box that a user would move: the nearest scroll box that holds the element at the center of the
 * viewport, else the largest scroll box in view. Only a box that can still move in the direction counts.
 */
function innerScroller(direction: Direction): Element | undefined {
  const viewport = readViewport()
  const center = document.elementFromPoint(viewport.width / 2, viewport.height / 2) ?? undefined
  for (let current = center; current !== undefined; current = parentElementOrShadowHost(current)) {
    if (isScrollBox(current, direction)) return current
  }
  let best: Element | undefined
  let bestArea = 0
  for (const element of document.body?.querySelectorAll('*') ?? []) {
    if (!isScrollBox(element, direction)) continue
    const box = boxOf(element)
    const part = box && visiblePart(box, viewport)
    const area = part === undefined ? 0 : (part.right - part.left) * (part.bottom - part.top)
    if (area > bestArea) {
      best = element
      bestArea = area
    }
  }
  return best
}

function moveBox(direction: Direction, move: (box: Element) => void): boolean {
  const box = innerScroller(direction)
  if (box === undefined) return false
  const before = box.scrollTop
  move(box)
  return Math.abs(box.scrollTop - before) >= EDGE
}

/**
 * Scrolls by `screens` × 90 % of the viewport: the window first, and the nearest inner scroll box when the window does
 * not move. True when something moved.
 */
export function scrollPage(direction: Direction, screens: number): boolean {
  const top = (direction === 'down' ? 1 : -1) * SCREEN_SHARE * window.innerHeight * screens
  return moveWindow(() => window.scrollBy({ top, behavior: 'instant' })) || moveBox(direction, (box) => box.scrollBy({ top, behavior: 'instant' }))
}

/** Home (`up`) and End (`down`): the window to its edge, or the nearest inner scroll box when the window does not move. */
export function scrollToEdge(direction: Direction): boolean {
  const scroller = document.scrollingElement ?? document.documentElement
  const edge = (box: Element) => (direction === 'down' ? box.scrollHeight : 0)
  return moveWindow(() => window.scrollTo({ top: edge(scroller), behavior: 'instant' })) || moveBox(direction, (box) => box.scrollTo({ top: edge(box), behavior: 'instant' }))
}

/** The element of the first visible text that holds `text` (case-insensitive), in reading order. */
export function findText(text: string): Element | undefined {
  const body = document.body
  if (body === null) return undefined
  const line = findLine(body, text)
  if (line === undefined) return undefined
  const wanted = normalizeWhiteSpace(text).toLowerCase()
  const node = line.nodes.find((candidate) => candidate.data.toLowerCase().includes(wanted)) ?? line.nodes[0]
  return node?.parentElement ?? undefined
}

/** `scroll_to_text` (spec 5.6): the first visible match into view. */
export function scrollToText(text: string): boolean {
  const element = findText(text)
  if (element === undefined) return false
  scrollIntoViewIfNeeded(element)
  return true
}
