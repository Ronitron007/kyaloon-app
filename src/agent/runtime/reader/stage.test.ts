import { describe, expect, it } from 'vitest'
import type { FrameClass, Stage } from '../../agent-contracts'
import { classifyFrame } from './frames'
import { siteHint } from './siteHints'
import { classifyStage, type StageFacts } from './stage'

const at = (path: string) => new URL(path, 'https://blinkit.com/')
const NO_FACTS: StageFacts = {
  url: at('/'),
  challenge: false,
  paymentHost: false,
  fieldClasses: [],
  orderPlacedText: false,
  phoneLoginForm: false,
  cartHeadingWithLines: false,
  productHeadings: 0,
  pricedAddControls: 0,
}

describe('classifyStage: the first rule that matches wins', () => {
  it.each<[string, Stage, Partial<StageFacts>]>([
    ['a challenge with a card field', 'challenge', { challenge: true, fieldClasses: ['card'] }],
    ['a cvv field', 'payment', { fieldClasses: ['cvv'] }],
    ['a payment host', 'payment', { paymentHost: true }],
    ['order-placed text on /order/1/success', 'confirmation', { orderPlacedText: true, url: at('/order/1/success') }],
    ['an otp field', 'login', { fieldClasses: ['otp'] }],
    ['address_line1 and pincode fields', 'address', { fieldClasses: ['address_line1', 'pincode'] }],
    ['the slot hint', 'slot', { hint: 'slot' }],
    ['the path /cart', 'cart', { url: at('/cart') }],
    ['one product heading and one priced add control', 'product', { productHeadings: 1, pricedAddControls: 1 }],
    ['three priced add controls', 'listing', { pricedAddControls: 3 }],
    ['the search hint', 'search', { hint: 'search' }],
    ['the account hint', 'account', { hint: 'account' }],
    ['no fact', 'unknown', {}],
  ])('%s gives %s', (_name, stage, facts) => {
    expect(classifyStage({ ...NO_FACTS, ...facts })).toBe(stage)
  })

  it.each<[string, Stage, Partial<StageFacts>]>([
    ['order-placed text on a path with no order or success word', 'unknown', { orderPlacedText: true, url: at('/prn/x/prid/1') }],
    ['a phone login form', 'login', { phoneLoginForm: true }],
    ['a pincode field alone, as in a delivery check on a product page', 'product', { fieldClasses: ['pincode'], productHeadings: 1, pricedAddControls: 1 }],
    ['the query cart=open', 'cart', { url: at('/?cart=open') }],
    ['a cart heading with lines over a product page', 'cart', { cartHeadingWithLines: true, productHeadings: 1, pricedAddControls: 4 }],
    ['the product hint with no product heading', 'product', { hint: 'product' }],
    ['the product hint under an otp field', 'login', { hint: 'product', fieldClasses: ['otp'] }],
    ['the listing hint with one product heading and priced add controls', 'listing', { hint: 'listing', productHeadings: 1, pricedAddControls: 6 }],
    ['the search hint with twelve priced add controls', 'search', { hint: 'search', pricedAddControls: 12 }],
  ])('%s gives %s', (_name, stage, facts) => {
    expect(classifyStage({ ...NO_FACTS, ...facts })).toBe(stage)
  })
})

describe('siteHint', () => {
  it.each<[string, Stage | undefined]>([
    ['https://blinkit.com/prn/amul-taaza-toned-fresh-milk/prid/19512', 'product'],
    ['https://blinkit.com/cn/milk/cid/14/922', 'listing'],
    ['https://blinkit.com/s/?q=milk', 'search'],
    ['https://blinkit.com/account/orders', 'account'],
    ['https://blinkit.com/', undefined],
    ['https://www.zeptonow.com/pn/amul-taaza-toned-fresh-milk/pvid/0a1b2c', 'product'],
    ['https://www.zeptonow.com/cn/dairy-bread-eggs/milk/cid/1a/scid/2b', 'listing'],
    ['https://www.zeptonow.com/search?query=milk', 'search'],
    ['https://shop.example/prn/x/prid/1', undefined],
    ['https://notblinkit.com/prn/x/prid/1', undefined],
  ])('%s gives %s', (url, stage) => {
    expect(siteHint(new URL(url))).toBe(stage)
  })
})

describe('classifyFrame', () => {
  it.each<[string, string[], FrameClass]>([
    ['https://api.razorpay.com', ['razorpay.com'], 'payment'],
    ['https://razorpay.com', ['razorpay.com'], 'payment'],
    ['https://notrazorpay.com', ['razorpay.com'], 'other'],
    ['https://api.razorpay.com', [], 'other'],
    ['https://accounts.google.com', [], 'login'],
    ['https://appleid.apple.com', [], 'login'],
    ['https://challenges.cloudflare.com', [], 'challenge'],
    ['https://a1b2c3.ap-south-1.captcha.awswaf.com', [], 'challenge'],
    ['https://td.doubleclick.net', ['razorpay.com'], 'other'],
  ])('%s with the payment hosts %j is %s', (origin, paymentHosts, frameClass) => {
    expect(classifyFrame(origin, paymentHosts)).toBe(frameClass)
  })
})
