import { describe, expect, it } from 'vitest'
import { cssColor } from './css-color'

describe('cssColor', () => {
  it('keeps a color string and drops a number or a missing value', () => {
    expect(cssColor('#1B4332')).toBe('#1B4332')
    expect(cssColor(16)).toBeUndefined()
    expect(cssColor(undefined)).toBeUndefined()
    expect(cssColor('')).toBeUndefined()
  })
})
