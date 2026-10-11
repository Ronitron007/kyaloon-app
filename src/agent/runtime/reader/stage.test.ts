import { describe, expect, it } from 'vitest'
import { Stage } from '../../agent-contracts'
import { classifyStage, type StageFacts } from './stage'
import { stageHint } from './siteHints'

function facts(over: Partial<StageFacts> = {}): StageFacts {
  return {
    url: new URL('https://blinkit.com/'),
    challenge: false,
    paymentHost: false,
    fieldClasses: [],
    orderPlacedText: false,
    phoneLoginForm: false,
    cartHeadingWithLines: false,
    productHeadings: 0,
    pricedAddControls: 0,
    ...over,
  }
}

const at = (path: string) => new URL(`https://blinkit.com${path}`)

const CASES: ReadonlyArray<readonly [string, Partial<StageFacts>, Stage]> = [
  ['a challenge before a card field', { challenge: true, fieldClasses: ['card'] }, 'challenge'],
  ['a CVV field', { fieldClasses: ['cvv'] }, 'payment'],
  ['a card field', { fieldClasses: ['card'] }, 'payment'],
  ['a UPI PIN field', { fieldClasses: ['upi_pin'] }, 'payment'],
  ['a payment host', { paymentHost: true }, 'payment'],
  ['order-placed text on a success URL', { orderPlacedText: true, url: at('/order/1/success') }, 'confirmation'],
  ['order-placed text on another URL', { orderPlacedText: true, url: at('/') }, 'unknown'],
  ['an OTP field', { fieldClasses: ['otp'] }, 'login'],
  ['a password field', { fieldClasses: ['password'] }, 'login'],
  ['a phone login form', { phoneLoginForm: true }, 'login'],
  ['a payment host before a login form', { paymentHost: true, phoneLoginForm: true }, 'payment'],
  ['an address line and a pincode', { fieldClasses: ['address_line1', 'pincode'] }, 'address'],
  ['an address line alone', { fieldClasses: ['address_line1'] }, 'address'],
  ['a city and a state', { fieldClasses: ['city', 'state'] }, 'address'],
  ['a pincode alone', { fieldClasses: ['pincode'] }, 'unknown'],
  ['a slot hint', { hint: 'slot' }, 'slot'],
  ['a cart URL', { url: at('/cart') }, 'cart'],
  ['an open cart in the query', { url: at('/?cart=open') }, 'cart'],
  ['a cart heading with lines', { cartHeadingWithLines: true }, 'cart'],
  ['a cart heading before a product', { cartHeadingWithLines: true, productHeadings: 1, pricedAddControls: 1 }, 'cart'],
  ['one product heading and one priced add control', { productHeadings: 1, pricedAddControls: 1 }, 'product'],
  ['one product heading and a sticky copy of the add control', { productHeadings: 1, pricedAddControls: 2 }, 'product'],
  ['a product hint', { hint: 'product' }, 'product'],
  ['three priced add controls', { pricedAddControls: 3 }, 'listing'],
  ['one heading over many add controls', { productHeadings: 1, pricedAddControls: 8 }, 'listing'],
  ['a listing hint over one heading and one add control', { hint: 'listing', productHeadings: 1, pricedAddControls: 1 }, 'listing'],
  ['a search hint over many add controls', { hint: 'search', pricedAddControls: 9 }, 'search'],
  ['a search hint', { hint: 'search' }, 'search'],
  ['an account hint', { hint: 'account' }, 'account'],
  ['nothing', {}, 'unknown'],
]

describe('classifyStage', () => {
  it.each(CASES)('%s', (_label, over, expected) => {
    expect(classifyStage(facts(over))).toBe(expected)
  })

  it('returns only contract stages', () => {
    for (const [, over] of CASES) expect(Stage.options).toContain(classifyStage(facts(over)))
  })
})

describe('stageHint', () => {
  it.each([
    ['https://blinkit.com/prn/tata-sampann-toor-dal/prid/7', 'product'],
    ['https://blinkit.com/cn/dals-pulses/cid/15/10', 'listing'],
    ['https://blinkit.com/s/?q=milk', 'search'],
    ['https://blinkit.com/account', 'account'],
    ['https://blinkit.com/', undefined],
    ['https://www.zeptonow.com/pn/toor-dal/pvid/0f1e2d3c', 'product'],
    ['https://www.zeptonow.com/cn/dals/dals/cid/aaa/scid/bbb', 'listing'],
    ['https://www.zeptonow.com/search?query=milk', 'search'],
    ['https://www.zepto.com/pn/toor-dal/pvid/0f1e2d3c', 'product'],
    ['https://shop.example.com/prn/x/prid/1', undefined],
  ])('%s', (url, expected) => {
    expect(stageHint(new URL(url))).toBe(expected)
  })
})
