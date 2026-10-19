import { describe, expect, it } from 'vitest'
import { productTapOf, quickStoreOf } from './product-tap'

const product = {
  brand: 'Nutrabay',
  product_name: 'Pure Micronised Creatine Monohydrate 100g',
  primary_buy_link: { retailer_key: 'amazon_in', asin: 'B0TEST', price_inr: 299, url: 'https://www.amazon.in/dp/B0TEST?tag=supplemen0934-21' },
}

describe('quickStoreOf', () => {
  it('names Blinkit when the answer ran the Blinkit lookup, and nothing otherwise', () => {
    expect({
      lookup: quickStoreOf([{ name: 'qc_deliverable_products' }]),
      search: quickStoreOf([{ name: 'search_products' }, { name: 'recommend_stack' }]),
      none: quickStoreOf([]),
    }).toEqual({ lookup: 'blinkit', search: null, none: null })
  })
})

describe('productTapOf', () => {
  it('asks the agent to buy the product on Blinkit after a Blinkit lookup, and never opens the Amazon link', () => {
    expect(productTapOf(product, 'blinkit', true)).toEqual({ kind: 'buy', message: 'Buy Nutrabay Pure Micronised Creatine Monohydrate 100g on Blinkit' })
  })

  it('does not repeat the brand when the product name starts with it', () => {
    expect(productTapOf({ ...product, product_name: 'Nutrabay Pure Micronised Creatine' }, 'blinkit', true)).toEqual({ kind: 'buy', message: 'Buy Nutrabay Pure Micronised Creatine on Blinkit' })
  })

  it('does nothing after a Blinkit lookup while the chat cannot take a message, and still never opens Amazon', () => {
    expect(productTapOf(product, 'blinkit', false)).toEqual({ kind: 'none' })
  })

  it('opens the buy link of the product when the answer did not run a Blinkit lookup', () => {
    expect(productTapOf(product, null, true)).toEqual({ kind: 'open', url: product.primary_buy_link.url })
  })

  it('does nothing when the product has no buy link and no Blinkit lookup ran', () => {
    expect(productTapOf({ ...product, primary_buy_link: null }, null, true)).toEqual({ kind: 'none' })
  })
})
