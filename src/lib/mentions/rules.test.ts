import { describe, expect, it } from 'vitest'
import {
  MAX_MENTIONS,
  MAX_MESSAGE_CHARS,
  MESSAGE_COUNTER_FROM,
  MESSAGE_TOO_LONG,
  NO_MATCHING_PRODUCTS,
  PRODUCT_LOAD_FAILED,
  PRODUCT_MISSING,
  SEARCH_DELAY_MS,
  TOO_MANY_MENTIONS,
  TRY_AGAIN,
} from './rules'

describe('composer rules', () => {
  it('matches the Spec v3 limits and copy', () => {
    expect(MAX_MESSAGE_CHARS).toBe(8000)
    expect(MESSAGE_COUNTER_FROM).toBe(7500)
    expect(MAX_MENTIONS).toBe(10)
    expect(SEARCH_DELAY_MS).toBe(200)
    expect(MESSAGE_TOO_LONG).toBe('Messages can have 8,000 characters at most')
    expect(TOO_MANY_MENTIONS).toBe('You can mention up to 10 products')
    expect(NO_MATCHING_PRODUCTS).toBe('No matching products')
    expect(PRODUCT_MISSING).toBe('This product is no longer listed')
    expect(PRODUCT_LOAD_FAILED).toBe('Could not load this product')
    expect(TRY_AGAIN).toBe('Try again')
  })
})
