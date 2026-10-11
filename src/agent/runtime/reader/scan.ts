import type { FieldClass } from '../../agent-contracts'
import { getElementComputedStyle } from '../vendor/playwright/injected/domUtils'
import { beginAriaCaches, endAriaCaches } from '../vendor/playwright/injected/roleUtils'
import { normalizeWhiteSpace } from '../vendor/playwright/isomorphic/stringUtils'
import { readPageFields, type PageField } from './fields'
import { readPageFrames, type PageFrame } from './frames'
import { findLayers, isPresent, readViewport, type Layer, type Viewport } from './layout'

export type HitKind = 'add' | 'price' | 'cart' | 'order' | 'stock' | 'location' | 'login'

export interface TextHit {
  text: string
  element: Element
}

export interface Heading {
  element: Element
  text: string
  level: number
}

/** One read of the page for the stage and the signals. Each part is read at most once, and only when it is asked for. */
export interface PageScan {
  readonly body: HTMLElement
  readonly viewport: Viewport
  /** Text that matches a kind, wherever it is in the page. */
  hits(kind: HitKind): readonly TextHit[]
  /** Text that matches a kind, in an element that is present (layout.ts, `isPresent`). */
  presentHits(kind: HitKind): readonly TextHit[]
  layers(): readonly Layer[]
  fields(): readonly PageField[]
  frames(): readonly PageFrame[]
  headings(): readonly Heading[]
  addControls(): readonly Element[]
  bodyTextLength(): number
}

/** A product page has one add control, and may have a second one in a bar that keeps it in view. */
export const MAX_PRODUCT_ADD_CONTROLS = 2
const MAX_RAW_UNITS = 600
const MAX_HITS = 200
const MAX_ADD_CONTROLS = 50
const CLIMB = 6
const SKIPPED_PARENTS: ReadonlySet<string> = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'OPTION'])
const CURRENCY_SIGN = /^(?:₹|rs\.?|inr)$/i

const MATCHERS: ReadonlyArray<readonly [HitKind, RegExp]> = [
  ['add', /^(?:\+\s*)?(?:add(?: item)?(?: to (?:cart|bag|basket))?|buy now|जोड़ें)$/i],
  ['price', /(?:₹|\brs\.?|\binr)\s*\d/i],
  ['cart', /\b(?:cart|basket)\b|कार्ट|टोकरी/i],
  [
    'order',
    /\border\s+(?:has\s+been\s+)?(?:placed|confirmed|successful(?:ly)?|received)\b|\bthank\s?you\s+for\s+(?:your\s+)?(?:order|purchase|shopping)\b|\bplaced\s+(?:your\s+)?order\b|ऑर्डर\s*(?:सफल|प्लेस|हो\s?गया)/i,
  ],
  [
    'stock',
    /\bout\s+of\s+stock\b|\bsold\s+out\b|\bcurrently\s+unavailable\b|\bnot\s+available\b|\bunavailable\b|\bnotify\s+me\s+(?:when|once|if)\b|^notify\s+me$|स्टॉक\s*(?:में\s*)?(?:नहीं|खत्म)|उपलब्ध\s*नहीं/i,
  ],
  [
    'location',
    /\b(?:detect|use|allow|enable|share)\s+(?:my\s+|your\s+|the\s+)?(?:current\s+)?location\b|\b(?:select|choose|set|enter|confirm|change|add)\s+(?:your\s+|a\s+|the\s+)?(?:delivery\s+)?(?:location|address|pin\s?code|area)\b|\bwhere\s+should\s+we\s+deliver\b|\bdelivery\s+location\b|\blocation\s+(?:permission|access)\b|लोकेशन\s*(?:चुनें|दर्ज)|अपना\s*(?:स्थान|लोकेशन)/i,
  ],
  ['login', /\blog\s?in\b|\bsign\s?in\b|\bsign\s?up\b|\bsend\s+(?:otp|code)\b|\bget\s+otp\b|\bcontinue\s+with\s+(?:phone|mobile)\b|लॉग\s?इन|साइन\s?इन/i],
]

function once<T>(compute: () => T): () => T {
  let box: { value: T } | undefined
  return () => {
    box ??= { value: compute() }
    return box.value
  }
}

function scanText(body: Element): ReadonlyMap<HitKind, TextHit[]> {
  const hits = new Map<HitKind, TextHit[]>()
  const walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const element = node.parentElement
    if (!(node instanceof Text) || element === null || SKIPPED_PARENTS.has(element.tagName)) continue
    if (node.data.length > MAX_RAW_UNITS || !/\S/.test(node.data)) continue
    const own = normalizeWhiteSpace(node.data)
    // A price can sit in two nodes: the sign in one and the digits in the next.
    const whole = CURRENCY_SIGN.test(own) ? normalizeWhiteSpace(element.textContent ?? '') : own
    for (const [kind, pattern] of MATCHERS) {
      if (!pattern.test(kind === 'price' ? whole : own)) continue
      const list = hits.get(kind) ?? []
      if (list.length < MAX_HITS) list.push({ text: kind === 'price' ? whole : own, element })
      hits.set(kind, list)
    }
  }
  return hits
}

function headingLevel(element: Element): number {
  const tag = /^h([1-6])$/i.exec(element.tagName)
  if (tag?.[1] !== undefined) return Number(tag[1])
  const level = Number.parseInt(element.getAttribute('aria-level') ?? '', 10)
  return level >= 1 && level <= 6 ? level : 2
}

function controlOf(element: Element): Element | undefined {
  const control = element.closest('button, a, [role="button"], [role="link"]')
  if (control !== null) return control
  return getElementComputedStyle(element)?.cursor === 'pointer' ? element : undefined
}

export function scanPage(body: HTMLElement, layers?: readonly Layer[]): PageScan {
  const viewport = readViewport()
  const text = once(() => scanText(body))
  const present = (element: Element) => isPresent(element, body, viewport)
  const presentByKind = new Map<HitKind, readonly TextHit[]>()
  const headings = once((): Heading[] =>
    Array.from(body.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]'))
      .filter(present)
      .map((element) => ({ element, text: normalizeWhiteSpace(element.textContent ?? ''), level: headingLevel(element) }))
      .filter((heading) => heading.text !== ''),
  )
  const addControls = once(() => {
    const controls = new Set<Element>()
    for (const hit of text().get('add') ?? []) {
      const control = controlOf(hit.element)
      if (control !== undefined && controls.size < MAX_ADD_CONTROLS && present(control)) controls.add(control)
    }
    return [...controls]
  })
  return {
    body,
    viewport,
    hits: (kind) => text().get(kind) ?? [],
    presentHits: (kind) => {
      const known = presentByKind.get(kind)
      if (known !== undefined) return known
      const shown = (text().get(kind) ?? []).filter((hit) => present(hit.element))
      presentByKind.set(kind, shown)
      return shown
    },
    layers: once(() => layers ?? findLayers(body, viewport)),
    fields: once(() => readPageFields(body, viewport)),
    frames: once(() => readPageFrames(body, viewport)),
    headings,
    addControls,
    bodyTextLength: once(() => normalizeWhiteSpace(body.innerText).length),
  }
}

/**
 * Runs `use` over a scan with the aria and style caches on. A scan that the caller passes in already has them.
 * A document without a body gives `empty`.
 */
export function withScan<T>(empty: T, use: (scan: PageScan) => T, known?: PageScan): T {
  if (known !== undefined) return use(known)
  const body = document.body
  if (body === null) return empty
  beginAriaCaches()
  try {
    return use(scanPage(body))
  } finally {
    endAriaCaches()
  }
}

export function ancestors(element: Element, levels: number = CLIMB): Element[] {
  const found: Element[] = []
  for (let level = element.parentElement; level !== null && level !== element.ownerDocument.body && found.length < levels; level = level.parentElement) {
    found.push(level)
  }
  return found
}

const CART_HEADING = /^(?:my\s+|your\s+|shopping\s+)?(?:cart|basket)\b/i
/** Text that says the cart is empty, with a zero count. */
export const EMPTY_CART = /\bcart\s+(?:is\s+)?empty\b|\bempty\s+cart\b|कार्ट\s*खाली|(?<![\d,.])0\s+items?\b/i

function isCartHeading(heading: Heading): boolean {
  return CART_HEADING.test(heading.text)
}

/** The visible h1 headings of the page that are not a cart title. */
export function productHeadings(scan: PageScan): readonly Heading[] {
  return scan.headings().filter((heading) => heading.level === 1 && !isCartHeading(heading))
}

/** The add controls that sit in a block with a price and with no other add control. */
export function pricedAddControls(scan: PageScan): number {
  const controls = scan.addControls()
  if (controls.length === 0) return 0
  const prices = scan.presentHits('price').map((hit) => hit.element)
  const addsIn = new Map<Element, number>()
  for (const control of controls) for (const level of ancestors(control)) addsIn.set(level, (addsIn.get(level) ?? 0) + 1)
  let count = 0
  for (const control of controls) {
    for (const level of ancestors(control)) {
      if ((addsIn.get(level) ?? 0) > 1) break
      if (prices.some((price) => level.contains(price))) {
        count += 1
        break
      }
    }
  }
  return count
}

/** A cart title with at least two prices in its block, and a block that does not say that the cart is empty. */
export function cartHeadingWithLines(scan: PageScan): boolean {
  const prices = scan.presentHits('price').map((hit) => hit.element)
  return scan.headings().some((heading) => {
    if (!isCartHeading(heading)) return false
    const block = ancestors(heading.element).find((level) => prices.filter((price) => level.contains(price)).length >= 2)
    return block !== undefined && !EMPTY_CART.test(block.textContent ?? '')
  })
}

export function fieldClasses(scan: PageScan): FieldClass[] {
  return [...new Set(scan.fields().map((entry) => entry.field))]
}

const ADDRESS_CLASSES: readonly FieldClass[] = ['address_line1', 'address_line2', 'pincode', 'city', 'state']

/** A phone field with a log in or sign in word in its block, on a page with no address field. */
export function phoneLoginForm(scan: PageScan): boolean {
  const fields = scan.fields()
  if (fields.some((entry) => ADDRESS_CLASSES.includes(entry.field))) return false
  const words = scan.presentHits('login').map((hit) => hit.element)
  return fields
    .filter((entry) => entry.field === 'phone')
    .some((entry) => ancestors(entry.element, 5).some((level) => words.some((word) => level.contains(word))))
}
