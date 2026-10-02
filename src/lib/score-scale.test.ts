import { describe, expect, it } from 'vitest'
import { scaleFor, scoreOutOf, scoreTone } from './score-scale'

describe('score scale', () => {
  it('uses 10 for rubric v3 and 5 for every other rubric', () => {
    expect(scaleFor('v3')).toBe(10)
    expect(scaleFor('v2')).toBe(5)
    expect(scaleFor(null)).toBe(5)
    expect(scoreOutOf(7.2, 'v3')).toBe('7.2 out of 10')
    expect(scoreOutOf(4, null)).toBe('4.0 out of 5')
  })

  it('names the tone of a score by its fraction of the scale', () => {
    expect(scoreTone(7, 'v3')).toBe('green')
    expect(scoreTone(6, 'v3')).toBe('gold')
    expect(scoreTone(5, 'v3')).toBe('orange')
    expect(scoreTone(4, 'v3')).toBe('red')
    expect(scoreTone(3.5, null)).toBe('green')
    expect(scoreTone(3.4, 'v2')).toBe('gold')
    expect(scoreTone(2.4, null)).toBe('red')
  })
})
