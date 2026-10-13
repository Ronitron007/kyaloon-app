import type { ComponentOf } from './contract/projected-page-schema'

export type LevelBand = 'green' | 'gold' | 'orange' | 'red'

export const LEVEL_WORDS = ['Very bad', 'Bad', 'Okay', 'Good', 'Very good'] as const
export type LevelWord = (typeof LEVEL_WORDS)[number]

export const LEVEL_WORD_BAND: Record<LevelWord, LevelBand> = {
  'Very bad': 'red',
  Bad: 'orange',
  Okay: 'gold',
  Good: 'green',
  'Very good': 'green',
}

export function levelBand(level: number): LevelBand {
  if (level >= 6) return 'green'
  if (level >= 4) return 'gold'
  if (level >= 2) return 'orange'
  return 'red'
}

export function levelStop(level: number): number {
  if (level >= 8) return 4
  if (level >= 6) return 3
  if (level >= 4) return 2
  if (level >= 2) return 1
  return 0
}

export function levelWord(level: number): LevelWord {
  return LEVEL_WORDS[levelStop(level)]
}

export const WHEEL_ROW_HEIGHT = 23

export type MeterReading =
  | { kind: 'refused'; text: string }
  | { kind: 'not-assessed'; word: 'Not assessed' }
  | {
      kind: 'assessed'
      level: number
      word: LevelWord
      band: LevelBand
      rows: Array<{ word: LevelWord; band: LevelBand }>
      settle: number
      rollMs: number
    }

export function meterReading(c: ComponentOf<'meter'>): MeterReading {
  if (c.refusal) return { kind: 'refused', text: c.refusal }
  if (!c.assessed || c.level === null) return { kind: 'not-assessed', word: 'Not assessed' }
  const word = levelWord(c.level)
  const settle = LEVEL_WORDS.length + levelStop(c.level)
  return {
    kind: 'assessed',
    level: c.level,
    word,
    band: LEVEL_WORD_BAND[word],
    rows: [...LEVEL_WORDS, ...LEVEL_WORDS].map((w) => ({ word: w, band: LEVEL_WORD_BAND[w] })),
    settle,
    rollMs: 1800 + settle * 200,
  }
}
