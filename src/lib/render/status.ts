import type { Status } from './contract/projected-page-schema'

export const STATUSES = ['ok', 'warn', 'bad', 'unknown', 'withheld'] as const satisfies readonly Status[]

export type StatusTone = 'good' | 'warn' | 'bad' | 'gap' | 'held' | 'none'
export type StatusGlyph = 'check' | 'exclaim' | 'cross' | 'question' | 'slash' | null
export type ValueStatus = Status | 'uncolored'

export interface StatusVisual {
  word: string
  wordVisible: boolean
  tone: StatusTone
  glyph: StatusGlyph
  owner: 'product' | 'us' | 'brand' | null
}

export const STATUS_VISUAL: Record<Status, StatusVisual> = {
  ok: { word: 'checks out', wordVisible: false, tone: 'good', glyph: 'check', owner: 'product' },
  warn: { word: 'check this', wordVisible: true, tone: 'warn', glyph: 'exclaim', owner: 'product' },
  bad: { word: 'problem', wordVisible: true, tone: 'bad', glyph: 'cross', owner: 'product' },
  unknown: { word: 'we did not check', wordVisible: true, tone: 'gap', glyph: 'question', owner: 'us' },
  withheld: { word: 'not on the label', wordVisible: true, tone: 'held', glyph: 'slash', owner: 'brand' },
}

export const UNCOLORED: StatusVisual = { word: '', wordVisible: false, tone: 'none', glyph: null, owner: null }

const isStatus = (value: string): value is Status => Object.hasOwn(STATUS_VISUAL, value)

export function statusVisual(status: string | null | undefined, uncolored = false): StatusVisual {
  if (uncolored || status == null || !isStatus(status)) return UNCOLORED
  return STATUS_VISUAL[status]
}

export function valueStatus(status: string | null | undefined, uncolored = false): ValueStatus {
  return uncolored || status == null || !isStatus(status) ? 'uncolored' : status
}

export function spokenValue(display: string, visual: StatusVisual): string {
  return visual.word ? `${display}, ${visual.word}` : display
}
