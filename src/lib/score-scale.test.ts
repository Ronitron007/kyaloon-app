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

  it('gives a score the tone of the number that it shows, so one shown number has one tone', () => {
    const shown = (score: number, rubricVersion: string | null) => [scoreOutOf(score, rubricVersion), scoreTone(score, rubricVersion)]
    expect([
      shown(6.95, 'v3'),
      shown(7, 'v3'),
      shown(6.94, 'v3'),
      shown(5.95, 'v3'),
      shown(4.95, 'v3'),
      shown(3.45, 'v2'),
      shown(3.44, 'v2'),
    ]).toEqual([
      ['7.0 out of 10', 'green'],
      ['7.0 out of 10', 'green'],
      ['6.9 out of 10', 'gold'],
      ['6.0 out of 10', 'gold'],
      ['5.0 out of 10', 'orange'],
      ['3.5 out of 5', 'green'],
      ['3.4 out of 5', 'gold'],
    ])
  })
})
