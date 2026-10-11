import { describe, expect, it } from 'vitest'
import { isWellFormedUnicode, sanitizePageText as contractSanitizePageText } from '../agent-contracts'
import { cutUnits, pageString, sanitizePageText } from './text'

describe('sanitizePageText', () => {
  it.each(['a<b', '{x}', 'plain', '‹already›'])('replaces %s like the contract does', (raw) => {
    expect(sanitizePageText(raw)).toBe(contractSanitizePageText(raw))
  })
})

describe('cutUnits', () => {
  it('cuts 70 emoji to at most 120 units without a lone surrogate, and ends with an ellipsis', () => {
    const cut = cutUnits('😀'.repeat(70), 120)
    expect(cut.length).toBeLessThanOrEqual(120)
    expect(isWellFormedUnicode(cut)).toBe(true)
    expect(cut.endsWith('…')).toBe(true)
  })

  it('keeps a value that fits, and cuts one unit over the limit', () => {
    expect(cutUnits('a'.repeat(120), 120)).toBe('a'.repeat(120))
    expect(cutUnits('a'.repeat(121), 120)).toBe(`${'a'.repeat(119)}…`)
    expect(cutUnits('abc', 1)).toBe('…')
    expect(cutUnits('abc', 0)).toBe('')
  })
})

describe('pageString', () => {
  it('collapses white space, replaces < and {, repairs a lone surrogate and cuts', () => {
    expect(pageString('  Size\n <1 kg {x} ', 120)).toBe('Size ‹1 kg ｛x}')
    expect(pageString('ab\ud83d', 120)).toBe('ab�')
    expect(pageString('x'.repeat(50), 40)).toBe(`${'x'.repeat(39)}…`)
  })
})
