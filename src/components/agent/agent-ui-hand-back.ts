import type { TaskStatus } from '../../agent/agent-contracts'
import type { ChoreFactsRead, ChoreRead, ModeReply } from '../../agent/browser/agentBrowser'
import type { ChoreFact } from '../../agent/runtime/chore-facts'
import type { AgentUiState, AskKey, OpenAsk, ResolveKind } from './agent-ui-state'

export interface ChoreRule {
  readonly blocks: readonly [ChoreFact, ...ChoreFact[]]
}

export const CHORE_RULES = {
  login: { blocks: ['login_wall', 'otp_prompt', 'login_stage', 'modal_open'] },
  otp: { blocks: ['otp_prompt', 'modal_open'] },
  captcha: { blocks: ['challenge'] },
  location: { blocks: ['location_prompt'] },
  identity_check: null,
  cart_cta: null,
  stuck: null,
} as const satisfies { readonly [K in ResolveKind]: ChoreRule | null }

export const HAND_BACK_MS = { read: 1_000, settle: 3_000, idle: 2_500 } as const

export type ChoreStep =
  | { readonly kind: 'watching' }
  | { readonly kind: 'settling'; readonly doneSince: number }
  | { readonly kind: 'returning'; readonly seq: number }
  | { readonly kind: 'kept' }
  | { readonly kind: 'spent' }

export interface ChoreWatch {
  readonly key: AskKey
  readonly rule: ChoreRule
  readonly step: ChoreStep
  readonly witnessed: boolean
  readonly reading: number | null
  readonly readAt: number
  readonly last: ChoreFactsRead | null
}

export type ChoreGuard = 'payment' | 'away' | 'keyboard' | 'kept' | 'panel'

export type HandBackView =
  | { readonly kind: 'watching' }
  | { readonly kind: 'countdown'; readonly endsAt: number }
  | { readonly kind: 'kept' }
  | { readonly kind: 'returning' }
  | { readonly kind: 'spent' }

const WATCHING: ChoreStep = { kind: 'watching' }

const PAYING_STATUSES: ReadonlySet<TaskStatus> = new Set(['at_payment', 'user_paying'])

interface GuardFacts {
  readonly status: TaskStatus | null
  readonly panelOpen: boolean
}

const CHORE_GUARDS: readonly (readonly [ChoreGuard, (watch: ChoreWatch, facts: GuardFacts) => boolean])[] = [
  ['kept', (watch) => watch.step.kind === 'kept'],
  ['payment', (watch, facts) => watch.last?.facts.payment_stage === true || (facts.status !== null && PAYING_STATUSES.has(facts.status))],
  ['away', (watch) => watch.last?.active === false],
  ['keyboard', (watch) => watch.last?.keyboard === true],
  ['panel', (_watch, facts) => facts.panelOpen],
]

function isResolveKind(kind: string): kind is ResolveKind {
  return Object.hasOwn(CHORE_RULES, kind)
}

export function choreRuleOf(ask: OpenAsk): ChoreRule | null {
  if (ask.family !== 'resolve' || ask.input.kind === 'approval' || !isResolveKind(ask.input.kind)) return null
  return CHORE_RULES[ask.input.kind]
}

export function choreOpened(key: AskKey, rule: ChoreRule, at: number): ChoreWatch {
  return { key, rule, step: WATCHING, witnessed: false, reading: null, readAt: at, last: null }
}

function guardFactsOf(state: AgentUiState, key: AskKey): GuardFacts {
  const ask = state.asks.find((candidate) => candidate.key === key)
  return { status: ask === undefined ? null : (state.chats.get(ask.chatId)?.task?.status ?? null), panelOpen: state.dock.panel !== null }
}

function guardOf(watch: ChoreWatch, facts: GuardFacts): ChoreGuard | null {
  return CHORE_GUARDS.find(([, holds]) => holds(watch, facts))?.[0] ?? null
}

export function choreGuardOf(watch: ChoreWatch, state: AgentUiState): ChoreGuard | null {
  return guardOf(watch, guardFactsOf(state, watch.key))
}

function watches(step: ChoreStep): boolean {
  return step.kind === 'watching' || step.kind === 'settling'
}

export interface ChoreSeen {
  readonly watch: ChoreWatch
  readonly returns: boolean
}

export function choreSeen(watch: ChoreWatch, read: ChoreRead, at: number, state: AgentUiState): ChoreSeen {
  const last = read.kind === 'read' ? read : null
  const blocked = last !== null && watch.rule.blocks.some((fact) => last.facts[fact])
  const seen: ChoreWatch = { ...watch, reading: null, readAt: at, last, witnessed: watch.witnessed || blocked }
  if (!watches(watch.step)) return { watch: seen, returns: false }
  const done = last !== null && watch.witnessed && !blocked && !last.loading
  if (!done || guardOf(seen, guardFactsOf(state, watch.key)) !== null) return { watch: { ...seen, step: WATCHING }, returns: false }
  const doneSince = watch.step.kind === 'settling' ? watch.step.doneSince : at
  return { watch: { ...seen, step: { kind: 'settling', doneSince } }, returns: at - doneSince >= HAND_BACK_MS.settle && last.idleMs >= HAND_BACK_MS.idle }
}

export function choreReturning(watch: ChoreWatch, seq: number): ChoreWatch {
  return { ...watch, step: { kind: 'returning', seq } }
}

export function isChoreReturn(watch: ChoreWatch | null, key: AskKey, seq: number): watch is ChoreWatch {
  return watch !== null && watch.key === key && watch.step.kind === 'returning' && watch.step.seq === seq
}

export function choreReplied(watch: ChoreWatch, judged: ModeReply): ChoreWatch {
  return { ...watch, step: judged.kind === 'mode' && judged.mode === 'user' ? WATCHING : { kind: 'spent' } }
}

export function chorePanelOpened(watch: ChoreWatch): ChoreWatch {
  return watch.step.kind === 'settling' ? { ...watch, step: WATCHING } : watch
}

export function choreKeptBy(watch: ChoreWatch, key: AskKey): ChoreWatch {
  return watch.key === key && watches(watch.step) ? { ...watch, step: { kind: 'kept' } } : watch
}

export function choreWakeAtOf(state: AgentUiState): number | null {
  const watch = state.chore
  return watch !== null && watches(watch.step) && watch.reading === null && state.modeCall === null ? watch.readAt + HAND_BACK_MS.read : null
}

export function handBackOf(state: AgentUiState, key: AskKey): HandBackView | null {
  const watch = state.chore
  if (watch === null || watch.key !== key) return null
  const step = watch.step
  if (step.kind !== 'settling') return { kind: step.kind }
  const idleEndsAt = watch.last === null ? watch.readAt : watch.readAt - watch.last.idleMs + HAND_BACK_MS.idle
  return { kind: 'countdown', endsAt: Math.max(step.doneSince + HAND_BACK_MS.settle, idleEndsAt) }
}

export function countdownSeconds(endsAt: number, now: number): number {
  return Math.max(1, Math.ceil((endsAt - now) / 1_000))
}

export function handBackWakeIn(view: HandBackView | null, now: number): number | null {
  if (view?.kind !== 'countdown' || now >= view.endsAt) return null
  const left = (view.endsAt - now) % 1_000
  return left === 0 ? 1_000 : left
}
