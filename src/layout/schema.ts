import { z } from 'zod'
export const UNIVERSALS = [
  'dosage', 'form', 'formulation_cofactors', 'additive_profile',
  'safety_interactions', 'communication',
] as const
export type UniversalId = (typeof UNIVERSALS)[number]

const STATUS = z.enum(['ok', 'warn', 'bad', 'unknown', 'withheld'])

export const ValueSchema = z.object({
  display: z.string().min(1),
  num: z.number().finite().nullable(),
  unit: z.string().nullable(),
  status: STATUS,
  emphasis: z.enum(['lead', 'muted']).optional(),
})

const base = { id: z.string().min(1), status_authored: z.boolean(), refusal: z.string().min(1).optional() }

const MeterP = z.object({
  ...base,
  kind: z.literal('meter'),
  level: z.number().multipleOf(0.5).min(1).max(10).nullable(),
  assessed: z.boolean(),
  reference: z.null().or(z.object({
    low: z.number(), median: z.number(), high: z.number(),
    n: z.number().int().positive(), as_of: z.string(), caption: z.string().min(1),
  })),
})

const BeadsetP = z.object({
  ...base,
  kind: z.literal('beadset'),
  header: z.string().min(1),
  mode: z.enum(['fixed', 'enumerated']),
  beads: z.array(z.object({ label: z.string().min(1), value: ValueSchema })),
})

const NotesP = z.object({
  ...base,
  kind: z.literal('notes'),
  finding: z.object({ one_liner: z.string(), facts: z.array(z.string()) }).optional(),
  our_gap: z.array(z.object({ missing: z.string().min(1), impact: z.string().min(1) })).optional(),
  category_context: z.array(z.string().min(1)).optional(),
  evidence: z.array(z.object({
    key: z.string().min(1),
    studied: z.string().min(1),
    population: z.string().nullable(),
    outcome: z.string().nullable(),
    match: z.enum(['matches', 'partial', 'differs', 'cannot_check']),
    note: z.string().min(1),
    source: z.string().nullable(),
  })).optional(),
})

const SplitP = z.object({
  ...base,
  kind: z.literal('split'),
  header: z.string().min(1),
  whole: ValueSchema.nullable(),
  parts: z.array(ValueSchema),
  remainder: ValueSchema.nullable(),
  lead: ValueSchema.nullable().default(null),
  caveat: z.string().min(1).nullable().default(null),
})

const BandsP = z.object({
  ...base,
  kind: z.literal('bands'),
  header: z.string().min(1),
  unit: z.string().min(1),
  basis: z.string().min(1),
  mode: z.enum(['linear', 'log', 'ordinal']),
  marks: z.array(z.object({
    label: z.string().min(1),
    polarity: z.enum(['at_least', 'at_most']),
    num: z.number().finite().nullable(),
    unit: z.string().nullable(),
    source: z.string().nullable(),
    population: z.string().nullable().default(null),
    outcome: z.string().nullable().default(null),
  })),
  pin: ValueSchema.nullable(),
  over: z.array(z.object({
    label: z.string().min(1),
    num: z.number().finite(),
    unit: z.string().nullable(),
    source: z.string().nullable(),
  })).default([]),
})

const ChainP = z.object({
  ...base,
  kind: z.literal('chain'),
  header: z.string().min(1),
  unit: z.string().min(1),
  basis: z.string().min(1),
  start: ValueSchema.nullable(),
  rows: z.array(z.object({
    label: z.string().min(1),
    factor: z.number().finite().nullable(),
    value: ValueSchema,
  })).default([]),
  declared: ValueSchema.nullable(),
  total: ValueSchema.nullable().default(null),
  delta: ValueSchema.nullable().default(null),
})

const ClaimcheckP = z.object({
  ...base,
  kind: z.literal('claimcheck'),
  header: z.string().min(1),
  claims: z.array(z.object({
    quote: z.string().min(1),
    verdict: z.enum(['supported', 'unsupported', 'cannot_check']),
    note: z.string().min(1),
    source: z.string().nullable(),
  })).default([]),
})

const GateP = z.object({
  ...base,
  kind: z.literal('gate'),
  rule: z.string().min(1),
  threshold: z.number().finite(),
  unit: z.string().min(1),
  source: z.string().min(1),
  outcome: ValueSchema.nullable(),
})

const CostWayP = z.object({
  goal: z.string().min(1).optional(),
  per_day: ValueSchema,
  days: ValueSchema,
})

const CostP = z.object({
  ...base,
  kind: z.literal('cost'),
  header: z.string().min(1),
  unit_label: z.string().min(1).optional(),
  price: ValueSchema.optional(),
  servings: ValueSchema.optional(),
  as_directed: CostWayP.optional(),
  note: z.string().min(1).optional(),
})

const RepeatP = z.object({
  ...base,
  kind: z.literal('repeat'),
  header: z.string().min(1),
  list: ValueSchema.nullable().default(null),
  members: z.array(z.object({
    key: z.string().min(1),
    label: z.string().min(1),
    value: ValueSchema,
    child: z.discriminatedUnion('kind', [BeadsetP, BandsP, ChainP]),
  })).default([]),
  hidden: z.number().int().nonnegative().default(0),
})

const AnswerP = z.object({
  ...base,
  kind: z.literal('answer'),
  lines: z.array(z.object({
    role: z.enum(['amount', 'count', 'per_day', 'share', 'frequency', 'course', 'form', 'directions', 'days']),
    ask: z.string().min(1),
    value: ValueSchema,
  })).min(1),
  why: z.object({ ask: z.string().min(1), say: z.string().min(1) }).nullable().default(null),
})

export const ProjectedComponentSchema = z.discriminatedUnion('kind', [
  MeterP, BeadsetP, NotesP, SplitP, BandsP,
  ChainP, ClaimcheckP, GateP, RepeatP, CostP,
])

export const ProjectedPageSchema = z.object({
  tags: z.array(z.string().min(1)).optional(),
  category: z.string().min(1),
  pack_file: z.string().nullable(),
  layout_id: z.string().min(1),
  score_one_liner: z.string(),
  criteria: z.array(z.object({
    universal: z.enum(UNIVERSALS),
    weight: z.number().min(0).max(1),
    level: z.number().multipleOf(0.5).min(0).max(10),
    components: z.array(ProjectedComponentSchema).min(1),
  })).length(6),
  adjustments: z.array(z.object({
    sign: z.union([z.literal(1), z.literal(-1)]),
    points: z.number().positive().max(2),
    one_liner: z.string().min(1),
  })),
  cost: CostP.nullable(),
  answer: AnswerP.nullable().default(null),
  review: z.object({
    state: z.enum(['final', 'pending']),
    note: z.string().nullable().default(null),
  }).nullable().default(null),
  action: z.object({ kind: z.literal('copy_question'), text: z.string().min(1) }).nullable().default(null),
}).superRefine((p, ctx) => {
  const checkComponent = (c: z.infer<typeof ProjectedComponentSchema>, where: string): void => {
    const add = (m: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${where}: ${m}` })
    if (c.kind === 'meter') {
      if (c.assessed && c.level === null) add('meter says assessed and carries no level')
      if (!c.assessed && c.level !== null) add(`meter says not assessed and carries level ${c.level}`)
    }
    if (c.kind === 'split' && !c.refusal) {
      if (c.whole === null || c.whole.num === null) add('split has no refusal and no sized whole to divide by')
      for (const part of c.parts) {
        if (part.num === null) add(`split part "${part.display}" has no num, so it cannot be sized`)
      }
    }
    if (c.kind === 'bands' && !c.refusal) {
      if (!c.marks.some(m => m.num !== null)) add('bands has no refusal and no mark with a number')
      if (c.pin && c.pin.num === null) add('bands has a pin with no num, so it cannot be placed')
    }
    if (c.kind === 'bands' && c.over.length > 0) {
      if (!c.pin || c.pin.num === null) add('bands names passed limits and has no placed pin')
      else if (c.pin.status !== 'warn' && c.pin.status !== 'bad') add(`bands names passed limits under a pin the eval stamped "${c.pin.status}"`)
    }
    if (c.kind === 'repeat') {
      for (const m of c.members) checkComponent(m.child, `${where} > ${m.label}`)
    }
    if (c.kind === 'chain' && c.refusal && c.total !== null) {
      add('chain carries both a refusal and a footed total')
    }
    if (c.kind === 'gate' && !c.refusal && c.outcome === null) {
      add('gate has no refusal and no outcome, so it draws nothing')
    }
  }
  for (const c of p.criteria) for (const comp of c.components) checkComponent(comp, `${c.universal}/${comp.id}`)
  if (p.cost) checkComponent(p.cost, 'page.cost')
  if (p.answer) {
    for (const line of p.answer.lines) {
      if (line.role === 'days' && line.value.num === null) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'page.answer: the days line carries no number' })
      }
    }
  }
  p.criteria.forEach((c, i) => {
    if (c.universal !== UNIVERSALS[i]) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message:
        `criteria[${i}] is "${c.universal}" and the fixed order expects "${UNIVERSALS[i]}"` })
    }
    if (c.components[0]?.kind !== 'meter') {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message:
        `criteria[${i}] (${c.universal}) does not open with a meter` })
    }
  })
})

export type ProjectedPageValidated = z.infer<typeof ProjectedPageSchema>
export type Status = z.infer<typeof ValueSchema>['status']
export type Value = z.infer<typeof ValueSchema>
export type ProjectedPage = z.infer<typeof ProjectedPageSchema>
export type ProjectedComponent = z.infer<typeof ProjectedComponentSchema>
export type ProjectedCriterion = ProjectedPage['criteria'][number]
export type ComponentOf<K extends ProjectedComponent['kind']> =
  Extract<ProjectedComponent, { kind: K }>

export function assertProjectedPage(page: unknown): void {
  const r = ProjectedPageSchema.safeParse(page)
  if (!r.success) {
    throw new Error('projected page failed its own contract: '
      + r.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; '))
  }
}
