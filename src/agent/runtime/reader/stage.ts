import type { FieldClass, Stage } from '../../agent-contracts'
import { classifyFrame } from './frames'
import { MAX_PRODUCT_ADD_CONTROLS, cartHeadingWithLines, fieldClasses, phoneLoginForm, pricedAddControls, productHeadings, withScan, type PageScan } from './scan'
import { isChallengePage } from './signals'
import { stageHint } from './siteHints'

export interface StageFacts {
  url: URL
  challenge: boolean
  paymentHost: boolean
  fieldClasses: FieldClass[]
  orderPlacedText: boolean
  phoneLoginForm: boolean
  cartHeadingWithLines: boolean
  productHeadings: number
  pricedAddControls: number
  /** The stage that the URL names on a known site (siteHints.ts). */
  hint?: Stage
}

const MIN_LISTING_ADD_CONTROLS = 3
const ORDER_PATH = /(?:^|[/_-])(?:orders?|success|thank-?you|confirm(?:ation|ed)?|placed)(?:$|[/_.-])/i
const CART_PATH = /(?:^|\/)cart(?:\/|$)/i
const PAYMENT_FIELDS: readonly FieldClass[] = ['card', 'cvv', 'upi_pin']
const LOGIN_FIELDS: readonly FieldClass[] = ['password', 'otp']
const ADDRESS_PARTS: readonly FieldClass[] = ['pincode', 'city', 'state', 'address_line2']
const PAGE_HINTS: readonly Stage[] = ['product', 'listing', 'search']

function isAddressForm(classes: readonly FieldClass[]): boolean {
  return classes.includes('address_line1') || ADDRESS_PARTS.filter((part) => classes.includes(part)).length >= 2
}

function isCart(facts: StageFacts): boolean {
  return CART_PATH.test(facts.url.pathname) || facts.url.searchParams.get('cart') === 'open' || facts.cartHeadingWithLines || facts.hint === 'cart'
}

/**
 * The stage of the page. The first rule that matches wins (spec 5.3). A URL pattern of a known site
 * (`hint`) outranks the control counts for a product, a listing or a search page.
 */
export function classifyStage(facts: StageFacts): Stage {
  const classes = facts.fieldClasses
  if (facts.challenge) return 'challenge'
  if (facts.paymentHost || PAYMENT_FIELDS.some((field) => classes.includes(field))) return 'payment'
  if (facts.orderPlacedText && ORDER_PATH.test(facts.url.pathname)) return 'confirmation'
  if (LOGIN_FIELDS.some((field) => classes.includes(field)) || facts.phoneLoginForm) return 'login'
  if (isAddressForm(classes)) return 'address'
  if (facts.hint === 'slot') return 'slot'
  if (isCart(facts)) return 'cart'
  const named = PAGE_HINTS.find((stage) => stage === facts.hint)
  if (named !== undefined) return named
  if (facts.productHeadings === 1 && facts.pricedAddControls >= 1 && facts.pricedAddControls <= MAX_PRODUCT_ADD_CONTROLS) return 'product'
  if (facts.pricedAddControls >= MIN_LISTING_ADD_CONTROLS) return 'listing'
  if (facts.hint === 'account') return 'account'
  return 'unknown'
}

/** The facts that the stage rules need, read from the page. `paymentHosts` come from Swift (`SitePolicy`). */
export function readStageFacts(paymentHosts: readonly string[], known?: PageScan): StageFacts {
  const url = new URL(location.href)
  const hint = stageHint(url)
  const none: StageFacts = {
    url,
    challenge: false,
    paymentHost: classifyFrame(location.origin, paymentHosts) === 'payment',
    fieldClasses: [],
    orderPlacedText: false,
    phoneLoginForm: false,
    cartHeadingWithLines: false,
    productHeadings: 0,
    pricedAddControls: 0,
    hint,
  }
  return withScan(
    none,
    (scan) => ({
      ...none,
      challenge: isChallengePage(scan),
      paymentHost: none.paymentHost || scan.frames().some((frame) => classifyFrame(frame.origin, paymentHosts) === 'payment'),
      fieldClasses: fieldClasses(scan),
      orderPlacedText: scan.presentHits('order').length > 0,
      phoneLoginForm: phoneLoginForm(scan),
      cartHeadingWithLines: cartHeadingWithLines(scan),
      productHeadings: productHeadings(scan).length,
      pricedAddControls: pricedAddControls(scan),
    }),
    known,
  )
}

export function readStage(paymentHosts: readonly string[], known?: PageScan): Stage {
  return classifyStage(readStageFacts(paymentHosts, known))
}
