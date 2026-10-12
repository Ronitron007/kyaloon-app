import { describe, expect, it } from 'vitest'
import { BROWSER_ACTION_CONTRACTS, READ_BLOCK_UNITS, READ_LINE_UNITS, sanitizePageText as contractSanitizePageText } from '../agent-contracts'
import { READ_KINDS, READ_UNITS, ReadLines } from './act/reads'
import { textItem } from './reader/items'
import { cutUnits, pageString, sanitizePageText, TEXT_UNITS, wrapUnits } from './text'

describe('sanitizePageText', () => {
  it.each(['a<b', '{x}', 'plain', '‹already›'])('equals the contract function for %s', (raw) => {
    expect(sanitizePageText(raw)).toBe(contractSanitizePageText(raw))
  })

  it('turns a fake secret marker from the page into escaped page text', () => {
    expect(sanitizePageText('<b>{{secret}}</b>')).toBe('‹b>｛｛secret}}‹/b>')
  })
})

describe('cutUnits', () => {
  it('keeps a string within the cap as it is', () => {
    expect(cutUnits('ADD', 120)).toBe('ADD')
    expect(cutUnits('x'.repeat(120), 120)).toBe('x'.repeat(120))
  })

  it('cuts to the cap and ends with …', () => {
    expect(cutUnits('x'.repeat(130), 120)).toBe('x'.repeat(119) + '…')
  })

  it('never splits a surrogate pair: 70 emoji cut at 120 units', () => {
    const cut = cutUnits('😀'.repeat(70), 120)
    expect(cut).toBe('😀'.repeat(59) + '…')
  })
})

describe('read caps and kinds', () => {
  it('a read holds at most the contract block units, and each read action has its contract read kind', () => {
    expect(READ_UNITS).toBe(READ_BLOCK_UNITS)
    const contractKinds = BROWSER_ACTION_CONTRACTS.filter((contract) => contract.type in READ_KINDS).map((contract) => [contract.type, contract.read_kind])
    expect(Object.fromEntries(contractKinds)).toEqual(READ_KINDS)
  })

  it('cuts a line at the contract line units', () => {
    const lines = new ReadLines(READ_UNITS)
    lines.text('x'.repeat(READ_LINE_UNITS + 10))
    expect(lines.read('text').lines.map((line) => line.length)).toEqual([READ_LINE_UNITS, 10])
  })
})

describe('the 300-unit cut never leaves a lone surrogate', () => {
  const EMOJI = '😀'.repeat(200)
  const ODD_EMOJI = `a${EMOJI}`

  it.each([
    [EMOJI, `${'😀'.repeat(149)}…`],
    [ODD_EMOJI, `a${'😀'.repeat(149)}…`],
  ])('pageString at the static text cap, as for a heading, an img and a field value', (raw, cut) => {
    expect(pageString(raw, TEXT_UNITS)).toBe(cut)
  })

  it('a text item', () => {
    expect(textItem(EMOJI)).toEqual({ kind: 'static', item: { kind: 'text', text: `${'😀'.repeat(149)}…` }, consumed: true })
  })

  it.each([
    [EMOJI, ['😀'.repeat(150), '😀'.repeat(50)]],
    [ODD_EMOJI, [`a${'😀'.repeat(149)}`, '😀'.repeat(51)]],
  ])('wrapUnits and the lines of a text read', (raw, pieces) => {
    expect(wrapUnits(raw, READ_LINE_UNITS)).toEqual(pieces)
    const lines = new ReadLines(READ_UNITS)
    lines.text(raw)
    expect(lines.read('text').lines).toEqual(pieces)
  })

  it.each([
    [EMOJI, `${'😀'.repeat(149)}…`],
    [ODD_EMOJI, `a${'😀'.repeat(149)}…`],
  ])('one read line, as for find_elements and get_page_info', (raw, cut) => {
    const lines = new ReadLines(READ_UNITS)
    lines.line(raw)
    expect(lines.read('elements').lines).toEqual([cut])
  })

  it.each([305, 306])('the last line of a read with a cap of %i units', (cap) => {
    const lines = new ReadLines(cap)
    lines.line('x'.repeat(READ_LINE_UNITS))
    lines.line('😀'.repeat(10))
    expect(lines.read('text').lines).toEqual(['x'.repeat(READ_LINE_UNITS), '😀😀…'])
  })
})

describe('icon glyphs', () => {
  it.each(['+', '−', '–', '-', '×', '%', '½'])('a lone %s stays in the observation and in a text read', (glyph) => {
    expect(textItem(glyph)).toEqual({ kind: 'static', item: { kind: 'text', text: glyph }, consumed: true })
    const lines = new ReadLines(READ_UNITS)
    lines.text(glyph)
    expect(lines.read('text').lines).toEqual([glyph])
  })

  it.each(['œ', '!', '\ue989'])('a lone %s drops from the observation and from a text read', (glyph) => {
    expect(textItem(glyph)).toBeUndefined()
    const lines = new ReadLines(READ_UNITS)
    lines.text(glyph)
    expect(lines.read('text').lines).toEqual([])
  })
})
