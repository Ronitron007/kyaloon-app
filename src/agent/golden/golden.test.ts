// Node 06 golden harness (spec 13.1). It checks the fixture, the page file and the
// normalization rules. It does not claim browser parity: node 16 runs these pages in
// Playwright WebKit and in a real WKWebView.
import { describe, expect, it } from 'vitest'
import {
  compareActionResults,
  normalizeObservationForCompare,
  parseContract,
  parseObservation,
  type ObservationDoc,
  type ObservationItem,
} from '../agent-contracts'

const goldens = import.meta.glob<string>('./*.golden.json', { eager: true, import: 'default', query: '?raw' })
const pages = import.meta.glob<string>('./**/*.html', { eager: true, import: 'default', query: '?raw' })
const fixtures = Object.entries(goldens).map(([name, text]) => [name, JSON.parse(text) as unknown] as const)

function pageStrings(doc: ObservationDoc): string[] {
  const items: ObservationItem[] = [...doc.blocking.flatMap((layer) => layer.items), ...('items' in doc.content ? doc.content.items : [])]
  return [
    doc.page.title,
    ...doc.blocking.map((layer) => layer.label),
    ...items.map((item) => (item.kind === 'element' ? item.name : item.text)),
    ...(doc.offscreen?.landmarks_below ?? []),
  ]
}

describe('golden fixtures', () => {
  it('has at least one authored page', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(1)
  })

  it.each(fixtures)('%s matches GoldenFixture', (_name, raw) => {
    const parsed = parseContract('GoldenFixture', raw)
    expect(parsed.ok ? [] : parsed.errors).toEqual([])
  })

  it.each(fixtures)('%s names a page file inside this folder', (_name, raw) => {
    const parsed = parseContract('GoldenFixture', raw)
    if (!parsed.ok) throw new Error('fixture must parse')
    expect(pages[`./${parsed.value.page.html_path}`]).toBeDefined()
  })

  it.each(fixtures)('%s shows only text that the page holds', (_name, raw) => {
    const parsed = parseContract('GoldenFixture', raw)
    if (!parsed.ok) throw new Error('fixture must parse')
    const html = pages[`./${parsed.value.page.html_path}`] ?? ''
    for (const text of [parsed.value.observation, parsed.value.expected_observation_after ?? '']) {
      if (text === '') continue
      const doc = parseObservation(text)
      if (!doc.ok) throw new Error('observation must parse')
      for (const value of pageStrings(doc.value)) expect(html).toContain(value)
    }
  })
})

describe('golden normalization (spec 13.1)', () => {
  const [, raw] = fixtures[0] ?? ['', {}]
  const parsed = parseContract('GoldenFixture', raw)
  if (!parsed.ok) throw new Error('fixture must parse')
  const after = parsed.value.expected_observation_after ?? ''

  it('a different scroll or cover percentage still matches', () => {
    const moved = after.replace('scrolled=0%', 'scrolled=35%').replace('covers=45%', 'covers=52%')
    expect(normalizeObservationForCompare(moved)).toBe(normalizeObservationForCompare(after))
  })

  it('a different ref, order or signal does not match', () => {
    expect(normalizeObservationForCompare(after.replace('*4131', '*4132'))).not.toBe(normalizeObservationForCompare(after))
    expect(normalizeObservationForCompare(after.replace('cart_count=1', 'cart_count=2'))).not.toBe(normalizeObservationForCompare(after))
  })

  it('result comparison ignores ms and detail only', () => {
    const expected = parsed.value.expected_results ?? []
    expect(compareActionResults(expected, expected.map((result) => ({ ...result, ms: 90, detail: 'clicked' })))).toBe(true)
    expect(compareActionResults(expected, expected.map((result, i) => (i === 1 ? { ...result, status: 'no_effect', reason: 'no_change' } : result)))).toBe(false)
  })
})
