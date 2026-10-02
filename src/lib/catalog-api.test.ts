import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchAutocomplete, fetchProductSheet, parseAutocomplete } from './catalog-api'

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubFetch(status: number, body: unknown) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fn)
  return fn
}

describe('fetchAutocomplete', () => {
  it('calls the route with type=all and parses the rows', async () => {
    const fn = stubFetch(200, {
      products: [{ id: 'p1', product_name: 'Whey', brand_name: 'MB', final_score: 8.4, rubric_version: 'v3', safety_status: 'PASS', category_name: 'Whey Protein', image_url: 'https://img.example/whey.jpg' }],
      categories: [{ slug: 'creatine', name: 'Creatine', product_count: 24 }],
      brands: [],
      corrected_query: null,
      corrections: [],
    })
    const result = await fetchAutocomplete(' whey ', new AbortController().signal)
    expect(fn.mock.calls[0][0]).toContain('/autocomplete?q=whey&type=all')
    expect(result).toEqual({
      ok: true,
      data: {
        products: [{ id: 'p1', name: 'Whey', brand: 'MB', score: 8.4, rubricVersion: 'v3', safetyStatus: 'PASS', categoryName: 'Whey Protein', imageUrl: 'https://img.example/whey.jpg' }],
        categories: [{ slug: 'creatine', name: 'Creatine', productCount: 24 }],
      },
    })
  })

  it('cuts the query to 100 characters', async () => {
    const fn = stubFetch(200, { products: [], categories: [] })
    await fetchAutocomplete('a'.repeat(150), new AbortController().signal)
    expect(fn.mock.calls[0][0]).toContain(`q=${'a'.repeat(100)}&`)
  })

  it('returns the status of a failed response and null for a network error', async () => {
    stubFetch(500, {})
    expect(await fetchAutocomplete('whey', new AbortController().signal)).toEqual({ ok: false, status: 500 })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Network request failed') }))
    expect(await fetchAutocomplete('whey', new AbortController().signal)).toEqual({ ok: false, status: null })
  })
})

describe('parseAutocomplete', () => {
  it('skips a row with no id and ignores brands', () => {
    expect(parseAutocomplete({
      products: [{ id: 'p1', product_name: 'Whey' }, { product_name: 'No id' }],
      categories: [{ slug: 'x' }],
      brands: [{ name: 'MB' }],
    })).toEqual({
      products: [{ id: 'p1', name: 'Whey', brand: null, score: null, rubricVersion: null, safetyStatus: null, categoryName: null, imageUrl: null }],
      categories: [],
    })
  })
})

describe('fetchProductSheet', () => {
  it('returns 404 when the product is no longer listed', async () => {
    stubFetch(404, { error: 'Product not found' })
    expect(await fetchProductSheet('p1', new AbortController().signal)).toEqual({ ok: false, status: 404 })
  })

  it('reads the rubric version', async () => {
    stubFetch(200, {
      id: 'p1',
      product_name: 'Whey',
      brand: 'MB',
      final_score: 7.2,
      rubric_version: 'v3',
      safety_status: 'PASS',
      quality_verification_status: 'verified',
      category_slug: 'whey',
      image_url: null,
      primary_buy_link: { retailer_key: 'amazon_in', asin: 'B0', price_inr: 2499, url: 'https://example.com' },
    })
    const result = await fetchProductSheet('p1', new AbortController().signal)
    expect(result.ok && result.data.rubric_version).toBe('v3')
    expect(result.ok && result.data.primary_buy_link?.price_inr).toBe(2499)
  })
})
