import type { RenderAnswerCardInput } from '../../agent/agent-contracts'
import type { SafetyStatus } from '../../lib/chat-types'
import { scoreOutOf, scoreTone, type ScoreTone } from '../../lib/score-scale'
import { inrDigits, rupees } from '../agent/agent-ui-view'

export type AnswerItem = RenderAnswerCardInput['items'][number]
type AnswerPrice = NonNullable<AnswerItem['price']>
type AnswerClaim = AnswerItem['claims'][number]
type ClaimValue = AnswerClaim['value']
type RangeValue = Extract<ClaimValue, { shape: 'range' }>
type Verdict = AnswerItem['conditions'][number]['verdict']

export const ANSWER_NOT_SHOWN = 'Couldn’t show this answer.'

const PRICE_NOTE: Readonly<Record<AnswerPrice['status'], string | null>> = {
  ok: null,
  stale: 'may have changed',
  unresolved: 'not confirmed',
  delisted: 'no longer listed',
}

export function priceText(price: AnswerItem['price']): string {
  if (price === null) return 'No price'
  const amount = rupees(price.paise / 100)
  const note = PRICE_NOTE[price.status]
  return note === null ? amount : `${amount} (${note})`
}

export function scoreOf(evalFinal: number | null): { readonly text: string; readonly tone: ScoreTone | null } {
  if (evalFinal === null) return { text: 'No score', tone: null }
  return { text: scoreOutOf(evalFinal, 'v3'), tone: scoreTone(evalFinal, 'v3') }
}

const LANE_LABEL: Readonly<Record<AnswerItem['lane'], string>> = {
  match: 'Match',
  unknown: 'Possible match',
  weak: 'Weak match',
}

export function laneLabel(lane: AnswerItem['lane']): string {
  return LANE_LABEL[lane]
}

const VERDICT_VIEW: Readonly<Record<Verdict, { readonly label: string; readonly status: SafetyStatus }>> = {
  meets: { label: 'Meets', status: 'pass' },
  fails: { label: 'Does not meet', status: 'avoid' },
  unknown: { label: 'Not known', status: 'caution' },
}

export function verdictOf(verdict: Verdict): { readonly label: string; readonly status: SafetyStatus } {
  return VERDICT_VIEW[verdict]
}

export function leftOutLines(leftOut: RenderAnswerCardInput['left_out']): string[] {
  return leftOut.map(({ reason, count }) => `${count} ${count === 1 ? 'product' : 'products'} left out: ${reason}`)
}

const UNIT_TEXT: Readonly<Record<string, string>> = { ug: 'mcg', '[IU]': 'IU', '[CFU]': 'CFU' }

const BOUND_TEXT: Readonly<Record<'gte' | 'lte' | 'gt' | 'lt', string>> = {
  gte: 'at least',
  lte: 'at most',
  gt: 'more than',
  lt: 'less than',
}

const GROUPED_LIMIT = 1e12
const SMALLEST_FIXED = 1e-6

function decimalsFor(magnitude: number): number {
  if (magnitude === 0 || magnitude >= 1) return 2
  return 2 - Math.floor(Math.log10(magnitude))
}

function isTiny(magnitude: number): boolean {
  return magnitude !== 0 && Number(magnitude.toExponential(2)) < SMALLEST_FIXED
}

function isHuge(magnitude: number): boolean {
  return Number(magnitude.toFixed(2)) >= GROUPED_LIMIT
}

function numberText(num: number): string {
  if (!Number.isFinite(num)) return String(num)
  const magnitude = Math.abs(num)
  if (isTiny(magnitude) || isHuge(magnitude)) return num.toExponential(2)
  const [whole = '0', fraction = ''] = magnitude.toFixed(decimalsFor(magnitude)).split('.')
  const kept = fraction.replace(/0+$/, '')
  const digits = kept === '' ? inrDigits(Number(whole)) : `${inrDigits(Number(whole))}.${kept}`
  return num < 0 && digits !== '0' ? `-${digits}` : digits
}

function rupeeText(paise: number): string {
  const amount = Math.abs(paise) / 100
  const text = isHuge(amount) ? `₹${amount.toExponential(2)}` : rupees(amount)
  return paise < 0 && text !== rupees(0) ? `-${text}` : text
}

function daysText(days: number): string {
  const text = numberText(days)
  return `${text} ${text === '1' ? 'day' : 'days'}`
}

function amountText(num: number, unit: string): string {
  if (unit === 'paise') return rupeeText(num)
  if (unit === 'd') return daysText(num)
  if (unit === '%') return `${numberText(num)}%`
  if (unit === '1' || unit.startsWith('{')) return numberText(num)
  return `${numberText(num)} ${UNIT_TEXT[unit] ?? unit}`
}

function codeText(code: string): string {
  return code.replace(/[_-]/g, ' ')
}

function rangeText({ low, high, unit }: RangeValue): string {
  if (low !== undefined && high !== undefined) return `${amountText(low, unit)} to ${amountText(high, unit)}`
  if (low !== undefined) return `at least ${amountText(low, unit)}`
  if (high !== undefined) return `at most ${amountText(high, unit)}`
  return 'not stated'
}

function valueText(value: ClaimValue, unit: string | undefined): string {
  switch (value.shape) {
    case 'amount':
      return amountText(value.num, value.unit)
    case 'ratio':
      return unit === '%' ? `${numberText((100 * value.a) / value.b)}%` : numberText(value.a / value.b)
    case 'span':
      return daysText(value.days)
    case 'flag':
      return value.on ? 'Yes' : 'No'
    case 'step':
      return codeText(value.step)
    case 'choice':
      return 'codes' in value ? value.codes.map(codeText).join(', ') : codeText(value.code)
    case 'range':
      return rangeText(value)
  }
}

export function claimText(claim: AnswerClaim): string {
  const value = valueText(claim.value, claim.unit)
  return `${claim.label}: ${claim.comparator === 'eq' || claim.comparator === 'between' ? value : `${BOUND_TEXT[claim.comparator]} ${value}`}`
}
