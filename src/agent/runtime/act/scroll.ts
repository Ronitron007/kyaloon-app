import { boxOf, readViewport, visiblePart } from '../reader/layout'
import { textLines } from '../reader/lines'
import { getElementComputedStyle, isElementVisible } from '../vendor/playwright/injected/domUtils'
import { normalizeWhiteSpace } from '../vendor/playwright/isomorphic/stringUtils'
import { scrollIntoView } from './targets'

export type Direction = 'up' | 'down'

/** One screen of `scroll` is 90 % of the viewport height (spec 5.6), so the next screen repeats the last lines. */
const SCREEN_SHARE = 0.9
const SCROLLABLE = /^(?:auto|scroll|overlay)$/
const EDGE = 1

function windowScrolls(): boolean {
  const scroller = document.scrollingElement ?? document.documentElement
  return scroller.scrollHeight > window.innerHeight + EDGE
}

/**
 * The largest scroll box in view, for a page that scrolls an inner element instead of the window. An open sheet that
 * locks the page scrolls its own box.
 */
function innerScroller(): Element | undefined {
  const viewport = readViewport()
  let best: Element | undefined
  let bestArea = 0
  for (const element of document.body?.querySelectorAll('*') ?? []) {
    if (element.scrollHeight <= element.clientHeight + EDGE) continue
    const style = getElementComputedStyle(element)
    if (style === undefined || !SCROLLABLE.test(style.overflowY) || !isElementVisible(element)) continue
    const box = boxOf(element)
    const part = box && visiblePart(box, viewport)
    if (part === undefined) continue
    const area = (part.right - part.left) * (part.bottom - part.top)
    if (area > bestArea) {
      best = element
      bestArea = area
    }
  }
  return best
}

/** Scrolls the page by `screens` × 90 % of the viewport. True when something moved. */
export function scrollPage(direction: Direction, screens: number): boolean {
  const top = (direction === 'down' ? 1 : -1) * SCREEN_SHARE * window.innerHeight * screens
  const inner = windowScrolls() ? undefined : innerScroller()
  if (inner === undefined) {
    const before = window.scrollY
    window.scrollBy({ top, behavior: 'instant' })
    return Math.abs(window.scrollY - before) >= EDGE
  }
  const before = inner.scrollTop
  inner.scrollBy({ top, behavior: 'instant' })
  return Math.abs(inner.scrollTop - before) >= EDGE
}

/** The element of the first visible text that holds `text` (case-insensitive), in reading order. */
export function findText(text: string): Element | undefined {
  const body = document.body
  if (body === null) return undefined
  const wanted = normalizeWhiteSpace(text).toLowerCase()
  const line = textLines(body).find((candidate) => candidate.text.toLowerCase().includes(wanted))
  if (line === undefined) return undefined
  const node = line.nodes.find((candidate) => candidate.data.toLowerCase().includes(wanted)) ?? line.nodes[0]
  return node?.parentElement ?? undefined
}

/** `scroll_to_text` (spec 5.6): the first visible match into view. */
export function scrollToText(text: string): boolean {
  const element = findText(text)
  if (element === undefined) return false
  scrollIntoView(element)
  return true
}
