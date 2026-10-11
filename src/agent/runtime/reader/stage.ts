import type { FieldClass, Stage } from '../../agent-contracts'
import { normalizeWhiteSpace } from '../text'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'
import { ADDRESS_LINE_CLASSES, pageFields } from './fields'
import { matchesHost, readFrames } from './frames'
import { addControls, HAS_PRICE, isChallengePage, isPhoneLoginForm, productHeadings } from './signals'
import { siteHint } from './siteHints'

export type StageFacts = {
  url: URL
  challenge: boolean
  paymentHost: boolean
  fieldClasses: FieldClass[]
  orderPlacedText: boolean
  phoneLoginForm: boolean
  cartHeadingWithLines: boolean
  productHeadings: number
  pricedAddControls: number
  hint?: Stage
}

type Rule = readonly [Stage, (facts: StageFacts) => boolean]

const PAYMENT_FIELDS = new Set<FieldClass>(['card', 'cvv', 'upi_pin'])
const LOGIN_FIELDS = new Set<FieldClass>(['password', 'otp'])
const CART_PATH = /(?:^|\/)cart(?:\/|$)/i
const ORDER_PATH = /order|success|thank|confirm/i
const ORDER_PLACED = /order (?:has been |was |is )?(?:placed|confirmed|successful)|thank you for (?:your )?(?:order|shopping)|ऑर्डर (?:दिया गया|हो गया|सफल|कन्फर्म)/i
const CART_HEADING = /^(?:my |your |shopping )?(?:cart|bag|basket)\b|^(?:मेरा |मेरी )?(?:कार्ट|टोकरी)/i
const STEPPER = /^(?:[+−–-]|remove|delete|increase|decrease|add one|remove one)$/i
const ORDER_TEXT = 'h1, h2, h3, [role="heading"], [role="alert"], [role="status"]'
const HEADINGS = 'h1, h2, h3, h4, [role="heading"]'
const CART_CONTAINERS = '[role="dialog"], dialog, aside, section, form, main'
const CARD_LEVELS = 6

const onlyFromHint = (): boolean => false

const RULES: readonly Rule[] = [
  ['challenge', (facts) => facts.challenge],
  ['payment', (facts) => facts.paymentHost || facts.fieldClasses.some((field) => PAYMENT_FIELDS.has(field))],
  ['confirmation', (facts) => facts.orderPlacedText && ORDER_PATH.test(facts.url.pathname)],
  ['login', (facts) => facts.phoneLoginForm || facts.fieldClasses.some((field) => LOGIN_FIELDS.has(field))],
  ['address', (facts) => facts.fieldClasses.some((field) => ADDRESS_LINE_CLASSES.has(field))],
  ['slot', onlyFromHint],
  ['cart', (facts) => CART_PATH.test(facts.url.pathname) || facts.url.searchParams.get('cart') === 'open' || facts.cartHeadingWithLines],
  ['product', (facts) => facts.hint === undefined && facts.productHeadings === 1 && facts.pricedAddControls >= 1],
  ['listing', (facts) => facts.hint === undefined && facts.pricedAddControls >= 3],
  ['search', onlyFromHint],
  ['account', onlyFromHint],
]

let knownPaymentHosts: readonly string[] = []

export function classifyStage(facts: StageFacts): Stage {
  return RULES.find(([stage, matches]) => facts.hint === stage || matches(facts))?.[0] ?? 'unknown'
}

export function rememberPaymentHosts(hosts: readonly string[]): void {
  knownPaymentHosts = hosts
}

export function readStage(): Stage {
  return classifyStage(readStageFacts(knownPaymentHosts))
}

function readStageFacts(paymentHosts: readonly string[]): StageFacts {
  const url = new URL(location.href)
  const fields = pageFields()
  const hint = siteHint(url)
  return {
    url,
    challenge: isChallengePage(),
    paymentHost: matchesHost(url.hostname, paymentHosts) || readFrames(paymentHosts).some((frame) => frame.class === 'payment' && frame.covers > 0),
    fieldClasses: fields.map(({ field }) => field),
    orderPlacedText: hasOrderPlacedText(),
    phoneLoginForm: isPhoneLoginForm(fields),
    cartHeadingWithLines: hasCartHeadingWithLines(),
    productHeadings: productHeadings().length,
    pricedAddControls: countPricedAddControls(),
    ...(hint === undefined ? {} : { hint }),
  }
}

function hasOrderPlacedText(): boolean {
  if (ORDER_PLACED.test(document.title)) return true
  return Array.from(document.querySelectorAll(ORDER_TEXT)).some((element) => ORDER_PLACED.test(normalizeWhiteSpace(element.textContent ?? '')) && isElementVisible(element))
}

function hasCartHeadingWithLines(): boolean {
  return Array.from(document.querySelectorAll(HEADINGS)).some((heading) => {
    if (!CART_HEADING.test(normalizeWhiteSpace(heading.textContent ?? '')) || !inViewport(heading)) return false
    const container = heading.closest(CART_CONTAINERS) ?? heading.parentElement
    return container !== null && HAS_PRICE.test(container.textContent ?? '') && hasQuantityControl(container)
  })
}

function hasQuantityControl(container: Element): boolean {
  if (container.querySelector('input[type="number"]') !== null) return true
  return Array.from(container.querySelectorAll('button, [role="button"]')).some((button) => STEPPER.test(normalizeWhiteSpace(button.getAttribute('aria-label') || button.textContent || '')))
}

function countPricedAddControls(): number {
  const controls = addControls()
  return controls.filter((control) => isPriced(control, controls)).length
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

function inViewport(element: Element): boolean {
  if (!isElementVisible(element)) return false
  const rect = element.getBoundingClientRect()
  return rect.right > 0 && rect.bottom > 0 && rect.left < window.innerWidth && rect.top < window.innerHeight
}
