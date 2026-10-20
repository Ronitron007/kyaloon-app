import {
  toPaise,
  type StopAtPaymentInput,
  type TaskState,
  type TaskStatus,
} from '../../agent/agent-contracts'
import type { AgentPhase, StartRequest } from '../../agent/client'
import { RUN_COPY } from './agent-ui-copy'
import { handBackOf, type HandBackView } from './agent-ui-hand-back'
import {
  EMPTY_SLICE,
  STATUS_RULES,
  anotherHeld,
  choicesOf,
  isHeld,
  isIdle,
  liveChat,
  liveTaskIn,
  openStartRequest,
  ruleOf,
  startKey,
  startRequestOf,
  totalLimitOf,
  userHold,
  watchedStatus,
  type AgentUiState,
  type AskKey,
  type AskNotice,
  type Choice,
  type ComposerLock,
  type DecodedStart,
  type FeedLine,
  type OpenAsk,
  type StartFailure,
  type StartKey,
  type StartPhase,
} from './agent-ui-state'

function needsModeCall(ask: OpenAsk, choice: Choice): boolean {
  const rule = ruleOf(ask.family, choice)
  return rule !== null && (rule.kind === 'mode' || rule.before === 'resume_required')
}

export function canChoose(state: AgentUiState, ask: OpenAsk, choice: Choice): boolean {
  return choicesOf(ask).includes(choice) && (!needsModeCall(ask, choice) || (state.modeCall === null && !anotherHeld(state, ask.key)))
}

function enabledOf(state: AgentUiState, ask: OpenAsk): readonly Choice[] {
  return choicesOf(ask).filter((choice) => canChoose(state, ask, choice))
}

export function canFreeResume(state: AgentUiState): boolean {
  return state.modeCall === null && userHold(state) !== null
}

export function canFreeTakeOver(state: AgentUiState, chatId: string): boolean {
  const presentation = presentationOf(state)
  const watched = presentation.kind === 'watch' && presentation.chatId === chatId
  return watched && state.modeCall === null && state.control.mode !== 'user' && state.dock.minimised === null && surfaceOf(state).kind === 'none'
}

export function canStart(state: AgentUiState, chatId: string, toolUseId: string): boolean {
  const ready = state.agent === 'running' && state.consent.grant !== 'loading'
  return ready && openStartRequest(state, chatId, toolUseId) !== null && isIdle(state.starts.get(startKey(chatId, toolUseId)))
}

export function canCancel(state: AgentUiState, key: StartKey): boolean {
  const phase = state.starts.get(key)
  return state.agent === 'running' && (isIdle(phase) || phase?.kind === 'starting')
}

export type Presentation =
  | { readonly kind: 'hidden' }
  | { readonly kind: 'watch'; readonly chatId: string }
  | { readonly kind: 'take_over'; readonly chatId: string; readonly ask: AskKey | null }
  | { readonly kind: 'paying'; readonly chatId: string; readonly ask: AskKey }

type HeldPresentation = Extract<Presentation, { readonly kind: 'take_over' | 'paying' }>

const HIDDEN: Presentation = { kind: 'hidden' }

function heldPresentationOf(state: AgentUiState): HeldPresentation | null {
  const owned = state.asks.find(isHeld)
  if (owned !== undefined) return owned.phase === 'paying' ? { kind: 'paying', chatId: owned.chatId, ask: owned.key } : { kind: 'take_over', chatId: owned.chatId, ask: owned.key }
  const hold = userHold(state)
  return hold === null ? null : { kind: 'take_over', chatId: hold.chatId, ask: null }
}

function holdKeyOf(hold: HeldPresentation): DockKey {
  return dockKeyFor(hold.kind, hold.chatId, hold.ask ?? 'free')
}

export function tuckHolds(state: AgentUiState, key: DockKey): boolean {
  const hold = heldPresentationOf(state)
  return hold !== null && holdKeyOf(hold) === key && liveTaskIn(state, hold.chatId)
}

function tuckedOf(state: AgentUiState): boolean {
  const tucked = state.dock.tucked
  return tucked !== null && tuckHolds(state, tucked)
}

export function presentationOf(state: AgentUiState): Presentation {
  if (tuckedOf(state)) return HIDDEN
  const hold = state.modeCall?.call === 'resume' ? null : heldPresentationOf(state)
  if (hold !== null) return hold
  if (state.route !== null && watchedStatus(state, state.route)) return { kind: 'watch', chatId: state.route }
  return HIDDEN
}

export function canTuck(state: AgentUiState): boolean {
  const presentation = presentationOf(state)
  return (presentation.kind === 'take_over' || presentation.kind === 'paying') && liveTaskIn(state, presentation.chatId)
}

function queueHeld(state: AgentUiState): boolean {
  if (state.modeCall?.call === 'resume') return false
  const hold = heldPresentationOf(state)
  return hold !== null && hold.ask !== null
}

export function minimiseHolds(state: AgentUiState, key: AskKey): boolean {
  const ask = state.asks.find((candidate) => candidate.key === key)
  return ask !== undefined && ask.phase === 'asking' && watchedStatus(state, ask.chatId) && !queueHeld(state)
}

function minimisedPlaced(state: AgentUiState, ask: OpenAsk): boolean {
  return state.dock.minimised === ask.key && minimiseHolds(state, ask.key) && (dockKeyOf(state) !== null || state.route === null || tuckedOf(state))
}

export function canMinimise(state: AgentUiState, ask: OpenAsk): boolean {
  return watchedStatus(state, ask.chatId) && (state.route === null || presentationOf(state).kind !== 'hidden')
}

export type Surface =
  | { readonly kind: 'none' }
  | { readonly kind: 'consent' }
  | {
      readonly kind: 'ask'
      readonly ask: OpenAsk
      readonly task: TaskState | null
      readonly choices: readonly Choice[]
      readonly pending: boolean
      readonly enabled: readonly Choice[]
      readonly elsewhere: boolean
      readonly canMinimise: boolean
    }

export function surfaceOf(state: AgentUiState): Surface {
  if (state.consent.openFor !== null) return { kind: 'consent' }
  if (queueHeld(state)) return { kind: 'none' }
  const ask = state.asks.find((candidate) => candidate.phase === 'asking')
  if (ask === undefined || minimisedPlaced(state, ask)) return { kind: 'none' }
  return {
    kind: 'ask',
    ask,
    task: state.chats.get(ask.chatId)?.task ?? null,
    choices: choicesOf(ask),
    pending: state.modeCall !== null,
    enabled: enabledOf(state, ask),
    elsewhere: ask.chatId !== (state.route ?? state.activeChat),
    canMinimise: canMinimise(state, ask),
  }
}

export type Banner =
  | { readonly kind: 'ask'; readonly ask: OpenAsk; readonly choices: readonly Choice[]; readonly pending: boolean; readonly enabled: readonly Choice[]; readonly handingBack: boolean }
  | { readonly kind: 'free'; readonly canResume: boolean; readonly notice: AskNotice | null; readonly stopped: boolean }

function askBanner(state: AgentUiState, ask: OpenAsk, handingBack: boolean): Banner {
  return { kind: 'ask', ask, choices: choicesOf(ask), pending: state.modeCall !== null, enabled: enabledOf(state, ask), handingBack }
}

function resumingAsk(state: AgentUiState): OpenAsk | null {
  const call = state.modeCall
  if (call === null || call.call !== 'resume' || call.owner.kind !== 'ask') return null
  const key = call.owner.key
  return state.asks.find((ask) => ask.key === key && isHeld(ask)) ?? null
}

function bannerIn(state: AgentUiState, presentation: Presentation): Banner | null {
  const resuming = resumingAsk(state)
  if (resuming !== null) return askBanner(state, resuming, true)
  if (presentation.kind === 'hidden' || presentation.kind === 'watch') return null
  if (presentation.ask === null) return { kind: 'free', canResume: canFreeResume(state), notice: state.freeNotice, stopped: userHold(state)?.kind === 'stopped' }
  const ask = state.asks.find((candidate) => candidate.key === presentation.ask)
  return ask === undefined ? null : askBanner(state, ask, false)
}

export function bannerOf(state: AgentUiState): Banner | null {
  return bannerIn(state, presentationOf(state))
}

export type BannerKey = AskKey | 'free'

export function bannerKeyOf(banner: Banner | null): BannerKey | null {
  if (banner === null) return null
  return banner.kind === 'free' ? 'free' : banner.ask.key
}

export type DockKey = `${Presentation['kind']}:${string}:${BannerKey | 'none'}`

function dockKeyFor(kind: Presentation['kind'], chatId: string, banner: BannerKey | 'none'): DockKey {
  return `${kind}:${encodeURIComponent(chatId)}:${banner}`
}

interface DockPlace {
  readonly key: DockKey
  readonly chatId: string
  readonly presentation: Presentation
  readonly banner: Banner | null
}

function dockPlaceOf(state: AgentUiState): DockPlace | null {
  if (tuckedOf(state)) return null
  const presentation = presentationOf(state)
  const banner = bannerIn(state, presentation)
  const chatId = presentation.kind !== 'hidden' ? presentation.chatId : banner?.kind === 'ask' ? banner.ask.chatId : null
  if (chatId === null) return null
  return { key: dockKeyFor(presentation.kind, chatId, bannerKeyOf(banner) ?? 'none'), chatId, presentation, banner }
}

export function dockKeyOf(state: AgentUiState): DockKey | null {
  return dockPlaceOf(state)?.key ?? null
}

export function panelOpenOf(state: AgentUiState): boolean {
  const panel = state.dock.panel
  return panel !== null && panel.key === dockKeyOf(state)
}

export type StartCardView =
  | { readonly kind: 'unavailable'; readonly reason: 'no_agent' | 'halted' }
  | { readonly kind: 'waiting' }
  | {
      readonly kind: 'open'
      readonly task: TaskState
      readonly request: StartRequest | null
      readonly busy: 'starting' | 'cancelling' | 'consent' | null
      readonly failure: StartFailure | null
      readonly canStart: boolean
      readonly canCancel: boolean
    }
  | { readonly kind: 'closed'; readonly outcome: 'started' | 'cancelled' | 'gone'; readonly canWatch: boolean; readonly cancelLate: boolean }

export const UNAVAILABLE_CARD: StartCardView = { kind: 'unavailable', reason: 'no_agent' }

function holdsOpenStart(task: TaskState | null, toolUseId: string): task is TaskState {
  return task !== null && task.status === 'created' && task.pending?.phase === 'start' && task.pending.tool_use_id === toolUseId
}

function busyOf(state: AgentUiState, key: StartKey, phase: StartPhase | undefined, task: TaskState): 'starting' | 'cancelling' | 'consent' | null {
  if (phase?.kind === 'cancelling') return 'cancelling'
  if (phase?.kind === 'starting' || task.start_grant !== undefined) return 'starting'
  return state.consent.openFor === key ? 'consent' : null
}

export function startCardOf(state: AgentUiState, chatId: string, toolUseId: string, decoded: DecodedStart | null): StartCardView {
  if (state.agent !== 'running') return { kind: 'unavailable', reason: 'halted' }
  const key = startKey(chatId, toolUseId)
  const phase = state.starts.get(key)
  const task = state.chats.get(chatId)?.task ?? null
  const canWatch = task !== null && STATUS_RULES[task.status].watch
  if (phase?.kind === 'done') return { kind: 'closed', outcome: phase.outcome === 'cancel_late' ? 'started' : phase.outcome, canWatch, cancelLate: phase.outcome === 'cancel_late' }
  if (holdsOpenStart(task, toolUseId)) {
    const request = startRequestOf(chatId, task)
    return {
      kind: 'open',
      task,
      request,
      busy: busyOf(state, key, phase, task),
      failure: phase?.kind === 'idle' ? phase.failure : null,
      canStart: canStart(state, chatId, toolUseId),
      canCancel: canCancel(state, key),
    }
  }
  if (decoded !== null) return { kind: 'closed', outcome: decoded === 'contract_mismatch' ? 'gone' : decoded, canWatch, cancelLate: false }
  if (task === null) return { kind: 'waiting' }
  return { kind: 'closed', outcome: 'gone', canWatch, cancelLate: false }
}

export interface RunView {
  readonly agent: AgentPhase
  readonly task: TaskState | null
  readonly feed: readonly FeedLine[]
  readonly nowLine: string | null
  readonly canTakeOver: boolean
}

function nowLineOf(state: AgentUiState, chatId: string, task: TaskState | null): string | null {
  const ask = state.asks.find((candidate) => candidate.chatId === chatId)
  if (ask !== undefined) return ask.family === 'payment' ? ask.input.summary_line : ask.input.status_line
  return task?.status === 'running' ? RUN_COPY.working : null
}

export function runViewOf(state: AgentUiState, chatId: string): RunView {
  const slice = state.chats.get(chatId) ?? EMPTY_SLICE
  return { agent: state.agent, task: slice.task, feed: slice.feed, nowLine: nowLineOf(state, chatId, slice.task), canTakeOver: canFreeTakeOver(state, chatId) }
}

export type Dock =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'dock'
      readonly key: DockKey
      readonly presentation: Presentation['kind']
      readonly run: RunView
      readonly banner: Banner | null
      readonly handBack: HandBackView | null
      readonly asking: boolean
      readonly waiting: { readonly ask: OpenAsk; readonly task: TaskState | null } | null
      readonly canTuck: boolean
      readonly notice: AskNotice | null
      readonly panel: { readonly openedAt: number } | null
    }

function noticeOf(state: AgentUiState, banner: Banner | null): AskNotice | null {
  if (banner === null) return state.freeNotice
  if (banner.kind === 'free') return banner.notice
  return banner.handingBack ? null : banner.ask.notice
}

export function dockOf(state: AgentUiState): Dock {
  const place = dockPlaceOf(state)
  if (place === null) return { kind: 'none' }
  const { banner } = place
  const panel = state.dock.panel
  const minimised = state.asks.find((ask) => ask.key === state.dock.minimised)
  return {
    kind: 'dock',
    key: place.key,
    presentation: place.presentation.kind,
    run: runViewOf(state, place.chatId),
    banner,
    handBack: banner?.kind === 'ask' ? handBackOf(state, banner.ask.key) : null,
    asking: surfaceOf(state).kind === 'ask',
    waiting: minimised === undefined ? null : { ask: minimised, task: state.chats.get(minimised.chatId)?.task ?? null },
    canTuck: canTuck(state),
    notice: noticeOf(state, banner),
    panel: panel !== null && panel.key === place.key ? { openedAt: panel.openedAt } : null,
  }
}

export function watchTargetOf(state: AgentUiState, chatId: string): { readonly shown: boolean; readonly enabled: boolean } {
  return { shown: watchedStatus(state, chatId), enabled: canFreeTakeOver(state, chatId) || panelOpenOf(state) }
}

export type ReturnWait = { readonly kind: 'agent' } | { readonly kind: 'held' } | { readonly kind: 'asking' } | { readonly kind: 'minimised'; readonly key: AskKey }

export interface ReturnTarget {
  readonly chatId: string
  readonly wait: ReturnWait
  readonly status: TaskStatus
  readonly step: string | null
  readonly elsewhere: boolean
}

function returnWaitOf(state: AgentUiState): { readonly chatId: string; readonly wait: ReturnWait } | null {
  const minimised = state.asks.find((ask) => ask.key === state.dock.minimised)
  if (minimised !== undefined) return { chatId: minimised.chatId, wait: { kind: 'minimised', key: minimised.key } }
  const surface = surfaceOf(state)
  if (surface.kind === 'ask' && watchedStatus(state, surface.ask.chatId)) return { chatId: surface.ask.chatId, wait: { kind: 'asking' } }
  const hold = tuckedOf(state) ? heldPresentationOf(state) : null
  if (hold !== null) return { chatId: hold.chatId, wait: { kind: 'held' } }
  const chatId = liveChat(state)
  return chatId === null ? null : { chatId, wait: { kind: 'agent' } }
}

export function returnOf(state: AgentUiState, activeChatId: string | null): ReturnTarget | null {
  if (state.route !== null || dockKeyOf(state) !== null) return null
  const target = returnWaitOf(state)
  if (target === null) return null
  const slice = state.chats.get(target.chatId) ?? EMPTY_SLICE
  const task = slice.task
  if (task === null || !STATUS_RULES[task.status].watch) return null
  const newest = slice.feed[slice.feed.length - 1]
  return { chatId: target.chatId, wait: target.wait, status: task.status, step: newest?.statusLine ?? null, elsewhere: target.chatId !== activeChatId }
}

export function composerLockOf(state: AgentUiState, chatId: string): ComposerLock | null {
  const task = state.chats.get(chatId)?.task ?? null
  return task === null ? null : STATUS_RULES[task.status].lock
}

export function chatsToRead(state: AgentUiState): readonly string[] {
  const route = state.route === null ? [] : [state.route]
  return [...new Set([...state.knownChats, ...state.asks.map((ask) => ask.chatId), ...route])]
}

const PAYMENT_FLAGS = ['total_over_limit', 'unit_over_cap', 'extra_lines', 'quantity_differs', 'total_differs_from_lines'] as const

export type PaymentFlag = (typeof PAYMENT_FLAGS)[number]

const LINE_GAP_PAISE = 100

function paiseSum(amounts: readonly number[]): number {
  return amounts.reduce((sum, amount) => sum + toPaise(amount), 0)
}

export function paymentFlagsOf(input: StopAtPaymentInput, task: TaskState | null): readonly PaymentFlag[] {
  const total = toPaise(input.total_inr)
  const lines = paiseSum(input.lines.map((line) => line.line_total_inr)) + toPaise(input.fees_inr ?? 0) - toPaise(input.discount_inr ?? 0)
  const raised: { readonly [F in PaymentFlag]: boolean } = {
    total_over_limit: task !== null && total > toPaise(totalLimitOf(task)),
    unit_over_cap: task !== null && input.lines.some((line) => toPaise(line.unit_price_inr) > toPaise(task.spec.caps.max_unit_price_inr)),
    extra_lines: task !== null && input.lines.length > 1,
    quantity_differs: task !== null && input.lines.length === 1 && input.lines[0]?.quantity !== task.spec.caps.quantity,
    total_differs_from_lines: Math.abs(lines - total) > LINE_GAP_PAISE,
  }
  return PAYMENT_FLAGS.filter((flag) => raised[flag])
}
