import { describe, expect, it } from 'vitest'
import type { ComponentOf } from './contract/projected-page-schema'
import {
  adjustmentPoints,
  beadsetReading,
  chainNote,
  CLAIM_VERDICT,
  costHasNumbers,
  criterionParts,
  hiddenNote,
  initiallyOpenClaims,
  notesVoices,
  pageSections,
  repeatMode,
  withoutGradeTail,
} from './bricks'
import { componentAt, componentsOfKind, FIXTURES } from './fixtures'
import { parseProjectedPage } from './parse'

const { magnesium, whey, legacy } = FIXTURES

describe('withoutGradeTail', () => {
  it('drops a trailing graded word', () => {
    expect(withoutGradeTail('Starch (INS 1405) — graded SAFE')).toBe('Starch (INS 1405)')
    expect(withoutGradeTail('Class II preservative (INS 211) — CAUTION')).toBe('Class II preservative (INS 211)')
    expect(withoutGradeTail('MCCP (INS 460i), cellulose — graded SAFE')).toBe('MCCP (INS 460i), cellulose')
  })

  it('leaves a phrase with a lower-case tail whole', () => {
    expect(withoutGradeTail('22 mg — a twentieth of the total')).toBe('22 mg — a twentieth of the total')
    expect(withoutGradeTail('Magnesium glycinate')).toBe('Magnesium glycinate')
    expect(withoutGradeTail('HPMC E-15 (INS 464)')).toBe('HPMC E-15 (INS 464)')
  })
})

describe('beadsetReading', () => {
  it('keeps every label and display in the order given, and never sorts', () => {
    const fixed = componentAt(magnesium.page, 'dosage', 'beadset')
    const reading = beadsetReading(fixed)
    if (reading.kind !== 'rows') throw new Error('expected rows')
    expect(reading.marked).toBe(true)
    expect(reading.rows.map((r) => r.label)).toEqual(fixed.beads.map((b) => b.label))
    expect(reading.rows.map((r) => r.value.display)).toEqual([
      '440 mg a serving', '440 mg a day', 'Directions not in our record', '100% of the adult male RDA', 'Salt and elemental, per salt',
    ])
    const shuffled = beadsetReading({ ...fixed, beads: [...fixed.beads].reverse() })
    if (shuffled.kind !== 'rows') throw new Error('expected rows')
    expect(shuffled.rows.map((r) => r.label)).toEqual([...fixed.beads].reverse().map((b) => b.label))
  })

  it('prints an enumerated list as values only, with the grade tail dropped', () => {
    const reading = beadsetReading(componentAt(magnesium.page, 'additive_profile', 'beadset'))
    if (reading.kind !== 'rows') throw new Error('expected rows')
    expect(reading.rows.every((r) => r.label === null)).toBe(true)
    expect(reading.rows.slice(0, 2).map((r) => r.value.display)).toEqual(['Starch (INS 1405)', 'MCCP (INS 460i), cellulose'])
    expect(reading.rows).toHaveLength(9)
  })

  it('says "we checked, there are none" for zero enumerated items', () => {
    const empty = componentsOfKind(magnesium.page, 'beadset').find((h) => h.component.mode === 'enumerated' && h.component.beads.length === 0)
    expect(empty && beadsetReading(empty.component)).toEqual({ kind: 'empty', text: 'we checked, there are none' })
    const fixed = componentAt(magnesium.page, 'dosage', 'beadset')
    expect(beadsetReading({ ...fixed, beads: [] })).toEqual({ kind: 'empty', text: 'no slots in this block' })
  })

  it('draws an unauthored block with no marks', () => {
    const plain = componentAt(legacy.page, 'dosage', 'beadset')
    expect(plain.status_authored).toBe(false)
    expect(beadsetReading(plain)).toMatchObject({ kind: 'rows', marked: false })
  })

  it('prints a refusal and no rows', () => {
    const fixed = componentAt(magnesium.page, 'dosage', 'beadset')
    expect(beadsetReading({ ...fixed, refusal: 'one block cannot hold both' })).toEqual({ kind: 'refused', text: 'one block cannot hold both' })
  })
})

describe('notesVoices', () => {
  const dosage = componentAt(magnesium.page, 'dosage', 'notes')

  it('returns the three voices as they arrive', () => {
    const voices = notesVoices(dosage)
    expect(voices?.finding?.oneLiner).toBe(dosage.finding?.one_liner)
    expect(voices?.finding?.facts).toEqual(dosage.finding?.facts)
    expect(voices?.gaps).toHaveLength(1)
    expect(voices?.context).toHaveLength(3)
  })

  it('reads an absent or empty voice as nothing', () => {
    const voices = notesVoices({ ...dosage, our_gap: [], category_context: undefined })
    expect(voices?.gaps).toBeNull()
    expect(voices?.context).toBeNull()
  })

  it('reads a block with no voice as nothing at all', () => {
    expect(notesVoices({ kind: 'notes', id: 'n', status_authored: true })).toBeNull()
    expect(notesVoices({ kind: 'notes', id: 'n', status_authored: true, finding: { one_liner: '', facts: [] } })).toBeNull()
  })
})

describe('claims', () => {
  const block = componentAt(magnesium.page, 'communication', 'claimcheck')

  it('maps each verdict to its word and status', () => {
    expect(block.claims.map((c) => CLAIM_VERDICT[c.verdict].word)).toEqual([
      'Does not hold up', 'Holds up', 'Does not hold up', 'Does not hold up', 'Could not check',
    ])
    expect(block.claims.map((c) => CLAIM_VERDICT[c.verdict].status)).toEqual(['bad', 'ok', 'bad', 'bad', 'unknown'])
  })

  it('opens the first row only', () => {
    expect(initiallyOpenClaims(block)).toEqual([true, false, false, false, false])
  })
})

describe('repeat', () => {
  const salts = componentAt(magnesium.page, 'form', 'repeat')

  it('reads members as tabs, none as empty, a refusal as refused', () => {
    expect(repeatMode(salts)).toBe('tabs')
    expect(repeatMode({ ...salts, members: [] })).toBe('empty')
    expect(repeatMode({ ...salts, refusal: 'the members do not share a basis' })).toBe('refused')
    expect(salts.members.map((m) => m.label)).toEqual(['Magnesium glycinate', 'Magnesium oxide', 'Magnesium citrate'])
  })

  it('prints the hidden count as it arrives, and nothing when it is zero or refused', () => {
    expect(hiddenNote(salts)).toBeNull()
    expect(hiddenNote({ ...salts, hidden: 2 })).toBe('2 more not shown')
    expect(hiddenNote({ ...salts, hidden: 2, refusal: 'x' })).toBeNull()
  })
})

describe('cost and chain notes', () => {
  it('reads a header-only cost as having no numbers', () => {
    const cost = magnesium.page.cost
    expect(cost && costHasNumbers(cost)).toBe(false)
    const priced: ComponentOf<'cost'> = { kind: 'cost', id: 'c', status_authored: true, header: 'Cost', price: { display: '₹929', num: 929, unit: 'INR', status: 'ok' } }
    expect(costHasNumbers(priced)).toBe(true)
  })

  it('prints the honesty note only when a total was footed', () => {
    expect(chainNote(componentAt(magnesium.page, 'communication', 'chain'))).toBe('We added the steps. The eval did not state whether they agree.')
    expect(chainNote(componentAt(legacy.page, 'communication', 'chain'))).toBeNull()
  })
})

describe('criterionParts', () => {
  it('lifts the meter out and keeps the rest in the order the projector sent', () => {
    const parts = magnesium.page.criteria.map(criterionParts)
    expect(parts.map((p) => p.meter?.level)).toEqual([4, 7, 6, 4, 3, 3])
    expect(parts.map((p) => p.body.map((c) => c.kind))).toEqual([
      ['beadset', 'bands', 'notes'],
      ['beadset', 'repeat', 'notes'],
      ['beadset', 'beadset', 'notes'],
      ['beadset', 'notes'],
      ['gate', 'beadset', 'notes'],
      ['chain', 'claimcheck', 'beadset', 'notes'],
    ])
  })

  it('takes a meter from anywhere and leaves an empty body when the meter is all', () => {
    const [first] = magnesium.page.criteria
    const meterOnly = criterionParts({ ...first, components: first.components.filter((c) => c.kind === 'meter') })
    expect(meterOnly.body).toEqual([])
    const late = criterionParts({ ...first, components: [...first.components].reverse() })
    expect(late.meter?.id).toBe(first.components[0].id)
    expect(late.body.map((c) => c.kind)).toEqual(['notes', 'bands', 'beadset'])
  })
})

describe('pageSections', () => {
  it('orders the page: score line, criteria, adjustments, cost', () => {
    expect(pageSections(magnesium.page).map((s) => s.kind)).toEqual(['score', 'criteria', 'adjustments', 'cost'])
    expect(pageSections(whey.page).map((s) => s.kind)).toEqual(['score', 'criteria'])
  })

  it('prints each adjustment with its sign and points', () => {
    expect(magnesium.page.adjustments.map(adjustmentPoints)).toEqual(['+0.5'])
    expect(adjustmentPoints({ sign: -1, points: 1.5, one_liner: 'x' })).toBe('−1.5')
  })

  it('adds the tag groups when the page carries tags the dictionary knows', () => {
    const page = parseProjectedPage({ ...magnesium.page, tags: ['vegan', 'capsule', 'unknown-slug'], cost: null })
    const dictionary = [
      { slug: 'vegan', label: 'Vegan', group_name: 'diet', description: null, display_priority: 65, applies_to_categories: [] },
      { slug: 'capsule', label: 'Capsule', group_name: 'form', description: null, display_priority: 55, applies_to_categories: [] },
    ]
    const sections = pageSections(page, dictionary)
    expect(sections.map((s) => s.kind)).toEqual(['score', 'tags', 'criteria', 'adjustments'])
    const tags = sections.find((s) => s.kind === 'tags')
    expect(tags?.kind === 'tags' && tags.groups.map((g) => [g.label, g.entries.map((e) => e.label)])).toEqual([
      ['Diet', ['Vegan']],
      ['Format', ['Capsule']],
    ])
  })

  it('draws no tag section when tags are missing, empty, or unknown', () => {
    expect(pageSections(parseProjectedPage({ ...magnesium.page, tags: [] })).map((s) => s.kind)).not.toContain('tags')
    expect(pageSections(parseProjectedPage({ ...magnesium.page, tags: ['vegan'] }), []).map((s) => s.kind)).not.toContain('tags')
  })
})
