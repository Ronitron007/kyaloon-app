import { describe, expect, it } from 'vitest'
import { LEVEL_WORDS, LEVEL_WORD_BAND, levelBand, levelWord, meterReading, type LevelBand, type LevelWord } from './level'
import type { ComponentOf } from './contract/projected-page-schema'

const CASES: Array<{ level: number; word: LevelWord; band: LevelBand }> = [
  { level: 0, word: 'Very bad', band: 'red' },
  { level: 1.9, word: 'Very bad', band: 'red' },
  { level: 2, word: 'Bad', band: 'orange' },
  { level: 3.9, word: 'Bad', band: 'orange' },
  { level: 4, word: 'Okay', band: 'gold' },
  { level: 5.9, word: 'Okay', band: 'gold' },
  { level: 6, word: 'Good', band: 'green' },
  { level: 7.9, word: 'Good', band: 'green' },
  { level: 8, word: 'Very good', band: 'green' },
  { level: 10, word: 'Very good', band: 'green' },
]

const meter = (extra: Partial<ComponentOf<'meter'>>): ComponentOf<'meter'> => ({
  kind: 'meter',
  id: 'm',
  status_authored: true,
  level: 8.5,
  assessed: true,
  reference: null,
  ...extra,
})

describe('levelWord and levelBand', () => {
  it.each(CASES)('reads $word in $band at level $level', ({ level, word, band }) => {
    expect(levelWord(level)).toBe(word)
    expect(levelBand(level)).toBe(band)
    expect(LEVEL_WORD_BAND[levelWord(level)]).toBe(band)
  })
})

describe('meterReading', () => {
  it('keeps the level and settles the drum in the second set of words', () => {
    const reading = meterReading(meter({ level: 8.5 }))
    expect(reading).toMatchObject({ kind: 'assessed', level: 8.5, word: 'Very good', band: 'green', settle: 9, rollMs: 3600 })
    if (reading.kind !== 'assessed') throw new Error('expected an assessed meter')
    expect(reading.rows.map((r) => r.word)).toEqual([...LEVEL_WORDS, ...LEVEL_WORDS])
    expect(reading.rows[reading.settle].word).toBe('Very good')
  })

  it.each([
    [3, 'Bad', 6],
    [5, 'Okay', 7],
    [6, 'Good', 8],
    [10, 'Very good', 9],
  ])('settles on the word for level %s', (level, word, settle) => {
    expect(meterReading(meter({ level }))).toMatchObject({ word, settle })
  })

  it('prints no digit in any word', () => {
    for (const w of LEVEL_WORDS) expect(w).not.toMatch(/\d/)
  })

  it('shows one grey word and no roll when nobody assessed the criterion', () => {
    expect(meterReading(meter({ assessed: false, level: null }))).toEqual({ kind: 'not-assessed', word: 'Not assessed' })
    expect(meterReading(meter({ assessed: true, level: null }))).toEqual({ kind: 'not-assessed', word: 'Not assessed' })
  })

  it('prints a refusal in place of the wheel', () => {
    expect(meterReading(meter({ refusal: 'cannot place the level' }))).toEqual({ kind: 'refused', text: 'cannot place the level' })
  })
})
