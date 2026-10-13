import { describe, expect, it } from 'vitest'
import { mixColor, withAlpha } from './color'

describe('mixColor', () => {
  it('mixes two colors in sRGB like CSS color-mix', () => {
    expect(mixColor('#1A1612', '#FFFFFF', 0.72)).toBe('#5a5754')
    expect(mixColor('#D8F3DC', '#769B37', 0.6)).toBe('#b1d09a')
    expect(mixColor('#769B37', '#FFFFFF', 0.82)).toBe('#8fad5b')
    expect(mixColor('#B42625', '#FFFFFF', 0.24)).toBe('#edcbcb')
  })

  it('returns either end at weight 1 and 0', () => {
    expect(mixColor('#1B4332', '#FFFFFF', 1)).toBe('#1b4332')
    expect(mixColor('#1B4332', '#FFFFFF', 0)).toBe('#ffffff')
  })

  it('refuses a color that is not six-digit hex', () => {
    expect(() => mixColor('red', '#FFFFFF', 0.5)).toThrow('not a six-digit hex color: red')
  })
})

describe('withAlpha', () => {
  it('writes an rgba color', () => {
    expect(withAlpha('#1A1612', 0.12)).toBe('rgba(26, 22, 18, 0.12)')
  })
})
