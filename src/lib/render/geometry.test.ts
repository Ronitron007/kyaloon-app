import { describe, expect, it } from 'vitest'
import type { ComponentOf } from './contract/projected-page-schema'
import { componentAt, FIXTURES } from './fixtures'
import {
  bandsAxis,
  bandsLegend,
  bandZones,
  chainFooted,
  chainWorking,
  figureAnchor,
  fillAt,
  gateReading,
  markFigure,
  markGroups,
  markTicks,
  scaleFigures,
  splitBar,
  supplyScale,
} from './geometry'

const { magnesium, whey, legacy } = FIXTURES

const scoop: ComponentOf<'split'> = {
  kind: 'split',
  id: 'scoop',
  status_authored: true,
  header: 'What a 30 g scoop is made of',
  whole: { display: '30 g a scoop', num: 30, unit: 'g', status: 'ok' },
  parts: [
    { display: 'Protein 24 g', num: 24, unit: 'g', status: 'ok' },
    { display: 'Carbohydrate 1.5 g', num: 1.5, unit: 'g', status: 'ok' },
    { display: 'Fat 1.5 g', num: 1.5, unit: 'g', status: 'ok' },
  ],
  remainder: { display: '3 g the label does not account for', num: 3, unit: 'g', status: 'unknown' },
  lead: null,
  caveat: null,
}

describe('fillAt', () => {
  it('gives eight parts eight different fills, the eighth striped', () => {
    const fills = [0, 1, 2, 3, 4, 5, 6, 7].map(fillAt)
    expect(fills.map((f) => `${f.token}${f.striped ? '/striped' : ''}`)).toEqual([
      'brand', 'brand-light', 'score-green', 'gold', 'score-orange', 'ink-soft', 'brand-lighter', 'brand/striped',
    ])
    expect(fills.filter((f) => f.ink).map((f) => f.token)).toEqual(['gold', 'brand-lighter'])
  })
})

describe('splitBar', () => {
  it('sizes each segment as its share of the whole and hatches the remainder', () => {
    const bar = splitBar(scoop)
    expect(bar?.segments.map((s) => s.share)).toEqual([80, 5, 5])
    expect(bar?.remainder).toEqual({ share: 10, hatch: 'gap' })
  })

  it('prints a phrase on the bar only where the segment can hold it', () => {
    expect(splitBar(scoop)?.segments.map((s) => s.label)).toEqual(['Protein 24 g', null, null])
    const long = { ...scoop, parts: [{ display: 'Whey protein concentrate 24 g', num: 24, unit: 'g', status: 'ok' as const }] }
    expect(splitBar(long)?.segments[0].label).toBeNull()
  })

  it('draws a proprietary blend as one held hatch', () => {
    const blend: ComponentOf<'split'> = {
      ...scoop,
      whole: { display: '1200 mg blend', num: 1200, unit: 'mg', status: 'withheld' },
      parts: [],
      remainder: { display: '1200 mg the maker did not break down', num: 1200, unit: 'mg', status: 'withheld' },
    }
    expect(splitBar(blend)).toEqual({ segments: [], remainder: { share: 100, hatch: 'held' } })
  })

  it('draws no bar without a whole or under a refusal', () => {
    expect(splitBar({ ...scoop, whole: null, parts: [], remainder: null })).toBeNull()
    expect(splitBar({ ...scoop, refusal: 'no total on the label' })).toBeNull()
  })
})

describe('bands', () => {
  const bands = componentAt(magnesium.page, 'dosage', 'bands')
  const axis = bandsAxis(bands)

  it('runs the axis from zero to the largest figure plus twelve percent', () => {
    expect(axis.axisMax).toBeCloseTo(492.8, 6)
    expect(markTicks(bands.marks, axis).map((t) => Number(t.toFixed(2)))).toEqual([50.73, 64.94, 71.02, 75.08, 89.29])
    expect(axis.place(440)).toBeCloseTo(89.2857, 3)
  })

  it('paints zones between the marks: below the range, then over a limit by depth', () => {
    const zones = bandZones(bands.marks, axis)
    expect(zones.map((z) => `${z.kind}:${z.depth}`)).toEqual(['under:0', 'over:1', 'over:1', 'over:2', 'over:3', 'over:4'])
    expect(zones.reduce((sum, z) => sum + z.width, 0)).toBeCloseTo(100, 6)
    expect(bandsLegend(zones)).toEqual({
      zones: [
        { kind: 'under', word: 'below the range', swatches: [] },
        { kind: 'over', word: 'over one limit, then more', swatches: ['score-gold', 'score-orange', 'score-red'] },
      ],
    })
  })

  it('labels a figure once per spot, never two within fifteen percent', () => {
    expect(scaleFigures(bands.marks, axis).map((f) => f.text)).toEqual(['250 mg', '350 mg', '440 mg'])
  })

  it('paints one green zone between a floor and a ceiling', () => {
    const wheyBands = componentAt(whey.page, 'dosage', 'bands')
    const wheyAxis = bandsAxis(wheyBands)
    const zones = bandZones(wheyBands.marks, wheyAxis)
    expect(zones.map((z) => `${z.kind}:${z.depth}`)).toEqual(['under:0', 'in:0', 'over:1'])
    expect(bandsLegend(zones).zones.map((z) => [z.word, z.swatches])).toEqual([
      ['below the range', []],
      ['in range', []],
      ['over a limit', ['score-gold']],
    ])
    expect(scaleFigures(wheyBands.marks, wheyAxis).map((f) => f.text)).toEqual(['20 g', '40 g'])
    expect(wheyAxis.place(23)).toBeCloseTo(51.339, 3)
  })

  it('places figures by their logarithm on a log axis', () => {
    const log: ComponentOf<'bands'> = {
      kind: 'bands', id: 'l', status_authored: true, header: 'H', unit: 'CFU', basis: 'b', mode: 'log',
      marks: [
        { label: 'low', polarity: 'at_least', num: 10, unit: 'CFU', source: null, population: null, outcome: null },
        { label: 'high', polarity: 'at_most', num: 1000, unit: 'CFU', source: null, population: null, outcome: null },
      ],
      pin: { display: '100 CFU', num: 100, unit: 'CFU', status: 'ok' },
      over: [],
    }
    const logAxis = bandsAxis(log)
    const [low, high] = markTicks(log.marks, logAxis)
    const pin = logAxis.place(100)
    expect(low).toBeCloseTo(32.795, 3)
    expect(pin).toBeCloseTo(65.59, 2)
    expect(high).toBeCloseTo(98.386, 3)
    expect(pin - low).toBeCloseTo(high - pin, 2)
  })

  it('keeps the marks on the axis when the product has no pin', () => {
    const noPin = componentAt(legacy.page, 'dosage', 'bands')
    expect(noPin.pin).toBeNull()
    expect(noPin.refusal).toBe('no readable amount on record for this product')
    expect(markTicks(noPin.marks, bandsAxis(noPin))).toHaveLength(5)
  })

  it('has no axis when nothing carries a figure', () => {
    const empty = bandsAxis({ ...bands, marks: [], pin: null })
    expect(empty.axisMax).toBe(0)
    expect(empty.place(100)).toBe(0)
    expect(bandZones([], empty)).toEqual([])
  })

  it('groups the marks by polarity, arrival order kept, with the figure as sent', () => {
    expect(markGroups(bands.marks).map((g) => [g.polarity, g.marks.map((m) => markFigure(m, bands.unit))])).toEqual([
      ['at_least', ['320 mg']],
      ['at_most', ['250 mg', '350 mg', '370 mg', '440 mg']],
    ])
  })

  it('anchors a figure at the start near zero and at the end near the top', () => {
    expect([3, 50, 97].map(figureAnchor)).toEqual(['start', 'middle', 'end'])
  })
})

describe('chainWorking', () => {
  const footed = componentAt(magnesium.page, 'communication', 'chain')

  it('sizes each step as its share of the start, then the rest', () => {
    const working = chainWorking(footed)
    expect(working.drawn).toBe(true)
    expect(working.segments.map((s) => Number(s.share.toFixed(2)))).toEqual([15.96, 9.22, 1.33])
    expect(working.segments.map((s) => s.label)).toEqual([null, null, null])
    expect(working.rest).toBeCloseTo(73.494, 3)
    expect(chainFooted(footed)).toBe(true)
  })

  it('labels a step on the bar when it takes at least 22 percent', () => {
    const wheyChain = componentAt(whey.page, 'communication', 'chain')
    expect(chainWorking(wheyChain).segments.map((s) => [Number(s.share.toFixed(2)), s.label])).toEqual([[76.67, 'Panel protein share']])
  })

  it('draws no bar and foots nothing for a refused chain with no start', () => {
    const refused = componentAt(legacy.page, 'communication', 'chain')
    expect(chainWorking(refused)).toEqual({ drawn: false, segments: [], rest: 100 })
    expect(chainFooted(refused)).toBe(false)
  })
})

describe('gateReading', () => {
  const failed = componentAt(magnesium.page, 'safety_interactions', 'gate')

  it('fills to the limit line and hatches the overshoot', () => {
    const reading = gateReading(failed)
    expect(reading.key).toBe('bad')
    expect(reading.limit).toBe('350 mg')
    expect(reading.fill).toBe(0.62)
    expect(reading.over).toBeCloseTo((440 / 350 - 1) * 0.62, 6)
  })

  it('fills short of the line for a figure under the limit', () => {
    const passed = gateReading({ ...failed, outcome: { display: '200 mg against a 350 mg limit', num: 200, unit: 'mg', status: 'ok' } })
    expect(passed.key).toBe('ok')
    expect(passed.fill).toBeCloseTo((200 / 350) * 0.62, 6)
    expect(passed.over).toBe(0)
  })

  it('caps a wild overshoot at twice the limit', () => {
    const wild = gateReading({ ...failed, outcome: { display: '5000 mg', num: 5000, unit: 'mg', status: 'bad' } })
    expect(wild.over).toBeCloseTo(0.38, 6)
  })

  it('reads a refusal or a missing outcome as unchecked, with no gauge', () => {
    const unchecked = gateReading(componentAt(legacy.page, 'safety_interactions', 'gate'))
    expect(unchecked).toEqual({ key: 'unchecked', limit: '350 mg', outcome: null, fill: null, over: 0 })
  })

  it('draws a verdict with no figure as words alone', () => {
    const wheyGate = gateReading(componentAt(whey.page, 'safety_interactions', 'gate'))
    expect(wheyGate).toMatchObject({ key: 'bad', limit: '1 check', fill: null, over: 0 })
  })
})

describe('supplyScale', () => {
  it('draws the one supply across the whole scale', () => {
    const cost: ComponentOf<'cost'> = {
      kind: 'cost', id: 'c', status_authored: true, header: 'Cost',
      as_directed: { per_day: { display: '1 capsule a day', num: 1, unit: 'capsule', status: 'ok' }, days: { display: '60 days', num: 60, unit: 'day', status: 'ok' } },
    }
    expect(supplyScale(cost)).toBe(1)
    expect(supplyScale({ ...cost, as_directed: undefined })).toBeNull()
  })
})
