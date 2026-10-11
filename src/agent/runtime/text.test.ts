import { describe, expect, it } from 'vitest'
import { BROWSER_ACTION_CONTRACTS, isWellFormedUnicode, READ_BLOCK_UNITS, READ_LINE_UNITS, sanitizePageText as contractSanitizePageText } from '../agent-contracts'
import { READ_KINDS, READ_UNITS, ReadLines } from './act/reads'
import { cutUnits, sanitizePageText } from './text'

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
    expect(cut.length).toBeLessThanOrEqual(120)
    expect(cut.endsWith('…')).toBe(true)
    expect(isWellFormedUnicode(cut)).toBe(true)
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
