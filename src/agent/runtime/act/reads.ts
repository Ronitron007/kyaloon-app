import type { ReadKind } from '../../agent-contracts'
import type { ActRead } from '../bridge'
import { readViewport, textsBox, visiblePart } from '../reader/layout'
import { textLines, type TextLine } from '../reader/lines'
import type { RefRegistry } from '../refs'
import { LABEL_UNITS, cutEnd, cutUnits, sanitizePageText } from '../text'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'
import { getAriaRole, getElementAccessibleNameText } from '../vendor/playwright/injected/roleUtils'
import { normalizeWhiteSpace } from '../vendor/playwright/isomorphic/stringUtils'
import { scrollPage, type Direction } from './scroll'
import { matchingElements, visibleText } from './targets'
import { nextFrame, sleep } from './wait'

/** Release 4 budgets (contract READ_LINE_UNITS and READ_BLOCK_UNITS). The bundle cannot import the zod contract. */
export const READ_LINE_UNITS = 300
export const READ_BLOCK_UNITS = 6000
const DEFAULT_ELEMENTS = 20
const DEFAULT_COLLECT_SCROLLS = 5
// Lazy content needs a moment after each scroll before the next screen is read.
const COLLECT_PAUSE_MS = 150
// A split at a space keeps words whole, unless the space sits in the first half of the line.
const MIN_SPLIT = READ_LINE_UNITS / 2
// The landmarks that `get_readable` leaves out, by their ARIA role. A `header` inside an article has no banner role,
// so the title of a product stays.
const SKIPPED_LANDMARKS: ReadonlySet<string> = new Set(['navigation', 'banner', 'contentinfo', 'complementary', 'search', 'dialog', 'alertdialog'])
const MAIN = 'main, [role="main"]'
const FIELDS = 'input, textarea, select'

/** Splits a line into pieces of at most 300 units: at a space when it can, else at a valid UTF-16 boundary. */
function splitLine(line: string): string[] {
  const pieces: string[] = []
  let rest = line
  while (rest.length > READ_LINE_UNITS) {
    const end = cutEnd(rest, READ_LINE_UNITS)
    const space = rest.lastIndexOf(' ', end)
    const cut = space >= MIN_SPLIT ? space : end
    pieces.push(rest.slice(0, cut))
    rest = rest.slice(cut).trimStart()
  }
  if (rest !== '') pieces.push(rest)
  return pieces
}

/**
 * A read block (release 4 spec 7.2, 7.3): each line passes the page string rules (`<` and `{` replaced, valid UTF-16,
 * one line of white space), a line longer than 300 units is split, and the block stops at `cap` units.
 * `truncated` counts the units that the cap cut.
 */
export function buildRead(kind: ReadKind, raw: readonly string[], cap: number = READ_BLOCK_UNITS): ActRead {
  const lines: string[] = []
  let used = 0
  let truncated = 0
  for (const line of raw) {
    for (const piece of splitLine(sanitizePageText(normalizeWhiteSpace(line).toWellFormed()))) {
      const room = cap - used
      const kept = piece.slice(0, cutEnd(piece, Math.max(room, 0)))
      if (kept !== '') {
        lines.push(kept)
        used += kept.length
      }
      truncated += piece.length - kept.length
    }
  }
  return { kind, lines, truncated }
}

function withLines(root: Element, skip?: (element: Element, style: CSSStyleDeclaration) => boolean): string[] {
  return textLines(root, skip).map((line) => line.text)
}

/** `get_text`: the visible text of the element, or of the page, in reading order. */
export function getText(element: Element | undefined, maxChars: number | undefined): ActRead {
  const root = element ?? document.body
  return buildRead('text', root === null ? [] : withLines(root), Math.min(maxChars ?? READ_BLOCK_UNITS, READ_BLOCK_UNITS))
}

function largestMain(): Element | undefined {
  const mains = Array.from(document.querySelectorAll(MAIN)).filter(isElementVisible)
  return mains.sort((a, b) => visibleText(b).length - visibleText(a).length)[0]
}

/**
 * `get_readable`: the main content. The text of the main landmark when the page has one, else of the body, without
 * navigation, header, footer, side bars, dialogs and fixed bars. A sticky element stays: it is part of the page flow.
 */
export function getReadable(): ActRead {
  const body = document.body
  if (body === null) return buildRead('readable', [])
  const root = largestMain() ?? body
  const skip = (element: Element, style: CSSStyleDeclaration) =>
    SKIPPED_LANDMARKS.has(getAriaRole(element) ?? '') || element.getAttribute('aria-modal') === 'true' || style.position === 'fixed'
  return buildRead('readable', withLines(root, skip))
}

// The text of a field is its value, so a field never gets its name from its own text.
function isField(element: Element): boolean {
  return element.matches(FIELDS) || (element instanceof HTMLElement && element.isContentEditable)
}

function elementLine(element: Element, registry: RefRegistry): string {
  const role = getAriaRole(element) ?? 'generic'
  const label = normalizeWhiteSpace(getElementAccessibleNameText(element, false))
  const name = cutUnits(label !== '' || isField(element) ? label : visibleText(element), LABEL_UNITS)
  const ref = registry.refFor(element)
  return ref === undefined ? `${role} "${name}"` : `${role} "${name}" ref=${ref}`
}

/**
 * `find_elements`: one line per visible match, `<role> "<name>" ref=<n>`. A listed element gets its ref here (lazy
 * refs, spec 5.1). When the document has used every number, the line has no ref.
 */
export function findElements(selector: string, match: string | undefined, limit: number | undefined, registry: RefRegistry): ActRead | undefined {
  const found = matchingElements(selector, match)
  if (found === undefined) return undefined
  const listed = found.filter(isElementVisible).slice(0, limit ?? DEFAULT_ELEMENTS)
  return buildRead('elements', listed.map((element) => elementLine(element, registry)))
}

/** `get_page_info`: exactly five lines. The URL has no query and no fragment, as the `[page]` line. */
export function getPageInfo(): ActRead {
  const scroller = document.scrollingElement ?? document.documentElement
  const viewport = readViewport()
  const pageWidth = Math.max(scroller.scrollWidth, viewport.width)
  const pageHeight = Math.max(scroller.scrollHeight, viewport.height)
  const full = [
    `url=${location.origin}${location.pathname}`,
    `title=${document.title}`,
    `viewport=${viewport.width}x${viewport.height}`,
    `page=${pageWidth}x${pageHeight}`,
    `scroll=${Math.round(window.scrollX)},${Math.round(window.scrollY)}`,
  ].map((line) => sanitizePageText(normalizeWhiteSpace(line).toWellFormed()))
  // A long URL or title is cut, not split, so the read keeps its five lines. The ellipsis is not page text.
  const lines = full.map((line) => cutUnits(line, READ_LINE_UNITS))
  const truncated = full.reduce((sum, line, index) => sum + (line === lines[index] ? 0 : line.length - ((lines[index]?.length ?? 1) - 1)), 0)
  return { kind: 'page_info', lines, truncated }
}

const WORD = /[\p{L}\p{N}]+/gu
const MIN_WORD_UNITS = 3
const STOP_WORDS: ReadonlySet<string> = new Set(['the', 'and', 'for', 'with', 'what', 'which', 'from', 'this', 'that', 'are', 'was', 'has', 'have', 'its', 'how', 'show', 'find', 'get', 'all', 'any', 'page'])

/** The search words of a query: words of 3 or more units, or with a digit, without the common English words. */
function queryWords(phrase: string): string[] {
  const words = (phrase.match(WORD) ?? []).filter((word) => (word.length >= MIN_WORD_UNITS || /\p{N}/u.test(word)) && !STOP_WORDS.has(word))
  return [...new Set(words)]
}

/**
 * `extract`: a text search of the visible text (browser-use `search_page` as a reference). The lines that hold the
 * whole query; else the lines that hold the most of its words. Each line comes with the line before and after it.
 */
export function extract(query: string): ActRead {
  const body = document.body
  const lines = body === null ? [] : withLines(body)
  const lower = lines.map((line) => line.toLowerCase())
  const phrase = normalizeWhiteSpace(query).toLowerCase()
  let hits = lower.flatMap((line, index) => (line.includes(phrase) ? [index] : []))
  if (hits.length === 0) {
    const words = queryWords(phrase)
    const scores = lower.map((line) => words.filter((word) => line.includes(word)).length)
    const best = Math.max(0, ...scores)
    hits = best === 0 ? [] : scores.flatMap((score, index) => (score === best ? [index] : []))
  }
  const shown = new Set(hits.flatMap((index) => [index - 1, index, index + 1]).filter((index) => index >= 0 && index < lines.length))
  return buildRead('extract', [...shown].sort((a, b) => a - b).map((index) => lines[index] ?? ''))
}

function inView(line: TextLine): boolean {
  const box = textsBox(line.nodes)
  return box !== undefined && visiblePart(box, readViewport()) !== undefined
}

/**
 * `scroll_and_collect`: the visible text of each screen, each line once, while the page scrolls one screen at a time.
 * It stops at the end of the page, after `max_scrolls` scrolls, or when the read is full.
 */
export async function scrollAndCollect(direction: Direction, maxScrolls: number | undefined): Promise<ActRead> {
  const body = document.body
  if (body === null) return buildRead('collect', [])
  const seen = new WeakSet<Text>()
  const collected: string[] = []
  let units = 0
  const collect = () => {
    for (const line of textLines(body)) {
      const first = line.nodes[0]
      if (first === undefined || seen.has(first) || !inView(line)) continue
      seen.add(first)
      collected.push(line.text)
      units += line.text.length
    }
  }
  collect()
  for (let scroll = 0; scroll < (maxScrolls ?? DEFAULT_COLLECT_SCROLLS) && units < READ_BLOCK_UNITS; scroll += 1) {
    if (!scrollPage(direction, 1)) break
    await nextFrame()
    await sleep(COLLECT_PAUSE_MS)
    collect()
  }
  return buildRead('collect', collected)
}
