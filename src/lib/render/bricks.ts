import type {
  ComponentOf,
  ProjectedComponent,
  ProjectedCriterion,
  ProjectedPage,
  Status,
  Value,
} from './contract/projected-page-schema'
import { groupForFullView, type TagDictEntry, type TagGroup } from './tags'

const GRADE_TAIL = /\s+[—–-]\s+(?:graded\s+)?[A-Z][A-Z ]{2,}\s*$/

export function withoutGradeTail(display: string): string {
  return display.replace(GRADE_TAIL, '')
}

export type BeadRow = { label: string | null; value: Value }

export type BeadsetReading =
  | { kind: 'refused'; text: string }
  | { kind: 'empty'; text: string }
  | { kind: 'rows'; rows: BeadRow[]; marked: boolean }

export function beadsetReading(c: ComponentOf<'beadset'>): BeadsetReading {
  if (c.refusal) return { kind: 'refused', text: c.refusal }
  const enumerated = c.mode === 'enumerated'
  if (c.beads.length === 0) {
    return { kind: 'empty', text: enumerated ? 'we checked, there are none' : 'no slots in this block' }
  }
  return {
    kind: 'rows',
    marked: c.status_authored !== false,
    rows: c.beads.map((b) =>
      enumerated
        ? { label: null, value: { ...b.value, display: withoutGradeTail(b.value.display) } }
        : { label: b.label, value: b.value },
    ),
  }
}

export const UNCOLORED_NOTE = 'No status was authored for these values. They are shown plain.'

export type NotesVoices = {
  finding: { oneLiner: string | null; facts: string[] } | null
  gaps: Array<{ missing: string; impact: string }> | null
  context: string[] | null
}

export function notesVoices(c: ComponentOf<'notes'>): NotesVoices | null {
  const finding =
    c.finding && (c.finding.one_liner || c.finding.facts.length > 0)
      ? { oneLiner: c.finding.one_liner || null, facts: c.finding.facts }
      : null
  const gaps = c.our_gap && c.our_gap.length > 0 ? c.our_gap : null
  const context = c.category_context && c.category_context.length > 0 ? c.category_context : null
  if (!finding && !gaps && !context) return null
  return { finding, gaps, context }
}

type Verdict = ComponentOf<'claimcheck'>['claims'][number]['verdict']

export const CLAIM_VERDICT: Record<Verdict, { word: string; status: Status }> = {
  supported: { word: 'Holds up', status: 'ok' },
  unsupported: { word: 'Does not hold up', status: 'bad' },
  cannot_check: { word: 'Could not check', status: 'unknown' },
}

export const NO_CLAIMS = 'this label promises nothing we can check'

export function initiallyOpenClaims(c: ComponentOf<'claimcheck'>): boolean[] {
  return c.claims.map((_, i) => i === 0)
}

export const NO_MEMBERS = 'we checked, there are none'

export function repeatMode(c: ComponentOf<'repeat'>): 'refused' | 'empty' | 'tabs' {
  if (c.refusal) return 'refused'
  return c.members.length === 0 ? 'empty' : 'tabs'
}

export function hiddenNote(c: ComponentOf<'repeat'>): string | null {
  return !c.refusal && c.hidden > 0 ? `${c.hidden} more not shown` : null
}

export const COST_EMPTY = 'the price and servings are not in this record yet'

export function costHasNumbers(c: ComponentOf<'cost'>): boolean {
  return Boolean(c.price || c.servings || c.as_directed)
}

export function chainNote(c: ComponentOf<'chain'>): string | null {
  return c.total ? 'We added the steps. The eval did not state whether they agree.' : null
}

export type CriterionParts = { meter: ComponentOf<'meter'> | null; body: ProjectedComponent[] }

export function criterionParts(criterion: ProjectedCriterion): CriterionParts {
  const meter = criterion.components.find((c): c is ComponentOf<'meter'> => c.kind === 'meter') ?? null
  return { meter, body: criterion.components.filter((c) => c.kind !== 'meter') }
}

export function brickKey(component: ProjectedComponent, index: number): string {
  return `${component.kind}-${component.id || index}`
}

type Adjustment = ProjectedPage['adjustments'][number]

export function adjustmentPoints(a: Adjustment): string {
  return `${a.sign > 0 ? '+' : '−'}${a.points}`
}

export type PageSection =
  | { kind: 'score'; text: string }
  | { kind: 'tags'; groups: TagGroup[] }
  | { kind: 'criteria'; criteria: ProjectedCriterion[] }
  | { kind: 'adjustments'; adjustments: Adjustment[] }
  | { kind: 'cost'; cost: ComponentOf<'cost'> }

export function pageSections(page: ProjectedPage, dictionary: TagDictEntry[] = []): PageSection[] {
  const groups = page.tags && page.tags.length > 0 ? groupForFullView(page.tags, dictionary) : []
  const sections: Array<PageSection | null> = [
    page.score_one_liner ? { kind: 'score', text: page.score_one_liner } : null,
    groups.length > 0 ? { kind: 'tags', groups } : null,
    { kind: 'criteria', criteria: page.criteria },
    page.adjustments.length > 0 ? { kind: 'adjustments', adjustments: page.adjustments } : null,
    page.cost ? { kind: 'cost', cost: page.cost } : null,
  ]
  return sections.filter((s): s is PageSection => s !== null)
}
