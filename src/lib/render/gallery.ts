import type {
  ComponentOf,
  ProjectedComponent,
  ProjectedPage,
  Status,
  UniversalId,
  Value,
} from './contract/projected-page-schema'
import { STATUSES } from './status'
import { componentAt, componentsOfKind, FIXTURES } from './fixtures'
import { isKind, parseProjectedComponent } from './parse'

export type StoryFrame = 'card' | 'wide'

export type ValueVariant = 'badge' | 'row' | 'chip'

export type StoryBody =
  | { kind: 'components'; components: ProjectedComponent[] }
  | { kind: 'heads'; heads: Array<{ universal: UniversalId; meter: ComponentOf<'meter'> }> }
  | { kind: 'values'; variant: ValueVariant; values: Value[] }
  | { kind: 'sentence'; parts: Array<string | Value> }
  | { kind: 'page'; page: ProjectedPage }

export type Story = { name: string; note: string; frame: StoryFrame; body: StoryBody }

export type StoryGroup = { id: string; title: string; stories: Story[] }

const { magnesium, whey, legacy, pure } = FIXTURES

function component<K extends ProjectedComponent['kind']>(kind: K, raw: unknown): ComponentOf<K> {
  const parsed = parseProjectedComponent(raw)
  if (!isKind(kind, parsed)) throw new Error(`story component is ${parsed.kind}, not ${kind}`)
  return parsed
}

function required<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`fixture has no ${what}`)
  return value
}

const one = (c: ProjectedComponent): StoryBody => ({ kind: 'components', components: [c] })

const story = (name: string, note: string, body: StoryBody, frame: StoryFrame = 'card'): Story => ({ name, note, frame, body })

const meterAt = (level: number): ComponentOf<'meter'> =>
  component('meter', { kind: 'meter', id: `meter-${level}`, status_authored: true, level, assessed: true, reference: null })

const METER: StoryGroup = {
  id: 'meter',
  title: 'Meter',
  stories: [
    story('From Fixture', 'The dosage meter from a real three-salt magnesium page.', one(componentAt(magnesium.page, 'dosage', 'meter'))),
    story('Six Criteria', 'The six criteria of that page, the wheel beside each question.', {
      kind: 'heads',
      heads: componentsOfKind(magnesium.page, 'meter').map(({ universal, component: meter }) => ({ universal, meter })),
    }),
    story('Across The Scale', 'Every whole level, then two half steps.', {
      kind: 'components',
      components: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 4.5, 8.5].map(meterAt),
    }),
    story(
      'Not Assessed',
      'Nobody scored this criterion. One grey word and no roll.',
      one(component('meter', { kind: 'meter', id: 'meter', status_authored: true, level: null, assessed: false, reference: null })),
    ),
    story(
      'Refused',
      'A refusal replaces the wheel.',
      one(
        component('meter', {
          kind: 'meter', id: 'meter', status_authored: true, level: null, assessed: false, reference: null,
          refusal: 'The pack was re-authored after this eval ran, so the level cannot be placed on the new scale.',
        }),
      ),
    ),
  ],
}

const BEADSET: StoryGroup = {
  id: 'beadset',
  title: 'Beadset',
  stories: [
    story('Fixed', 'Fixed slots the layout named, filled by the eval. From a real magnesium page.', one(componentAt(magnesium.page, 'dosage', 'beadset'))),
    story('Enumerated', 'Items the eval listed. The value names the item, so no label line prints.', one(componentAt(magnesium.page, 'additive_profile', 'beadset'))),
    story(
      'Enumerated Empty',
      'Zero items in enumerated mode reads as "we checked, there are none".',
      one(
        required(
          componentsOfKind(magnesium.page, 'beadset').find((h) => h.component.mode === 'enumerated' && h.component.beads.length === 0),
          'empty enumerated beadset',
        ).component,
      ),
    ),
    story(
      'Absences',
      'Every kind of nothing on one list.',
      one(
        component('beadset', {
          kind: 'beadset', id: 'x', status_authored: true, header: 'Shilajit on the pack', mode: 'fixed',
          beads: [
            { label: 'Fulvic acid content', value: { display: 'Not stated on the pack', num: null, unit: null, status: 'withheld' } },
            { label: 'Heavy metal report', value: { display: 'No batch report in our record', num: null, unit: null, status: 'unknown' } },
            { label: 'Form', value: { display: 'Purified resin', num: null, unit: null, status: 'ok' } },
          ],
        }),
      ),
    ),
    story('Uncolored', 'A block the projector marked status_authored: false. No badge, one footnote.', one(componentAt(legacy.page, 'dosage', 'beadset'))),
    story(
      'Whole Page Wide',
      'Every beadset on one page, in page order, at the full column width.',
      { kind: 'components', components: componentsOfKind(magnesium.page, 'beadset').map((h) => h.component) },
      'wide',
    ),
    story(
      'Refused',
      'A refusal under the header and no rows.',
      one(
        component('beadset', {
          kind: 'beadset', id: 'x', status_authored: true, header: 'Magnesium per serving and per day', mode: 'fixed', beads: [],
          refusal: 'The label gives the amount per capsule and the listing gives it per day on a different basis, so one block cannot hold both.',
        }),
      ),
    ),
  ],
}

const BANDS: StoryGroup = {
  id: 'bands',
  title: 'Bands',
  stories: [
    story('Magnesium Over', 'A real magnesium product at 440 mg a day against five marks.', one(componentAt(magnesium.page, 'dosage', 'bands'))),
    story('Whey Within', 'A whey scoop inside the trial range.', one(componentAt(whey.page, 'dosage', 'bands'))),
    story('No Pin', 'The marks draw. The product had no readable amount, so the pin line says so.', one(componentAt(legacy.page, 'dosage', 'bands'))),
    story(
      'Log Axis',
      'A log axis for figures that span orders of magnitude.',
      one(
        component('bands', {
          kind: 'bands', id: 'cfu', status_authored: true, header: 'Live cultures per serving', unit: 'CFU', basis: 'at manufacture', mode: 'log',
          marks: [
            { label: 'Low end of trials', polarity: 'at_least', num: 1e9, unit: 'CFU', source: 'Pooled probiotic trials, 1 to 10 billion CFU a day', population: null, outcome: null },
            { label: 'High end of trials', polarity: 'at_most', num: 1e10, unit: 'CFU', source: 'Pooled probiotic trials, 1 to 10 billion CFU a day', population: null, outcome: null },
          ],
          pin: { display: '5 billion CFU at manufacture', num: 5e9, unit: 'CFU', status: 'ok' },
          over: [],
        }),
      ),
    ),
    story(
      'Refused',
      'Nothing to draw, so the refusal prints.',
      one(
        component('bands', {
          kind: 'bands', id: 'x', status_authored: true, header: 'Daily elemental magnesium', unit: 'mg', basis: 'elemental', mode: 'linear',
          marks: [], pin: null, over: [],
          refusal: 'The label gives the amount per capsule and the listing gives it per day on a different basis, so one line cannot hold both.',
        }),
      ),
    ),
  ],
}

const scoop = component('split', {
  kind: 'split', id: 'scoop', status_authored: true, header: 'What a 30 g scoop is made of',
  whole: { display: '30 g a scoop', num: 30, unit: 'g', status: 'ok' },
  parts: [
    { display: 'Protein 24 g', num: 24, unit: 'g', status: 'ok' },
    { display: 'Carbohydrate 1.5 g', num: 1.5, unit: 'g', status: 'ok' },
    { display: 'Fat 1.9 g', num: 1.9, unit: 'g', status: 'ok' },
  ],
  remainder: { display: '2.6 g the label does not account for', num: 2.6, unit: 'g', status: 'unknown' },
  lead: null,
  caveat: null,
})

const SPLIT: StoryGroup = {
  id: 'split',
  title: 'Split',
  stories: [
    story('Whey Scoop', 'A whey scoop. Example numbers: no stored eval carries a split yet.', one(scoop)),
    story(
      'Proprietary Blend',
      'The maker states the whole and withholds the parts.',
      one(
        component('split', {
          ...scoop, id: 'blend', header: 'What the 1200 mg blend is made of',
          whole: { display: '1200 mg blend', num: 1200, unit: 'mg', status: 'withheld' },
          parts: [],
          remainder: { display: '1200 mg the maker did not break down', num: 1200, unit: 'mg', status: 'withheld' },
        }),
      ),
    ),
    story(
      'No Whole',
      'The label states no total, so there is nothing to divide by.',
      one(component('split', { ...scoop, id: 'nowhole', whole: null, parts: [], remainder: null, refusal: 'the label does not state a total for the scoop' })),
    ),
    story(
      'Eight Parts',
      'Seven house fills, then the ramp starts again under a stripe.',
      one(
        component('split', {
          kind: 'split', id: 'eight', status_authored: true, header: 'What a 100 g serving is made of',
          whole: { display: '100 g a serving', num: 100, unit: 'g', status: 'ok' },
          parts: [
            { display: 'Protein 30 g', num: 30, unit: 'g', status: 'ok' },
            { display: 'Carbohydrate 20 g', num: 20, unit: 'g', status: 'ok' },
            { display: 'Fat 12 g', num: 12, unit: 'g', status: 'ok' },
            { display: 'Fibre 10 g', num: 10, unit: 'g', status: 'ok' },
            { display: 'Creatine 8 g', num: 8, unit: 'g', status: 'ok' },
            { display: 'Electrolytes 6 g', num: 6, unit: 'g', status: 'ok' },
            { display: 'Flavour 5 g', num: 5, unit: 'g', status: 'ok' },
            { display: 'Sweetener 4 g', num: 4, unit: 'g', status: 'ok' },
          ],
          remainder: { display: '5 g the label does not account for', num: 5, unit: 'g', status: 'unknown' },
          lead: null,
          caveat: null,
        }),
      ),
    ),
  ],
}

const footed = componentAt(magnesium.page, 'communication', 'chain')

const CHAIN: StoryGroup = {
  id: 'chain',
  title: 'Chain',
  stories: [
    story('Reconciles', 'Three salts footed to exactly the declared 440 mg. A real product.', one(footed)),
    story(
      'Falls Short',
      'The same chain where the steps fall short of the declared figure. Example numbers.',
      one(
        component('chain', {
          ...footed, id: 'chain_short',
          total: { display: '396 mg', num: 396, unit: 'mg', status: 'warn' },
          delta: { display: '44 mg short of the label', num: -44, unit: 'mg', status: 'bad' },
        }),
      ),
    ),
    story('Refused', 'No steps on record. From a real legacy eval.', one(componentAt(legacy.page, 'communication', 'chain'))),
  ],
}

const failed = componentAt(magnesium.page, 'safety_interactions', 'gate')

const GATE: StoryGroup = {
  id: 'gate',
  title: 'Gate',
  stories: [
    story('Failed', 'A real product over the Indian upper limit.', one(failed)),
    story(
      'Passed',
      'The same rule, met. Example outcome.',
      one(component('gate', { ...failed, id: 'ul_gate_pass', outcome: { display: '200 mg against a 350 mg limit', num: 200, unit: 'mg', status: 'ok' } })),
    ),
    story(
      'Warned',
      'Close to the limit. Example outcome.',
      one(component('gate', { ...failed, id: 'ul_gate_warn', outcome: { display: '340 mg against a 350 mg limit', num: 340, unit: 'mg', status: 'warn' } })),
    ),
    story('Unchecked', 'The eval did not check this rule for this product. From a real legacy eval.', one(componentAt(legacy.page, 'safety_interactions', 'gate'))),
  ],
}

const CLAIMCHECK: StoryGroup = {
  id: 'claimcheck',
  title: 'Claimcheck',
  stories: [
    story('Magnesium', 'Five claims from a real magnesium pack, three verdicts.', one(componentAt(magnesium.page, 'communication', 'claimcheck'))),
    story('Whey', "A whey pack's claims.", one(componentAt(whey.page, 'communication', 'claimcheck'))),
    story(
      'No Claims',
      'Zero claims is a complete answer.',
      one(
        componentsOfKind(magnesium.page, 'claimcheck').find((h) => h.component.claims.length === 0)?.component ??
          component('claimcheck', { kind: 'claimcheck', id: 'x', status_authored: true, header: 'What the pack promises', claims: [] }),
      ),
    ),
    story(
      'Refused',
      'A refusal under the header.',
      one(
        component('claimcheck', {
          kind: 'claimcheck', id: 'x', status_authored: true, header: 'What the pack promises', claims: [],
          refusal: 'The listing copy was not captured for this product.',
        }),
      ),
    ),
  ],
}

type Member = ComponentOf<'repeat'>['members'][number]

const RDA_MARKS = [
  { label: 'the RDA', polarity: 'at_least', num: 100, unit: '% RDA', source: 'ICMR-NIN 2020 recommended dietary allowances for adults', population: null, outcome: null },
]

const vitamin = (key: string, label: string, display: string, num: number | null, status: Status): Member => ({
  key,
  label,
  value: { display, num, unit: '% RDA', status },
  child: component('bands', {
    kind: 'bands', id: `${key}_rda`, status_authored: true, header: label, unit: '% RDA', basis: 'per day', mode: 'linear',
    marks: RDA_MARKS,
    pin: num === null ? null : { display, num, unit: '% RDA', status },
    over: [],
    ...(num === null ? { refusal: 'the label does not say' } : {}),
  }),
})

const chainOf = (key: string, label: string, sum: string, sumNum: number, declared: string, delta: string, deltaNum: number, status: Status): Member => ({
  key,
  label,
  value: { display: sum, num: sumNum, unit: 'mg', status },
  child: component('chain', {
    kind: 'chain', id: `${key}_chain`, status_authored: true, header: label, unit: 'mg', basis: 'elemental',
    start: { display: `${label} salt weight`, num: sumNum * 4, unit: 'mg', status: 'ok' },
    rows: [{ label: 'From the salt', factor: 0.25, value: { display: `${label} × 25%`, num: sumNum, unit: 'mg', status } }],
    declared: { display: declared, num: sumNum - deltaNum, unit: 'mg', status: 'ok' },
    total: { display: sum, num: sumNum, unit: 'mg', status },
    delta: { display: delta, num: deltaNum, unit: 'mg', status },
  }),
})

const salts = componentAt(magnesium.page, 'form', 'repeat')

const mixed = component('repeat', {
  kind: 'repeat', id: 'mixed', status_authored: true, header: 'Each active in this product', list: null, hidden: 0,
  members: [
    required(salts.members[0], 'first salt member'),
    chainOf('oxi', 'Magnesium oxide', '153 mg', 153, '160 mg declared', '7 mg short', -7, 'warn'),
    vitamin('b6', 'Vitamin B6', '200% RDA', 200, 'warn'),
  ],
})

const REPEAT: StoryGroup = {
  id: 'repeat',
  title: 'Repeat',
  stories: [
    story('Three Salts', 'Three salts of a real magnesium product. One panel at a time on a phone.', one(salts)),
    story('Three Salts Wide', 'The same three salts at the full column width: one row of panels.', one(salts), 'wide'),
    story('One Salt', 'One salt. From a real product.', one(componentAt(pure.page, 'form', 'repeat'))),
    story(
      'Vitamins',
      'A B-complex: one bands panel per vitamin. Example numbers.',
      one(
        component('repeat', {
          kind: 'repeat', id: 'vitamins', status_authored: true, header: 'Each vitamin against its own RDA', list: null, hidden: 0,
          members: [
            vitamin('b1', 'B1 thiamine', '150% RDA', 150, 'ok'),
            vitamin('b6', 'B6 pyridoxine', '200% RDA', 200, 'warn'),
            vitamin('b9', 'B9 folate', '100% RDA', 100, 'ok'),
            vitamin('b12', 'B12', 'not declared', null, 'unknown'),
          ],
        }),
      ),
    ),
    story('With Hidden', 'The projector left members out past the layout cap. Example count.', one(component('repeat', { ...salts, hidden: 2 }))),
    story(
      'Empty',
      'Zero members reads as "we checked, there are none".',
      one(component('repeat', { kind: 'repeat', id: 'x', status_authored: true, header: 'Each salt in this product', list: null, members: [], hidden: 0 })),
    ),
    story(
      'Three Chains',
      'Three chains, one per salt: each panel leads with its own sum against the label. Example numbers.',
      one(
        component('repeat', {
          kind: 'repeat', id: 'chains', status_authored: true, header: 'Each salt against its declared figure', list: null, hidden: 0,
          members: [
            chainOf('gly', 'Glycinate', '265 mg', 265, '265 mg declared', '0 mg', 0, 'ok'),
            chainOf('oxi', 'Oxide', '153 mg', 153, '160 mg declared', '7 mg short', -7, 'warn'),
            chainOf('cit', 'Citrate', '22 mg', 22, '40 mg declared', '18 mg short', -18, 'bad'),
          ],
        }),
      ),
    ),
    story('Mixed Kinds', 'A facts panel, a chain and a bands in one repeat. Example numbers.', one(mixed)),
    story('Mixed Kinds Wide', 'The same mix at the full column width: three panels side by side.', one(mixed), 'wide'),
  ],
}

const dosageNotes = componentAt(magnesium.page, 'dosage', 'notes')

const NOTES: StoryGroup = {
  id: 'notes',
  title: 'Notes',
  stories: [
    story('Three Voices', 'All three voices, from the dosage criterion of a real magnesium page.', one(dosageNotes)),
    story(
      'Finding And Context',
      'A criterion where the eval recorded no gap. The middle voice is absent, not empty.',
      one(
        componentsOfKind(magnesium.page, 'notes').find((h) => !h.component.our_gap || h.component.our_gap.length === 0)?.component ??
          component('notes', { ...dosageNotes, our_gap: undefined }),
      ),
    ),
    story(
      'Finding Only',
      'The finding alone. A meter and this note make a complete criterion.',
      one(component('notes', { ...dosageNotes, our_gap: undefined, category_context: undefined })),
    ),
    story(
      'Whole Page Wide',
      'Every notes block on the page, in page order, at the full column width.',
      { kind: 'components', components: componentsOfKind(magnesium.page, 'notes').map((h) => h.component) },
      'wide',
    ),
    story(
      'Refused',
      'A refusal instead of the voices.',
      one(component('notes', { kind: 'notes', id: 'n', status_authored: true, refusal: 'The eval wrote no prose for this criterion.' })),
    ),
  ],
}

const fullCost = component('cost', {
  kind: 'cost', id: 'cost', status_authored: true, header: 'Cost',
  price: { display: '₹929', num: 929, unit: 'INR', status: 'ok' },
  servings: { display: '60 capsules', num: 60, unit: 'capsule', status: 'ok' },
  as_directed: {
    per_day: { display: '1 capsule a day', num: 1, unit: 'capsule', status: 'ok' },
    days: { display: '60 days', num: 60, unit: 'day', status: 'ok' },
  },
  note: 'One capsule a day, so the pack lasts as long as it holds servings.',
})

const COST: StoryGroup = {
  id: 'cost',
  title: 'Cost',
  stories: [
    story('With Numbers', 'The cost ticket for an ashwagandha pack. A proposed shape the projector does not emit yet.', one(fullCost)),
    story(
      'Larger Pack',
      'A bigger pack, so the days bar has a second example.',
      one(
        component('cost', {
          ...fullCost, id: 'cost-large',
          price: { display: '₹1,234', num: 1234, unit: 'INR', status: 'ok' },
          servings: { display: '120 capsules', num: 120, unit: 'capsule', status: 'ok' },
          as_directed: {
            per_day: { display: '1 capsule a day', num: 1, unit: 'capsule', status: 'ok' },
            days: { display: '120 days', num: 120, unit: 'day', status: 'ok' },
          },
          note: 'Twice the capsules, so the pack lasts twice as long.',
        }),
      ),
    ),
    story('Header Only', 'What the projector sends today: a header, no numbers.', one(required(magnesium.page.cost ?? undefined, 'page cost'))),
    story(
      'Refused',
      'A refusal in place of the sentence.',
      one(
        component('cost', {
          kind: 'cost', id: 'cost', status_authored: true, header: 'Cost per 100 mg elemental magnesium',
          refusal: 'no price on record for this listing',
        }),
      ),
    ),
  ],
}

export const VALUE_SAMPLE: Record<Status, Value> = {
  ok: { display: '1200 mg', num: 1200, unit: 'mg', status: 'ok' },
  warn: { display: '100% of the adult male RDA', num: 100, unit: '%', status: 'warn' },
  bad: { display: '440 mg a day', num: 440, unit: 'mg', status: 'bad' },
  unknown: { display: 'Directions not in our record', num: null, unit: null, status: 'unknown' },
  withheld: { display: 'Fulvic acid content not stated', num: null, unit: null, status: 'withheld' },
}

const samples = STATUSES.map((s) => VALUE_SAMPLE[s])

const VALUE: StoryGroup = {
  id: 'value',
  title: 'Value',
  stories: [
    story('Badges', 'The five status marks, each with its word.', { kind: 'values', variant: 'badge', values: samples }),
    story('Row Statement', 'The row statement: the phrase in the page ink, numbers in the UI voice.', { kind: 'values', variant: 'row', values: samples }),
    story('Inline', 'Bare text with the glyph and the word, inside a sentence.', {
      kind: 'sentence',
      parts: [
        'One serving gives ',
        VALUE_SAMPLE.bad,
        ' against a ',
        { display: '350 mg limit', num: 350, unit: 'mg', status: 'ok' },
        ', and the directions are ',
        VALUE_SAMPLE.unknown,
        '.',
      ],
    }),
    story('Chips', 'The pill, for the few places a value stands alone. Five states.', { kind: 'values', variant: 'chip', values: samples }),
  ],
}

const PAGE: StoryGroup = {
  id: 'page',
  title: 'Page',
  stories: [
    story('Magnesium Phone', 'A whole projected page on a phone: a real three-salt magnesium product.', { kind: 'page', page: magnesium.page }),
    story('Magnesium Wide', 'The same page at the full column width.', { kind: 'page', page: magnesium.page }, 'wide'),
    story('Whey Phone', 'A whey protein page, a different category with different bricks.', { kind: 'page', page: whey.page }),
  ],
}

export const GALLERY: StoryGroup[] = [BANDS, BEADSET, CHAIN, CLAIMCHECK, COST, GATE, METER, NOTES, PAGE, REPEAT, SPLIT, VALUE]

export function storyGroup(id: string | undefined): StoryGroup | null {
  return GALLERY.find((g) => g.id === id) ?? null
}
