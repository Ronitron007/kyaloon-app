import { describe, expect, it } from 'vitest'
import { parseContract, type RenderAnswerCardInput } from '../../agent/agent-contracts'
import { claimText, laneLabel, leftOutLines, priceText, scoreOf, verdictOf, type AnswerItem } from './answer-card'

const toolInputs = import.meta.glob<string>('../../agent/contracts/examples/tool-inputs.json', { eager: true, import: 'default', query: '?raw' })

function answerFixture(fixtureId: string): RenderAnswerCardInput {
  const fixtures: unknown = JSON.parse(Object.values(toolInputs)[0] ?? '[]')
  const found: unknown = Array.isArray(fixtures)
    ? fixtures.find((fixture: unknown) => typeof fixture === 'object' && fixture !== null && 'fixture_id' in fixture && fixture.fixture_id === fixtureId)
    : undefined
  const input: unknown = typeof found === 'object' && found !== null && 'input' in found ? found.input : undefined
  const parsed = parseContract('RenderAnswerCardInput', input)
  if (!parsed.ok) throw new Error(`fixture ${fixtureId} is not a RenderAnswerCardInput`)
  return parsed.value
}

type Claim = AnswerItem['claims'][number]

describe('priceText', () => {
  it('shows paise as rupees with Indian grouping, and paise only when the amount has them', () => {
    expect([
      priceText({ paise: 184900, status: 'ok', age_h: 3 }),
      priceText({ paise: 184950, status: 'ok', age_h: null }),
      priceText({ paise: 12345600, status: 'ok', age_h: 0 }),
    ]).toEqual(['₹1,849', '₹1,849.50', '₹1,23,456'])
  })

  it('marks a price that is not ok with its status, and says when there is no price', () => {
    expect([
      priceText({ paise: 184900, status: 'stale', age_h: 30 }),
      priceText({ paise: 184900, status: 'unresolved', age_h: null }),
      priceText({ paise: 184900, status: 'delisted', age_h: 200 }),
      priceText(null),
    ]).toEqual(['₹1,849 (may have changed)', '₹1,849 (not confirmed)', '₹1,849 (no longer listed)', 'No price'])
  })
})

describe('scoreOf', () => {
  it('shows eval_final out of 10 with the tone of the score colors', () => {
    expect([7.6, 6.5, 5, 4.9].map(scoreOf)).toEqual([
      { text: '7.6 out of 10', tone: 'green' },
      { text: '6.5 out of 10', tone: 'gold' },
      { text: '5.0 out of 10', tone: 'orange' },
      { text: '4.9 out of 10', tone: 'red' },
    ])
  })

  it('says No score and gives no tone when eval_final is null', () => {
    const item = answerFixture('input-answer-card-no-score').items[0]
    expect(item === undefined ? 'no item' : scoreOf(item.eval_final)).toEqual({ text: 'No score', tone: null })
  })
})

describe('laneLabel', () => {
  it('names each lane', () => {
    expect([laneLabel('match'), laneLabel('unknown'), laneLabel('weak')]).toEqual(['Match', 'Possible match', 'Weak match'])
  })
})

describe('verdictOf', () => {
  it('labels each verdict and gives it the status color of the safety card', () => {
    const card = answerFixture('input-answer-card-conditions')
    expect(card.items.map(item => item.conditions.map(condition => [condition.label, verdictOf(condition.verdict)]))).toEqual([
      [
        ['No artificial sweetener', { label: 'Meets', status: 'pass' }],
        ['Tested by an outside lab', { label: 'Not known', status: 'caution' }],
      ],
      [
        ['No artificial sweetener', { label: 'Does not meet', status: 'avoid' }],
        ['Tested by an outside lab', { label: 'Not known', status: 'caution' }],
      ],
    ])
  })
})

describe('leftOutLines', () => {
  it('gives one line per reason with its count, in the order of the card', () => {
    expect(leftOutLines(answerFixture('input-answer-card').left_out)).toEqual([
      '4 products left out: over ₹2,000',
      '1 product left out: held for pregnancy',
    ])
    expect(leftOutLines([])).toEqual([])
  })
})

describe('claimText', () => {
  it('writes each claim of the fixture cards as label: value with the unit', () => {
    expect(answerFixture('input-answer-card').items.map(item => item.claims.map(claimText))).toEqual([
      ['Protein per serving: 27 g', 'Vegetarian: Yes'],
      ['Protein per serving: 25.5 g'],
    ])
  })

  it('writes the comparator, the range, the ratio, the span, the flag, the choices and the step of each value form', () => {
    expect(answerFixture('input-answer-card-value-forms').items[0]?.claims.map(claimText)).toEqual([
      'Protein per serving: at least 24 g',
      'Sugar per serving: 0.5 g to 1 g',
      'Protein share of the powder: more than 80%',
      'Use within: at most 90 days',
      'Vegetarian: Yes',
      'Whey form: isolate',
      'Flavours: chocolate, vanilla',
      'Lab testing: batch tested',
    ])
  })

  it('shows paise as rupees, a fraction with no percent unit, and the display name of a unit code', () => {
    const claims: Claim[] = [
      { attribute: 'price_per_pack', label: 'Price per pack', unit: 'paise', comparator: 'lte', value: { shape: 'amount', num: 200000, unit: 'paise' } },
      { attribute: 'dose_share', label: 'Share of the dose', unit: '1', comparator: 'eq', value: { shape: 'ratio', a: 1, b: 3 } },
      { attribute: 'isolate_share', label: 'Isolate share', comparator: 'gte', value: { shape: 'ratio', a: 4, b: 5 } },
      { attribute: 'vitamin_k2', label: 'Vitamin K2', unit: 'ug', comparator: 'eq', value: { shape: 'amount', num: 400, unit: 'ug' } },
      { attribute: 'vitamin_d3', label: 'Vitamin D3', unit: '[IU]', comparator: 'lt', value: { shape: 'amount', num: 2000, unit: '[IU]' } },
      { attribute: 'capsules', label: 'Capsules', comparator: 'eq', value: { shape: 'amount', num: 60, unit: '{count}' } },
      { attribute: 'fat_share', label: 'Fat', unit: '%', comparator: 'gt', value: { shape: 'amount', num: 12.5, unit: '%' } },
      { attribute: 'shelf_life', label: 'Shelf life', unit: 'd', comparator: 'eq', value: { shape: 'amount', num: 30, unit: 'd' } },
    ]
    expect(claims.map(claimText)).toEqual([
      'Price per pack: at most ₹2,000',
      'Share of the dose: 0.333',
      'Isolate share: at least 0.8',
      'Vitamin K2: 400 mcg',
      'Vitamin D3: less than 2,000 IU',
      'Capsules: 60',
      'Fat: more than 12.5%',
      'Shelf life: 30 days',
    ])
  })

  it('writes a range with one end as at least or at most, a single day, and a flag that is off', () => {
    const claims: Claim[] = [
      { attribute: 'zinc', label: 'Zinc', unit: 'mg', comparator: 'between', value: { shape: 'range', low: 10, unit: 'mg' } },
      { attribute: 'sugar', label: 'Sugar', unit: 'g', comparator: 'between', value: { shape: 'range', high: 1, unit: 'g' } },
      { attribute: 'course', label: 'Course', comparator: 'eq', value: { shape: 'span', days: 1 } },
      { attribute: 'diet_vegan', label: 'Vegan', comparator: 'eq', value: { shape: 'flag', on: false } },
    ]
    expect(claims.map(claimText)).toEqual(['Zinc: at least 10 mg', 'Sugar: at most 1 g', 'Course: 1 day', 'Vegan: No'])
  })

  it('puts the minus sign before the rupee sign, keeps the digits of a small amount, and groups a large amount as Indian digits', () => {
    const claims: Claim[] = [
      { attribute: 'price_change', label: 'Price change', unit: 'paise', comparator: 'eq', value: { shape: 'amount', num: -50, unit: 'paise' } },
      { attribute: 'selenium', label: 'Selenium', unit: 'mg', comparator: 'eq', value: { shape: 'amount', num: 0.004, unit: 'mg' } },
      { attribute: 'vitamin_b12', label: 'Vitamin B12', unit: 'mg', comparator: 'gte', value: { shape: 'amount', num: 0.0024, unit: 'mg' } },
      { attribute: 'cfu', label: 'Live cultures', unit: '[CFU]', comparator: 'gte', value: { shape: 'amount', num: 123456789, unit: '[CFU]' } },
      { attribute: 'net_carbs', label: 'Net carbs', unit: 'g', comparator: 'eq', value: { shape: 'amount', num: -2.5, unit: 'g' } },
      { attribute: 'protein_range', label: 'Protein', unit: 'g', comparator: 'between', value: { shape: 'range', low: 0.005, high: 1234.567, unit: 'g' } },
      { attribute: 'zero_sugar', label: 'Sugar', unit: 'g', comparator: 'eq', value: { shape: 'amount', num: 0, unit: 'g' } },
    ]
    expect(claims.map(claimText)).toEqual([
      'Price change: -₹0.50',
      'Selenium: 0.004 mg',
      'Vitamin B12: at least 0.0024 mg',
      'Live cultures: at least 12,34,56,789 CFU',
      'Net carbs: -2.5 g',
      'Protein: 0.005 g to 1,234.57 g',
      'Sugar: 0 g',
    ])
  })

  it('keeps three digits under 1, writes a tiny or huge value with three digits and a power of ten, writes an endless value as JavaScript does, drops the sign of a price that rounds to zero, and names one shown day as day', () => {
    const claims: Claim[] = [
      { attribute: 'iodine', label: 'Iodine', unit: 'mg', comparator: 'eq', value: { shape: 'amount', num: 0.012, unit: 'mg' } },
      { attribute: 'copper', label: 'Copper', unit: 'mg', comparator: 'eq', value: { shape: 'amount', num: 0.555, unit: 'mg' } },
      { attribute: 'spores', label: 'Spores', unit: 'g', comparator: 'eq', value: { shape: 'amount', num: 1e21, unit: 'g' } },
      { attribute: 'share', label: 'Share', unit: '%', comparator: 'eq', value: { shape: 'ratio', a: 1e308, b: 1e-308 } },
      { attribute: 'rebate', label: 'Rebate', unit: 'paise', comparator: 'eq', value: { shape: 'amount', num: -0.4, unit: 'paise' } },
      { attribute: 'course', label: 'Course', comparator: 'eq', value: { shape: 'span', days: 1.001 } },
      { attribute: 'price_cap', label: 'Price cap', unit: 'paise', comparator: 'lte', value: { shape: 'amount', num: 1e23, unit: 'paise' } },
      { attribute: 'trace', label: 'Trace', unit: 'mg', comparator: 'eq', value: { shape: 'amount', num: 1e-21, unit: 'mg' } },
      { attribute: 'grains', label: 'Grains', comparator: 'eq', value: { shape: 'amount', num: 1e11, unit: '{count}' } },
    ]
    expect(claims.map(claimText)).toEqual([
      'Iodine: 0.012 mg',
      'Copper: 0.555 mg',
      'Spores: 1.00e+21 g',
      'Share: Infinity%',
      'Rebate: ₹0',
      'Course: 1 day',
      'Price cap: at most ₹1.00e+21',
      'Trace: 1.00e-21 mg',
      'Grains: 1,00,00,00,00,000',
    ])
  })

  it('picks the form of a number from its rounded value, so a value that rounds onto a limit looks like the limit', () => {
    const amount = (num: number, unit: string): Claim => ({ attribute: 'x', label: 'X', unit, comparator: 'eq', value: { shape: 'amount', num, unit } })
    expect([
      amount(9.999e-7, 'g'),
      amount(1e-6, 'g'),
      amount(999999999999.999, 'g'),
      amount(1e12, 'g'),
      amount(99999999999999.9, 'paise'),
      amount(1e14, 'paise'),
    ].map(claimText)).toEqual([
      'X: 0.000001 g',
      'X: 0.000001 g',
      'X: 1.00e+12 g',
      'X: 1.00e+12 g',
      'X: ₹1.00e+12',
      'X: ₹1.00e+12',
    ])
  })
})
