import { describe, expect, it } from 'vitest'
import { InrAmount } from '../../agent-contracts'
import { MAX_INR, priceOf } from './signals'

describe('priceOf', () => {
  it.each<[string, number | undefined]>([
    ['₹194', 194],
    ['₹ 2,499', 2499],
    ['₹1,29,900.50', 129900.5],
    ['Rs. 194', 194],
    ['INR 45', 45],
    ['MRP ₹349', undefined],
    ['₹50 off', undefined],
    ['₹10,00,001', undefined],
  ])('%s gives %s', (text, price) => {
    expect(priceOf(text)).toBe(price)
  })

  it('caps a price at the contract maximum of InrAmount', () => {
    expect(InrAmount.safeParse(MAX_INR).success).toBe(true)
    expect(InrAmount.safeParse(MAX_INR + 1).success).toBe(false)
  })
})
