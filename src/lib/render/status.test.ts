import { describe, expect, it } from 'vitest'
import { STATUSES, STATUS_VISUAL, UNCOLORED, spokenValue, statusVisual, valueStatus } from './status'

describe('the status map', () => {
  it('gives each of the five statuses a word, a tone, a glyph and an owner', () => {
    expect(STATUSES.map((s) => [s, STATUS_VISUAL[s].word, STATUS_VISUAL[s].tone, STATUS_VISUAL[s].glyph, STATUS_VISUAL[s].owner])).toEqual([
      ['ok', 'checks out', 'good', 'check', 'product'],
      ['warn', 'check this', 'warn', 'exclaim', 'product'],
      ['bad', 'problem', 'bad', 'cross', 'product'],
      ['unknown', 'we did not check', 'gap', 'question', 'us'],
      ['withheld', 'not on the label', 'held', 'slash', 'brand'],
    ])
  })

  it('keeps the ok word for a screen reader only', () => {
    expect(STATUSES.filter((s) => !STATUS_VISUAL[s].wordVisible)).toEqual(['ok'])
  })

  it('draws the two kinds of nothing apart', () => {
    expect(STATUS_VISUAL.unknown.tone).not.toBe(STATUS_VISUAL.withheld.tone)
    expect(STATUS_VISUAL.unknown.glyph).not.toBe(STATUS_VISUAL.withheld.glyph)
    expect(STATUS_VISUAL.unknown.word).not.toBe(STATUS_VISUAL.withheld.word)
  })

  it('draws a status outside the five as uncolored instead of inventing a verdict', () => {
    expect(statusVisual('maybe')).toBe(UNCOLORED)
    expect(statusVisual(null)).toBe(UNCOLORED)
    expect(statusVisual(undefined)).toBe(UNCOLORED)
    expect(statusVisual('toString')).toBe(UNCOLORED)
    expect(valueStatus('maybe')).toBe('uncolored')
  })

  it('draws an unauthored block with no tone, glyph or word', () => {
    expect(statusVisual('bad', true)).toEqual({ word: '', wordVisible: false, tone: 'none', glyph: null, owner: null })
    expect(valueStatus('bad', true)).toBe('uncolored')
    expect(valueStatus('bad')).toBe('bad')
  })

  it('speaks the display then the word, and the display alone when uncolored', () => {
    expect(spokenValue('440 mg a day', statusVisual('bad'))).toBe('440 mg a day, problem')
    expect(spokenValue('1200 mg', statusVisual('ok'))).toBe('1200 mg, checks out')
    expect(spokenValue('440 mg a day', statusVisual('bad', true))).toBe('440 mg a day')
  })
})
