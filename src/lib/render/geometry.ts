import type { ComponentOf, Status, Value } from './contract/projected-page-schema'

export type FillToken = 'brand' | 'brand-light' | 'score-green' | 'gold' | 'score-orange' | 'ink-soft' | 'brand-lighter'

export type Fill = { token: FillToken; ink: boolean; striped: boolean }

const FILLS: ReadonlyArray<{ token: FillToken; ink: boolean }> = [
  { token: 'brand', ink: false },
  { token: 'brand-light', ink: false },
  { token: 'score-green', ink: false },
  { token: 'gold', ink: true },
  { token: 'score-orange', ink: false },
  { token: 'ink-soft', ink: false },
  { token: 'brand-lighter', ink: true },
]

export function fillAt(index: number): Fill {
  const fill = FILLS[index % FILLS.length]
  return { token: fill.token, ink: fill.ink, striped: index >= FILLS.length }
}

const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high)

export type Hatch = 'gap' | 'held'

export const SPLIT_LABEL_MIN_SHARE = 42
export const SPLIT_LABEL_MAX_CHARS = 22

export type SplitBar = {
  segments: Array<{ share: number; fill: Fill; label: string | null }>
  remainder: { share: number; hatch: Hatch } | null
}

export function splitBar(c: ComponentOf<'split'>): SplitBar | null {
  if (c.refusal || !c.whole) return null
  const whole = c.whole.num ?? 0
  const share = (v: Value): number => (v.num !== null && whole > 0 ? (v.num / whole) * 100 : 0)
  return {
    segments: c.parts.map((part, i) => {
      const s = share(part)
      const labelled = s >= SPLIT_LABEL_MIN_SHARE && part.display.length <= SPLIT_LABEL_MAX_CHARS
      return { share: s, fill: fillAt(i), label: labelled ? part.display : null }
    }),
    remainder: c.remainder
      ? { share: share(c.remainder), hatch: c.remainder.status === 'withheld' ? 'held' : 'gap' }
      : null,
  }
}

export const CHAIN_LABEL_MIN_SHARE = 22

export type ChainWorking = {
  drawn: boolean
  segments: Array<{ row: number; share: number; fill: Fill; label: string | null }>
  rest: number
}

export function chainWorking(c: ComponentOf<'chain'>): ChainWorking {
  const whole = c.start?.num ?? 0
  const share = (v: Value): number => (v.num !== null && whole > 0 ? clamp((v.num / whole) * 100, 0, 100) : 0)
  const shares = c.rows.map((r) => share(r.value))
  const counted = shares.reduce((sum, s) => sum + s, 0)
  return {
    drawn: whole > 0,
    segments: c.rows
      .map((r, i) => ({ row: i, share: shares[i], fill: fillAt(i), label: shares[i] >= CHAIN_LABEL_MIN_SHARE ? r.label : null }))
      .filter((s) => s.share > 0),
    rest: Math.max(0, 100 - counted),
  }
}

export function chainFooted(c: ComponentOf<'chain'>): boolean {
  return Boolean(c.total || c.declared || c.delta)
}

type Mark = ComponentOf<'bands'>['marks'][number]

export type ZoneKind = 'under' | 'in' | 'over'
export type Zone = { left: number; width: number; kind: ZoneKind; depth: number }

export const BANDS_LABEL_GAP = 15
export const OVER_FILLS = ['score-gold', 'score-orange', 'score-red'] as const
export type OverFill = (typeof OVER_FILLS)[number]

export function overFill(depth: number): OverFill {
  return OVER_FILLS[clamp(depth, 1, OVER_FILLS.length) - 1]
}

export type BandsAxis = {
  axisMax: number
  place: (value: number) => number
}

export function bandsAxis(c: ComponentOf<'bands'>): BandsAxis {
  const figures = [...c.marks.map((m) => m.num), c.pin?.num ?? null].filter((n): n is number => n !== null && n > 0)
  const axisMax = figures.length ? Math.max(...figures) * 1.12 : 0
  const place = (value: number): number => {
    if (axisMax <= 0) return 0
    const p = c.mode === 'log' ? Math.log(Math.max(value, 1)) / Math.log(Math.max(axisMax, Math.E)) : value / axisMax
    return clamp(p, 0, 1) * 100
  }
  return { axisMax, place }
}

export function bandZones(marks: Mark[], axis: BandsAxis): Zone[] {
  if (axis.axisMax <= 0) return []
  const floors = marks.filter((m) => m.polarity === 'at_least' && m.num !== null && m.num > 0).map((m) => m.num as number)
  const ceilings = marks.filter((m) => m.polarity === 'at_most' && m.num !== null && m.num > 0).map((m) => m.num as number)
  const cuts = Array.from(new Set([0, ...floors, ...ceilings, axis.axisMax]))
    .filter((v) => v <= axis.axisMax)
    .sort((x, y) => x - y)
  const out: Zone[] = []
  for (let i = 0; i < cuts.length - 1; i++) {
    const lo = cuts[i]
    const hi = cuts[i + 1]
    if (hi <= lo) continue
    const mid = (lo + hi) / 2
    const unmet = floors.filter((f) => mid < f).length
    const over = ceilings.filter((ceiling) => mid > ceiling).length
    const kind: ZoneKind = over > 0 ? 'over' : unmet > 0 ? 'under' : 'in'
    out.push({ left: axis.place(lo), width: axis.place(hi) - axis.place(lo), kind, depth: over })
  }
  return out
}

export function markTicks(marks: Mark[], axis: BandsAxis): number[] {
  return marks.filter((m) => m.num !== null && m.num > 0).map((m) => axis.place(m.num as number))
}

export function scaleFigures(marks: Mark[], axis: BandsAxis): Array<{ at: number; text: string }> {
  const out: Array<{ at: number; text: string }> = []
  for (const m of marks) {
    if (m.num === null || m.num <= 0) continue
    const at = axis.place(m.num)
    if (out.some((o) => Math.abs(o.at - at) < BANDS_LABEL_GAP)) continue
    out.push({ at, text: `${m.num} ${m.unit ?? ''}`.trim() })
  }
  return out
}

export type FigureAnchor = 'start' | 'middle' | 'end'

export function figureAnchor(at: number): FigureAnchor {
  if (at < 7) return 'start'
  if (at > 93) return 'end'
  return 'middle'
}

export function markFigure(m: Mark, axisUnit: string): string | null {
  return m.num === null ? null : `${m.num} ${m.unit ?? axisUnit}`
}

export const ZONE_ORDER: ZoneKind[] = ['under', 'in', 'over']

export type BandsLegend = {
  zones: Array<{ kind: ZoneKind; word: string; swatches: OverFill[] }>
}

export function bandsLegend(zones: Zone[]): BandsLegend {
  const present = new Set(zones.map((z) => z.kind))
  const maxDepth = Math.max(0, ...zones.map((z) => z.depth))
  const words: Record<ZoneKind, string> = {
    under: 'below the range',
    in: 'in range',
    over: maxDepth > 1 ? 'over one limit, then more' : 'over a limit',
  }
  return {
    zones: ZONE_ORDER.filter((k) => present.has(k)).map((kind) => ({
      kind,
      word: words[kind],
      swatches: kind === 'over' ? OVER_FILLS.slice(0, clamp(maxDepth, 1, OVER_FILLS.length)) : [],
    })),
  }
}

export const MARK_POLARITIES = ['at_least', 'at_most'] as const
export const POLARITY_WORD: Record<Mark['polarity'], string> = { at_least: 'at least', at_most: 'at most' }

export function markGroups(marks: Mark[]): Array<{ polarity: Mark['polarity']; marks: Mark[] }> {
  return MARK_POLARITIES.map((polarity) => ({ polarity, marks: marks.filter((m) => m.polarity === polarity) })).filter(
    (g) => g.marks.length > 0,
  )
}

export const GATE_LIMIT_AT = 0.62

export type GateKey = Status | 'unchecked'

export const GATE_VERDICT: Record<GateKey, { word: string; status: Status; unchecked: boolean }> = {
  ok: { word: 'Within the limit', status: 'ok', unchecked: false },
  warn: { word: 'Near the limit', status: 'warn', unchecked: false },
  bad: { word: 'Over the limit', status: 'bad', unchecked: false },
  unknown: { word: 'Not checked', status: 'unknown', unchecked: true },
  withheld: { word: 'Withheld', status: 'withheld', unchecked: true },
  unchecked: { word: 'Not checked', status: 'unknown', unchecked: true },
}

export type GateReading = {
  key: GateKey
  limit: string
  outcome: Value | null
  fill: number | null
  over: number
}

export function gateReading(c: ComponentOf<'gate'>): GateReading {
  const outcome = c.refusal ? null : c.outcome
  const key: GateKey = outcome === null ? 'unchecked' : outcome.status
  const figure = outcome?.num ?? null
  const ratio = outcome !== null && figure !== null && c.threshold > 0 ? Math.min(figure / c.threshold, 2) : null
  return {
    key,
    limit: `${c.threshold} ${c.unit}`,
    outcome,
    fill: ratio === null ? null : Math.min(ratio, 1) * GATE_LIMIT_AT,
    over: ratio === null || ratio <= 1 ? 0 : Math.min((ratio - 1) * GATE_LIMIT_AT, 1 - GATE_LIMIT_AT),
  }
}

export function supplyScale(c: ComponentOf<'cost'>): number | null {
  const directed = c.as_directed?.days.num ?? null
  return directed !== null && directed > 0 ? 1 : null
}
