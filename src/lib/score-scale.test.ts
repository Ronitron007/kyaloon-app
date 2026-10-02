import { describe, expect, it } from 'vitest'
import { scaleFor, scoreColor, scoreOutOf } from './score-scale'

describe('score scale', () => {
  it('uses 10 for rubric v3 and 5 for every other rubric', () => {
    expect(scaleFor('v3')).toBe(10)
    expect(scaleFor('v2')).toBe(5)
    expect(scaleFor(null)).toBe(5)
    expect(scoreOutOf(7.2, 'v3')).toBe('7.2 out of 10')
    expect(scoreOutOf(4, null)).toBe('4.0 out of 5')
  })

  it('colors a score by its fraction of the scale', () => {
    expect(scoreColor(7, 'v3')).toBe('#769B37')
    expect(scoreColor(6, 'v3')).toBe('#d4a843')
    expect(scoreColor(5, 'v3')).toBe('#EA7A0D')
    expect(scoreColor(4, 'v3')).toBe('#B42625')
    expect(scoreColor(3.5, null)).toBe('#769B37')
  })
})
