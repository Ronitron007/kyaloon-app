import type { NativeAction, ReadKind } from '../../agent-contracts'
import type { ActRead } from '../bridge'
import { controlValue, fieldClassOf, maskValue } from '../reader/fields'
import { identityOf } from '../reader/items'
import { scroller } from '../reader/layout'
import { refs } from '../refs'
import { cutUnits, isIconGlyph, LABEL_UNITS, normalizeWhiteSpace, pageString, sanitizePageText, wrapUnits } from '../text'
import { elementSafeTagName, isElementVisible } from '../vendor/playwright/injected/domUtils'
import { getAriaChecked, getAriaDisabled, getAriaRole, getElementAccessibleNameText } from '../vendor/playwright/injected/roleUtils'
import { hasText, queryAll, resolveTarget, targetOf, TEXT_INPUT_TYPES, visibleText, type Done, type Prepared } from './targets'

type GetTextAction = Extract<NativeAction, { type: 'get_text' }>
type FindAction = Extract<NativeAction, { type: 'find_elements' }>

export type Block = { element: Element; text: string; heading: boolean; nodes: Text[] }

const LINE_UNITS = 300
export const READ_UNITS = 6000
export const READ_KINDS = {
  get_text: 'text',
  get_readable: 'readable',
  find_elements: 'elements',
  get_page_info: 'page_info',
  extract: 'extract',
  scroll_and_collect: 'collect',
} as const satisfies Record<string, ReadKind>

const FIND_LIMIT = 20
const FIND_COUNTED = 200
const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'IFRAME', 'FRAME', 'OBJECT', 'EMBED', 'CANVAS', 'SVG', 'VIDEO', 'AUDIO', 'SELECT', 'TEXTAREA', 'INPUT'])
const READABLE_ROOTS = 'main, [role="main"], article'
const READABLE_SKIP = 'nav, aside, footer, button, body > header, [role="navigation"], [role="banner"], [role="contentinfo"], [role="complementary"], [role="search"], [role="dialog"], [role="alertdialog"], [aria-modal="true"], [role="button"]'
const STOP_WORDS = new Set(['an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'how', 'in', 'is', 'it', 'of', 'on', 'or', 'the', 'to', 'what', 'when', 'where', 'which', 'with'])

export class ReadLines {
  private readonly lines: string[] = []
  private units = 0
  private cut = 0
  private readonly cap: number

  constructor(cap: number) {
    this.cap = cap
  }

  get full(): boolean {
    return this.units >= this.cap
  }

  text(raw: string): void {
    if (isIconGlyph(raw)) return
    for (const piece of wrapUnits(clean(raw), LINE_UNITS)) this.line(piece)
  }

  line(line: string): boolean {
    const room = Math.min(LINE_UNITS, this.cap - this.units)
    if (room <= 1) {
      this.cut += line.length
      return false
    }
    const kept = cutUnits(line, room)
    this.lines.push(kept)
    this.units += kept.length
    if (kept !== line) this.cut += line.length - (kept.length - 1)
    return true
  }

  skip(units: number): void {
    this.cut += units
  }

  read(kind: ReadKind): ActRead {
    return { kind, lines: this.lines, truncated: this.cut }
  }
}

export function textBlocks(root: Element, skip: (element: Element) => boolean = () => false): Block[] {
  const blocks: Block[] = []
  let owner = root
  let parts: string[] = []
  let nodes: Text[] = []
  const flush = (): void => {
    const text = normalizeWhiteSpace(parts.join(''))
    if (text) blocks.push({ element: owner, text, heading: isHeading(owner), nodes })
    parts = []
    nodes = []
  }
  const visit = (node: Node, visible: boolean): void => {
    if (node instanceof Text) {
      if (visible && node.data) {
        parts.push(node.data)
        nodes.push(node)
      }
      return
    }
    if (!(node instanceof Element)) return
    const tag = elementSafeTagName(node)
    if (SKIPPED_TAGS.has(tag) || skip(node)) return
    if (tag === 'BR') {
      flush()
      return
    }
    const style = getComputedStyle(node)
    if (style.display === 'none') return
    const block = !style.display.startsWith('inline') && style.display !== 'contents'
    const outer = owner
    if (block) {
      flush()
      owner = node
    }
    for (const child of childrenOf(node)) visit(child, style.visibility === 'visible')
    if (block) {
      flush()
      owner = outer
    }
  }
  visit(root, true)
  flush()
  return blocks
}

export function prepareGetText(action: GetTextAction): Prepared {
  const cap = action.max_chars ?? READ_UNITS
  if (targetOf(action) === undefined) return { run: async () => readOk(textRead(pageRoot(), cap, READ_KINDS.get_text)) }
  const resolved = resolveTarget(action)
  if ('status' in resolved) return resolved
  const { element } = resolved
  if (!isElementVisible(element)) return { status: 'not_run', reason: 'hidden' }
  return { run: async () => readOk(textRead(element, cap, READ_KINDS.get_text)) }
}

export function prepareFind(action: FindAction): Prepared {
  const found = queryAll(action.selector)
  if (found === undefined) return { status: 'not_run', reason: 'selector_none' }
  return { run: async () => readOk(findElements(found, action.match, action.limit ?? FIND_LIMIT)) }
}

export function readable(): ActRead {
  const root = Array.from(document.querySelectorAll(READABLE_ROOTS)).find(isElementVisible) ?? pageRoot()
  return textRead(root, READ_UNITS, READ_KINDS.get_readable, (element) => element.matches(READABLE_SKIP))
}

export function pageInfo(): ActRead {
  const page = scroller()
  const out = new ReadLines(READ_UNITS)
  for (const line of [
    `url=${location.protocol}//${location.host}${location.pathname}`,
    `title=${document.title}`,
    `viewport=${window.innerWidth}x${window.innerHeight}`,
    `page=${page.scrollWidth}x${page.scrollHeight}`,
    `scroll=${Math.round(window.scrollX)},${Math.round(window.scrollY)}`,
  ])
    out.line(clean(line))
  return out.read(READ_KINDS.get_page_info)
}

export function extract(query: string): ActRead {
  const blocks = textBlocks(pageRoot())
  const phrase = normalizeWhiteSpace(query).toLowerCase()
  const terms = phrase.split(/[^\p{L}\p{N}]+/u).filter((term) => term.length > 1 && !STOP_WORDS.has(term))
  const lower = (block: Block): string => block.text.toLowerCase()
  const every = blocks.filter((block) => lower(block).includes(phrase) || (terms.length > 0 && terms.every((term) => lower(block).includes(term))))
  const hits = new Set(every.length > 0 ? every : blocks.filter((block) => terms.some((term) => lower(block).includes(term))))
  const out = new ReadLines(READ_UNITS)
  let heading: Block | undefined
  let shown: Block | undefined
  for (const block of blocks) {
    if (block.heading) heading = block
    if (!hits.has(block)) continue
    if (heading !== undefined && heading !== block && heading !== shown) out.text(heading.text)
    shown = heading
    out.text(block.text)
  }
  return out.read(READ_KINDS.extract)
}

export function pageRoot(): Element {
  return document.body ?? document.documentElement
}

function textRead(root: Element, cap: number, kind: ReadKind, skip?: (element: Element) => boolean): ActRead {
  const out = new ReadLines(cap)
  for (const block of textBlocks(root, skip)) out.text(block.text)
  return out.read(kind)
}

function findElements(found: Element[], match: string | undefined, limit: number): ActRead {
  const listed = found.filter((element) => isElementVisible(element) && (match === undefined || hasText(element, match)))
  const out = new ReadLines(READ_UNITS)
  for (const element of listed.slice(0, limit)) {
    if (!out.line(elementLine(element, refs.knownRef(element) ?? refs.nextRef()))) continue
    const ref = refs.refFor(element)
    if (ref !== undefined) refs.see(ref, identityOf(element))
  }
  for (const element of listed.slice(limit, limit + FIND_COUNTED)) out.skip(elementLine(element, refs.knownRef(element) ?? refs.nextRef()).length)
  return out.read(READ_KINDS.find_elements)
}

function elementLine(element: Element, ref: number | undefined): string {
  const name = pageString(getElementAccessibleNameText(element, false) || visibleText(element), LABEL_UNITS)
  const head = `${getAriaRole(element) ?? 'generic'} ${JSON.stringify(name)}`
  const parts = [ref === undefined ? head : `${ref} ${head}`]
  const value = shownValue(element)
  if (value !== undefined) parts.push(`value=${JSON.stringify(value)}`)
  if (getAriaChecked(element) === true) parts.push('checked')
  if (getAriaDisabled(element)) parts.push('disabled')
  return parts.join(' ')
}

function shownValue(element: Element): string | undefined {
  const raw = rawValue(element)
  return raw === undefined ? undefined : maskValue(element, fieldClassOf(element), raw)
}

function rawValue(element: Element): string | undefined {
  if (element instanceof HTMLInputElement && !TEXT_INPUT_TYPES.has(element.type)) return undefined
  return controlValue(element)
}

function readOk(read: ActRead): Done {
  return { status: 'ok', read }
}

function clean(raw: string): string {
  return sanitizePageText(normalizeWhiteSpace(raw).toWellFormed())
}

function isHeading(element: Element): boolean {
  return /^H[1-6]$/.test(elementSafeTagName(element)) || element.getAttribute('role') === 'heading'
}

function childrenOf(element: Element): Iterable<Node> {
  if (element.shadowRoot) return element.shadowRoot.childNodes
  if (element instanceof HTMLSlotElement) {
    const assigned = element.assignedNodes({ flatten: true })
    return assigned.length > 0 ? assigned : element.childNodes
  }
  return element.childNodes
}
