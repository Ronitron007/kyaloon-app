import type { Signals } from '../../agent-contracts'
import { normalizeWhiteSpace } from '../text'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'
import { getAriaRole } from '../vendor/playwright/injected/roleUtils'
import { ADDRESS_LINE_CLASSES, pageFields, type PageField } from './fields'
import { APP_WALL, elementAt, flatParent, flatText, isLayerCandidate, queryAllDeep, viewport, type Viewport } from './layout'
import { readStage } from './stage'

export const MAX_INR = 1_000_000
export const HAS_PRICE = /₹\s*\d|\b(?:rs\.?|inr)\s*\d/i

const PRICE = /^(?:₹|rs\.?|inr)\s*(\d+(?:,\d+)*(?:\.\d{1,2})?)$/i
const PRICES = /(?:₹|\brs\.?|\binr)\s*[\d,]+(?:\.\d+)?/gi
const ADD_CONTROL = /^\+?\s*(?:add|add to (?:cart|bag|basket)|जोड़ें|कार्ट में (?:जोड़ें|डालें))$/i
const STEPPER_COUNT = /^\d{1,3}$/
const BUTTONS = 'button, [role="button"]'
const OUT_OF_STOCK = /out of stock|sold out|currently unavailable|स्टॉक में नहीं|आउट ऑफ स्टॉक|स्टॉक खत्म/i
const CART_WORD = /\b(?:cart|bag|basket)\b|कार्ट|टोकरी|बैग/i
const CART_ITEMS = /(\d{1,3})\s*(?:items?|आइटम)/i
const EMPTY_CART = /\b(?:cart|bag|basket) is (?:currently )?empty\b|\bno items in (?:your |the )?(?:cart|bag|basket)\b|\bdon['’]?t have any items in (?:your |the )?(?:cart|bag|basket)\b|(?:कार्ट|टोकरी|बैग) खाली है/i
const LOCATION_PROMPT = /delivery location|detect my location|current location|(?:select|enter|choose|set|add|provide|change) (?:your |a )?(?:delivery )?(?:location|address|pincode|pin code)|डिलीवरी (?:लोकेशन|स्थान)|लोकेशन चुनें|स्थान चुनें/i
const LOGIN_WORDS = /log ?in|sign ?in|sign ?up|\botp\b|लॉग ?इन|ओटीपी/i
const CHALLENGE_TITLE = /^\s*just a moment/i
const CHALLENGE_SOURCES = 'script[src*="challenges.cloudflare.com"], iframe[src*="challenges.cloudflare.com"], script[src*="/cdn-cgi/challenge-platform/"], script[src*="awswaf.com"], iframe[src*="awswaf.com"]'
const CART_CONTROLS = 'a, button, [role="button"], [role="link"], [class*="cart" i], [id*="cart" i], [data-testid*="cart" i], [aria-label*="cart" i], [href*="cart" i]'
const LOGIN_SCOPES = 'form, dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]'
const DIALOGS = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]'
const STRUCK_TAGS = new Set(['s', 'del', 'strike'])
const CHROME_ROLES = new Set(['banner', 'navigation'])
const SPARSE_BODY_UNITS = 200
const MAX_CART_LABEL_UNITS = 40
const MAX_REGION_NODES = 300
const PROBES = [1 / 8, 3 / 8, 5 / 8, 7 / 8]
const CARD_LEVELS = 6

type Product = { price?: number; outOfStock?: boolean }

export function readSignals(): Signals {
  const signals: Signals = {}
  const cartCount = readCartCount()
  if (cartCount !== undefined) signals.cart_count = cartCount
  const product = readProduct()
  if (product.price !== undefined) signals.price_inr = product.price
  if (product.outOfStock !== undefined) signals.out_of_stock = product.outOfStock
  if (isChallengePage()) signals.challenge = true
  const fields = pageFields()
  if (fields.some(({ field }) => field === 'password') || isPhoneLoginForm(fields)) signals.login_wall = true
  if (fields.some(({ field }) => field === 'otp')) signals.otp_prompt = true
  const layers = layerTexts()
  if (layers.some((text) => LOCATION_PROMPT.test(text))) signals.location_prompt = true
  if (layers.some((text) => APP_WALL.test(text))) signals.app_wall = true
  return signals
}

export function priceOf(text: string): number | undefined {
  const match = PRICE.exec(normalizeWhiteSpace(text))
  if (match === null) return undefined
  const value = Number(match[1]?.replace(/,/g, ''))
  return value <= MAX_INR ? value : undefined
}

export function isChallengePage(): boolean {
  if (CHALLENGE_TITLE.test(document.title)) return true
  return document.querySelector(CHALLENGE_SOURCES) !== null && (document.body?.innerText ?? '').trim().length < SPARSE_BODY_UNITS
}

export function isPhoneLoginForm(fields: PageField[]): boolean {
  return fields.some(({ element, field }) => {
    const scope = field === 'phone' ? element.closest(LOGIN_SCOPES) : null
    if (scope === null) return false
    if (fields.some((other) => ADDRESS_LINE_CLASSES.has(other.field) && scope.contains(other.element))) return false
    return LOGIN_WORDS.test(scope instanceof HTMLElement ? scope.innerText : (scope.textContent ?? ''))
  })
}

export function productHeadings(): Element[] {
  return Array.from(document.querySelectorAll('h1, [role="heading"][aria-level="1"]')).filter(isElementVisible)
}

export function pricedAddControls(): Element[] {
  const controls = addControls()
  return controls.filter((control) => isPriced(control, controls))
}

function isPriced(control: Element, controls: Element[]): boolean {
  let scope = control.parentElement
  for (let level = 0; scope !== null && level < CARD_LEVELS; level += 1, scope = scope.parentElement) {
    const card = scope
    if (controls.some((other) => other !== control && card.contains(other))) return false
    if (HAS_PRICE.test(card.textContent ?? '')) return true
  }
  return false
}

function addControls(): Element[] {
  const body = document.body
  if (!body) return []
  const controls = new Set<Element>()
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement
    if (parent !== null && ADD_CONTROL.test(normalizeWhiteSpace(node.textContent ?? '')) && isElementVisible(parent)) controls.add(parent.closest('button, [role="button"]') ?? parent)
  }
  return Array.from(controls)
}

function readProduct(): Product {
  const priced = new Set<Node>(pricedAddControls())
  const isOneProduct = (nodes: Array<Element | Text>): boolean => nodes.filter((node) => priced.has(node)).length <= 1 || readStage() === 'product'
  const nodes = screens(1)
  if (!isOneProduct(nodes)) return {}
  let price = firstPrice(nodes)
  if (price === undefined) {
    const next = screens(2)
    if (isOneProduct(next)) price = firstPrice(next)
  }
  let outOfStock = false
  let buyControl = false
  for (const node of nodes) {
    if (node instanceof Element) continue
    const text = normalizeWhiteSpace(node.data)
    if (!OUT_OF_STOCK.test(text) && !ADD_CONTROL.test(text) && !isStepperCount(node, text)) continue
    if (node.parentElement === null || !isElementVisible(node.parentElement)) continue
    if (OUT_OF_STOCK.test(text)) outOfStock = true
    else buyControl = true
  }
  const product: Product = price === undefined ? {} : { price }
  if (outOfStock || buyControl) product.outOfStock = outOfStock
  return product
}

function isStepperCount(node: Text, text: string): boolean {
  if (!STEPPER_COUNT.test(text)) return false
  const count = node.parentElement?.childNodes.length === 1 ? node.parentElement : node
  return count.previousElementSibling?.matches(BUTTONS) === true && count.nextElementSibling?.matches(BUTTONS) === true
}

function firstPrice(nodes: Array<Element | Text>): number | undefined {
  for (const node of nodes) {
    const price = node instanceof Element ? shownPrice(node) : undefined
    if (price !== undefined) return price
  }
  return undefined
}

function screens(count: number): Array<Element | Text> {
  const body = document.body
  if (!body) return []
  const vp = viewport()
  const bottom = count * vp.height
  const pinned: Element[] = []
  const inScreens = (element: Element): boolean => {
    const rect = element.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) return getComputedStyle(element).display === 'contents'
    const inView = rect.top < vp.height && rect.bottom > 0 && rect.left < vp.width && rect.right > 0
    if (pinned.some((root) => root.contains(element))) return inView
    const top = rect.top + window.scrollY
    const left = rect.left + window.scrollX
    if (top < bottom && top + rect.height > 0 && left < vp.width && left + rect.width > 0) return true
    const position = getComputedStyle(element).position
    if (!inView || (position !== 'fixed' && position !== 'sticky')) return false
    pinned.push(element)
    return true
  }
  const accept = (node: Node): number => (node instanceof Element && (node.matches(DIALOGS) || !inScreens(node)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: accept })
  const nodes: Array<Element | Text> = []
  for (let node = walker.nextNode(); node !== null && nodes.length < count * MAX_REGION_NODES; node = walker.nextNode()) {
    if (node instanceof Element || node instanceof Text) nodes.push(node)
  }
  return nodes
}

function shownPrice(element: Element): number | undefined {
  const price = priceOf(element.textContent ?? '')
  if (price === undefined) return undefined
  if (Array.from(element.children).some((child) => priceOf(child.textContent ?? '') !== undefined)) return undefined
  return isElementVisible(element) && !isStruck(element) && !inCartControl(element) && !inSiteChrome(element) ? price : undefined
}

function inSiteChrome(element: Element): boolean {
  for (let node: Element | null = element; node !== null && node !== document.body; node = node.parentElement) {
    if (CHROME_ROLES.has(getAriaRole(node) ?? '')) return true
  }
  return false
}

function inCartControl(element: Element): boolean {
  const control = element.closest(CART_CONTROLS)
  return control !== null && cartLabel(control) !== undefined
}

function isStruck(element: Element): boolean {
  for (let node: Element | null = element; node !== null && node !== document.body; node = node.parentElement) {
    if (STRUCK_TAGS.has(node.localName) || getComputedStyle(node).textDecorationLine.includes('line-through')) return true
  }
  return false
}

function readCartCount(): number | undefined {
  let found = false
  for (const control of Array.from(document.querySelectorAll(CART_CONTROLS))) {
    const label = cartLabel(control)
    if (label === undefined || !isElementVisible(control)) continue
    const count = cartCountIn(label)
    if (count !== undefined) return count
    found = true
  }
  if (!found) return undefined
  return readStage() !== 'cart' || EMPTY_CART.test(normalizeWhiteSpace(document.body?.innerText ?? '')) ? 0 : undefined
}

function cartLabel(control: Element): string | undefined {
  const label = normalizeWhiteSpace(`${control.getAttribute('aria-label') ?? ''} ${control.textContent ?? ''}`)
  if (label.length > MAX_CART_LABEL_UNITS || ADD_CONTROL.test(label)) return undefined
  const attributes = ['class', 'id', 'data-testid', 'href'].map((name) => control.getAttribute(name) ?? '').join(' ')
  return CART_WORD.test(label) || /cart/i.test(attributes) ? label : undefined
}

function cartCountIn(label: string): number | undefined {
  const items = CART_ITEMS.exec(label)
  if (items !== null) return Number(items[1])
  const numbers = label.replace(PRICES, ' ').match(/\b\d{1,3}\b/g)
  return numbers?.length === 1 ? Number(numbers[0]) : undefined
}

export function isModalOpen(): boolean {
  return queryAllDeep(DIALOGS).some(isElementVisible)
}

function layerTexts(): string[] {
  const vp = viewport()
  const layers = new Set(queryAllDeep(DIALOGS).filter(isElementVisible))
  for (const y of PROBES) {
    for (const x of PROBES) {
      const hit = elementAt({ x: x * vp.width, y: y * vp.height })
      const layer = hit === undefined ? undefined : outermostLayer(hit, vp)
      if (layer !== undefined) layers.add(layer)
    }
  }
  return Array.from(layers, flatText)
}

function outermostLayer(element: Element, vp: Viewport): Element | undefined {
  let layer: Element | undefined
  for (let node: Element | undefined = element; node !== undefined && node !== document.body; node = flatParent(node)) {
    if (isLayerCandidate(node.getAttribute('role') ?? '', node, node.getBoundingClientRect(), vp)) layer = node
  }
  return layer
}
