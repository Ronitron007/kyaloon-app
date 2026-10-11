import type { Signals } from '../../agent-contracts'
import { getElementComputedStyle, isElementVisible } from '../vendor/playwright/injected/domUtils'
import { normalizeWhiteSpace } from '../vendor/playwright/isomorphic/stringUtils'
import { classifyFrame } from './frames'
import { boxOf, layerKind, positionOf } from './layout'
import { EMPTY_CART, MAX_PRODUCT_ADD_CONTROLS, ancestors, phoneLoginForm, pricedAddControls, productHeadings, withScan, type PageScan } from './scan'

const MAX_CART_COUNT = 999
const MAX_PRICE_INR = 1_000_000
const MAX_CART_HITS = 30
const MAX_CONTEXT_UNITS = 100
const CONTEXT_LEVELS = 3
const PRICE_LEVELS = 5
const STRIKE_LEVELS = 4
const MAX_LAYER_TEXT_UNITS = 600
const CLOUDFLARE_TITLE = /^\s*just a moment/i
// "Almost no body text" for a bot-check page. A Cloudflare page has a short sentence, an AWS WAF page has none.
const CLOUDFLARE_TEXT_UNITS = 400
const AWS_WAF_TEXT_UNITS = 100

const AMOUNT = /(?:₹|\brs\.?|\binr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i
const ITEMS_COUNT = /(?<![\d,.])(\d{1,3})\s*(?:items?\b|products?\b|आइटम)/i
const CART_THEN_COUNT = /\b(?:cart|basket)\b[^\d\n₹]{0,3}\(?\s*(\d{1,3})\s*\)?(?![\d,.]|\s*(?:min|mins|₹|%))/i

/**
 * A Cloudflare or AWS WAF bot check. Many normal pages hold a Turnstile widget or an AWS WAF script,
 * so a challenge frame or a script counts only on a page with almost no text.
 */
export function isChallengePage(scan: PageScan): boolean {
  if (CLOUDFLARE_TITLE.test(document.title)) return true
  const text = scan.bodyTextLength()
  if (text < CLOUDFLARE_TEXT_UNITS && scan.frames().some((frame) => classifyFrame(frame.origin, []) === 'challenge')) return true
  return text < AWS_WAF_TEXT_UNITS && document.querySelector('script[src*="awswaf.com"]') !== null
}

function cartContext(scan: PageScan, element: Element): string {
  let context = element
  for (let level = 0; level < CONTEXT_LEVELS; level += 1) {
    const parent = context.parentElement
    if (parent === null || parent === scan.body || (parent.textContent ?? '').length > MAX_CONTEXT_UNITS) break
    context = parent
  }
  return normalizeWhiteSpace(context.textContent ?? '')
}

/** The number of lines in the cart, from the first text that names the cart and sits next to a count. */
function cartCount(scan: PageScan): number | undefined {
  for (const hit of scan.hits('cart').slice(0, MAX_CART_HITS)) {
    if (!isElementVisible(hit.element)) continue
    const context = cartContext(scan, hit.element)
    const digits = (ITEMS_COUNT.exec(context) ?? CART_THEN_COUNT.exec(context))?.[1]
    if (digits !== undefined) {
      const count = Number(digits)
      if (count <= MAX_CART_COUNT) return count
    } else if (EMPTY_CART.test(context)) {
      return 0
    }
  }
  return undefined
}

function isStruck(element: Element, scan: PageScan): boolean {
  let level: Element | null = element
  for (let depth = 0; depth < STRIKE_LEVELS && level !== null && level !== scan.body; depth += 1) {
    if (/^(?:s|del|strike)$/i.test(level.tagName)) return true
    if (getElementComputedStyle(level)?.textDecorationLine.includes('line-through') === true) return true
    level = level.parentElement
  }
  return false
}

function amountOf(text: string): number | undefined {
  const digits = AMOUNT.exec(text)?.[1]
  if (digits === undefined) return undefined
  const amount = Number(digits.replace(/,/g, ''))
  return Number.isFinite(amount) && amount <= MAX_PRICE_INR ? amount : undefined
}

/**
 * The price of the product on a product page: the first price that is not struck through (the MRP) and not in a
 * bar that is pinned to the screen (a cart total), in the nearest block above the title that holds a price.
 */
function productPrice(scan: PageScan): number | undefined {
  const [title, ...others] = productHeadings(scan)
  if (title === undefined || others.length > 0 || pricedAddControls(scan) > MAX_PRODUCT_ADD_CONTROLS) return undefined
  const prices = scan.presentHits('price').filter((hit) => !isStruck(hit.element, scan) && positionOf(hit.element, scan.body, scan.viewport) === undefined)
  const block = ancestors(title.element, PRICE_LEVELS).find((level) => prices.some((hit) => level.contains(hit.element)))
  const first = block === undefined ? undefined : prices.find((hit) => block.contains(hit.element))
  return first === undefined ? undefined : amountOf(first.text)
}

/**
 * Out-of-stock text within one screen of the product title. On a page with no title, any such text on a page with
 * no add control. A sold-out card far from the title does not count.
 */
function outOfStock(scan: PageScan): boolean {
  const hits = scan.presentHits('stock')
  if (hits.length === 0) return false
  const [title] = productHeadings(scan)
  if (title === undefined) return scan.addControls().length === 0
  const top = boxOf(title.element)?.top
  if (top === undefined) return false
  return hits.some((hit) => {
    const box = boxOf(hit.element)
    return box !== undefined && Math.abs(box.top - top) <= scan.viewport.height
  })
}

function layerText(element: Element): string {
  return normalizeWhiteSpace(element.textContent ?? '').slice(0, MAX_LAYER_TEXT_UNITS)
}

function hasAppWall(scan: PageScan): boolean {
  return scan.layers().some((layer) => layerKind(layer, scan.viewport, layerText(layer.element)) === 'app_wall')
}

function locationPrompt(scan: PageScan): boolean {
  const layers = scan.layers()
  return scan.presentHits('location').some((hit) => layers.some((layer) => layer.element.contains(hit.element)))
}

function signalsOf(scan: PageScan): Signals {
  const signals: Signals = {}
  const count = cartCount(scan)
  if (count !== undefined) signals.cart_count = count
  const price = productPrice(scan)
  if (price !== undefined) signals.price_inr = price
  if (outOfStock(scan)) signals.out_of_stock = true
  if (isChallengePage(scan)) signals.challenge = true
  const classes = scan.fields().map((entry) => entry.field)
  if (classes.includes('password') || phoneLoginForm(scan)) signals.login_wall = true
  if (classes.includes('otp')) signals.otp_prompt = true
  if (locationPrompt(scan)) signals.location_prompt = true
  if (hasAppWall(scan)) signals.app_wall = true
  return signals
}

/** The cart count alone, for the state before an action (`act`, `before.cart_count`). */
export function readCartCount(known?: PageScan): number | undefined {
  return withScan(undefined, cartCount, known)
}

/**
 * The phase B signals. A flag is present only when it is true, and absent otherwise. A page with no body gives none.
 * A caller that already holds a scan of this page passes it in.
 */
export function readSignals(known?: PageScan): Signals {
  return withScan({}, signalsOf, known)
}
