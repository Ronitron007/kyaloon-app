import {
  DEFAULT_TASK_SETTINGS,
  toPaise,
  type ActionStatus,
  type ApprovalKind,
  type ConfirmListingInput,
  type ConfirmListingResult,
  type HandoffKind,
  type NativeMode,
  type RequestHandoffInput,
  type RequestHandoffResult,
  type StartPurchaseTaskResult,
  type StopAtPaymentInput,
  type StopAtPaymentResult,
  type Target,
  type TaskState,
  type TaskStatus,
} from '../../agent/agent-contracts'
import type { ModeReply } from '../../agent/browser/agentBrowser'
import type { AgentPhase, CancelStartOutcome, ControlAnswer, ControlRequest, StartOutcome, StartRequest, StepView } from '../../agent/client'
import { RUN_COPY } from './agent-ui-copy'

export type AskKey = `ask:${string}:${string}`
export type StartKey = `start:${string}:${string}`

export function askKey(chatId: string, toolUseId: string): AskKey {
  return `ask:${encodeURIComponent(chatId)}:${toolUseId}`
}

export function startKey(chatId: string, toolUseId: string): StartKey {
  return `start:${encodeURIComponent(chatId)}:${toolUseId}`
}

export type ListingVerdict = ConfirmListingInput['verdict']
export type DecodedStart = StartPurchaseTaskResult['status']

export const HANDOFF_FAMILY = {
  login: 'resolve',
  otp: 'resolve',
  captcha: 'resolve',
  location: 'resolve',
  identity_check: 'resolve',
  cart_cta: 'resolve',
  stuck: 'resolve',
  address: 'approve',
  outside_host: 'approve',
} as const satisfies { readonly [K in Exclude<HandoffKind, 'approval'>]: 'resolve' | 'approve' }

export const APPROVAL_FAMILY = {
  unit_price_over_cap: 'approve',
  total_over_cap: 'approve',
  unexpected_cart_line: 'approve',
  substitute: 'approve',
  coupon_side_effect: 'approve',
  commit_method_selected: 'commit',
} as const satisfies { readonly [K in ApprovalKind]: 'approve' | 'commit' }

export interface FamilyChoices {
  readonly listing: 'accept' | 'reject' | 'end'
  readonly resolve: 'take_over' | 'resume' | 'cannot' | 'end'
  readonly commit: 'take_over' | 'resume' | 'end'
  readonly approve: 'approve' | 'decline' | 'end'
  readonly payment: 'pay' | 'give_back' | 'do_not_buy' | 'paid' | 'not_paid'
}

export type AskFamily = keyof FamilyChoices
export type Choice = FamilyChoices[AskFamily]

export interface FamilyOutcomes {
  readonly listing: Exclude<ConfirmListingResult['decision'], 'auto_accepted'>
  readonly resolve: Extract<RequestHandoffResult['outcome'], 'resolved' | 'declined' | 'cancelled'>
  readonly commit: Extract<RequestHandoffResult['outcome'], 'declined' | 'cancelled'>
  readonly approve: Extract<RequestHandoffResult['outcome'], 'approved' | 'declined' | 'cancelled'>
  readonly payment: Extract<StopAtPaymentResult['outcome'], 'abandoned' | 'user_says_ordered' | 'user_says_not_ordered'>
}

export type AnswerRule<O extends string> = O extends 'resolved'
  ? { readonly kind: 'answer'; readonly outcome: O; readonly before: 'resume_required' }
  : { readonly kind: 'answer'; readonly outcome: O; readonly before: 'none' | 'resume_required' }

export interface ModeRule {
  readonly kind: 'mode'
  readonly call: 'take_over' | 'resume'
}

export type Rule<F extends AskFamily> = ModeRule | AnswerRule<FamilyOutcomes[F]>

export type AnswerTable = { readonly [F in AskFamily]: { readonly [C in FamilyChoices[F]]: Rule<F> } }

export const ANSWER_TABLE = {
  listing: {
    accept: { kind: 'answer', outcome: 'user_accepted', before: 'none' },
    reject: { kind: 'answer', outcome: 'user_rejected', before: 'none' },
    end: { kind: 'answer', outcome: 'cancelled', before: 'none' },
  },
  resolve: {
    take_over: { kind: 'mode', call: 'take_over' },
    resume: { kind: 'answer', outcome: 'resolved', before: 'resume_required' },
    cannot: { kind: 'answer', outcome: 'declined', before: 'none' },
    end: { kind: 'answer', outcome: 'cancelled', before: 'none' },
  },
  commit: {
    take_over: { kind: 'mode', call: 'take_over' },
    resume: { kind: 'answer', outcome: 'declined', before: 'resume_required' },
    end: { kind: 'answer', outcome: 'cancelled', before: 'none' },
  },
  approve: {
    approve: { kind: 'answer', outcome: 'approved', before: 'none' },
    decline: { kind: 'answer', outcome: 'declined', before: 'none' },
    end: { kind: 'answer', outcome: 'cancelled', before: 'none' },
  },
  payment: {
    pay: { kind: 'mode', call: 'take_over' },
    give_back: { kind: 'mode', call: 'resume' },
    do_not_buy: { kind: 'answer', outcome: 'abandoned', before: 'none' },
    paid: { kind: 'answer', outcome: 'user_says_ordered', before: 'none' },
    not_paid: { kind: 'answer', outcome: 'user_says_not_ordered', before: 'none' },
  },
} as const satisfies AnswerTable

function handoffFamily(input: RequestHandoffInput): 'resolve' | 'commit' | 'approve' {
  if (input.kind !== 'approval') return HANDOFF_FAMILY[input.kind]
  return input.approval === undefined ? 'commit' : APPROVAL_FAMILY[input.approval]
}

export type AskNotice = 'browser_not_ready'

interface AskBase {
  readonly key: AskKey
  readonly chatId: string
  readonly toolUseId: string
  readonly askedAt: number
  readonly recovered: boolean
  readonly notice: AskNotice | null
}

interface AskShapes {
  readonly listing: { readonly input: ConfirmListingInput; readonly phase: 'asking' }
  readonly resolve: { readonly input: RequestHandoffInput; readonly phase: 'asking' | 'taken_over' }
  readonly commit: { readonly input: RequestHandoffInput; readonly phase: 'asking' | 'taken_over' }
  readonly approve: { readonly input: RequestHandoffInput; readonly phase: 'asking' }
  readonly payment: { readonly input: StopAtPaymentInput; readonly phase: 'asking' | 'paying' }
}

export type AskOf<F extends AskFamily> = AskBase & { readonly family: F } & AskShapes[F]

export type OpenAsk = { readonly [F in AskFamily]: AskOf<F> }[AskFamily]

export function openAskOf(request: ControlRequest, at: number): OpenAsk | null {
  const base: AskBase = {
    key: askKey(request.chatId, request.toolUseId),
    chatId: request.chatId,
    toolUseId: request.toolUseId,
    askedAt: at,
    recovered: request.recovered,
    notice: null,
  }
  switch (request.tool) {
    case 'confirm_listing':
      return request.input.verdict === 'exact' ? null : { ...base, family: 'listing', input: request.input, phase: 'asking' }
    case 'stop_at_payment':
      return { ...base, family: 'payment', input: request.input, phase: 'asking' }
    case 'request_handoff':
      return { ...base, family: handoffFamily(request.input), input: request.input, phase: 'asking' }
  }
}

export type ModeOwner =
  | { readonly kind: 'ask'; readonly key: AskKey; readonly choice: Choice }
  | { readonly kind: 'free' }
  | { readonly kind: 'handback' }
  | { readonly kind: 'start'; readonly key: StartKey }
  | { readonly kind: 'mount' }

export interface ModeCall {
  readonly seq: number
  readonly call: 'read' | 'take_over' | 'resume'
  readonly owner: ModeOwner
  readonly event?: NativeMode
}

export interface FeedLine {
  readonly toolUseId: string
  readonly statusLine: string
  readonly outcome: ActionStatus
}

export interface ChatSlice {
  readonly task: TaskState | null
  readonly feedTaskId: string | null
  readonly feed: readonly FeedLine[]
  readonly seenStepId: string | null
}

export type ConsentGrant = 'loading' | 'absent' | 'granted'

export interface ConsentState {
  readonly grant: ConsentGrant
  readonly openFor: StartKey | null
  readonly noticeReady: boolean
}

export type StartFailure =
  | Exclude<StartOutcome, { readonly kind: 'started' } | { readonly kind: 'cancelled' }>
  | { readonly kind: 'cancel_failed' }
  | { readonly kind: 'consent_unavailable' }
  | { readonly kind: 'consent_save_failed' }

export type StartPhase =
  | { readonly kind: 'idle'; readonly failure: StartFailure | null }
  | { readonly kind: 'starting'; readonly request: StartRequest; readonly wait: 'consent' | 'mode' | 'worker' }
  | { readonly kind: 'cancelling' }
  | { readonly kind: 'done'; readonly outcome: 'started' | 'cancelled' | 'cancel_late' }

export type UserHold = { readonly kind: 'free' } | { readonly kind: 'stopped'; readonly chatId: string }

export type Control = { readonly mode: 'agent' } | { readonly mode: 'unknown' } | { readonly mode: 'user'; readonly hold: UserHold | null }

export interface AgentUiState {
  readonly agent: AgentPhase
  readonly control: Control
  readonly modeCall: ModeCall | null
  readonly modeSeq: number
  readonly freeNotice: AskNotice | null
  readonly asks: readonly OpenAsk[]
  readonly knownChats: readonly string[]
  readonly activeChat: string | null
  readonly chats: ReadonlyMap<string, ChatSlice>
  readonly route: string | null
  readonly consent: ConsentState
  readonly starts: ReadonlyMap<StartKey, StartPhase>
}

export type UiAction =
  | { readonly type: 'choose'; readonly key: AskKey; readonly choice: Choice }
  | { readonly type: 'free_take_over' }
  | { readonly type: 'free_resume' }
  | { readonly type: 'start_tapped'; readonly chatId: string; readonly toolUseId: string }
  | { readonly type: 'cancel_tapped'; readonly chatId: string; readonly toolUseId: string }
  | { readonly type: 'consent_agreed' }
  | { readonly type: 'consent_declined' }
  | { readonly type: 'route_focused'; readonly chatId: string }
  | { readonly type: 'route_blurred'; readonly chatId: string }

export interface ChatRead {
  readonly chatId: string
  readonly task: TaskState | null
  readonly step: StepView | null
}

export type SystemEvent =
  | { readonly type: 'ask_opened'; readonly request: ControlRequest }
  | { readonly type: 'ask_aborted'; readonly key: AskKey }
  | { readonly type: 'snapshot'; readonly agent: AgentPhase; readonly chats: readonly ChatRead[] }
  | { readonly type: 'chats_known'; readonly chatIds: readonly string[]; readonly activeChatId: string | null }
  | { readonly type: 'view_mounted' }
  | { readonly type: 'mode_changed'; readonly mode: NativeMode }
  | { readonly type: 'mode_replied'; readonly seq: number; readonly reply: ModeReply }
  | { readonly type: 'consent_loaded'; readonly granted: boolean }
  | { readonly type: 'consent_saved'; readonly ok: boolean }
  | { readonly type: 'start_settled'; readonly key: StartKey; readonly chatId: string; readonly outcome: StartOutcome }
  | { readonly type: 'cancel_settled'; readonly key: StartKey; readonly outcome: CancelStartOutcome }

export type AgentUiEvent = (UiAction | SystemEvent) & { readonly at: number }

export type AgentUiEffect =
  | { readonly type: 'answer'; readonly key: AskKey; readonly answer: ControlAnswer }
  | { readonly type: 'take_over'; readonly seq: number }
  | { readonly type: 'resume'; readonly seq: number }
  | { readonly type: 'read_mode'; readonly seq: number }
  | { readonly type: 'start'; readonly key: StartKey; readonly request: StartRequest }
  | { readonly type: 'cancel_start'; readonly key: StartKey; readonly chatId: string; readonly toolUseId: string }
  | { readonly type: 'save_consent' }
  | { readonly type: 'open_run'; readonly chatId: string }

export interface Reduced {
  readonly state: AgentUiState
  readonly effects: readonly AgentUiEffect[]
}

export const MAX_USER_MS = 86_400_000
export const FEED_LIMIT = 50

export function initialState(noticeReady: boolean): AgentUiState {
  return {
    agent: 'running',
    control: { mode: 'unknown' },
    modeCall: null,
    modeSeq: 0,
    freeNotice: null,
    asks: [],
    knownChats: [],
    activeChat: null,
    chats: new Map(),
    route: null,
    consent: { grant: 'loading', openFor: null, noticeReady },
    starts: new Map(),
  }
}

export function choicesOf(_state: AgentUiState, ask: OpenAsk): readonly Choice[] {
  switch (ask.family) {
    case 'listing':
      return ['accept', 'reject', 'end']
    case 'approve':
      return ['approve', 'decline', 'end']
    case 'resolve':
      return [ask.phase === 'asking' ? 'take_over' : 'resume', 'cannot', 'end']
    case 'commit':
      return [ask.phase === 'asking' ? 'take_over' : 'resume', 'end']
    case 'payment':
      if (ask.phase === 'paying') return ['paid', 'not_paid', 'give_back']
      return ask.recovered ? ['paid', 'not_paid', 'pay'] : ['pay', 'do_not_buy']
  }
}

function needsModeCall(ask: OpenAsk, choice: Choice): boolean {
  const rule = ruleOf(ask.family, choice)
  return rule !== null && (rule.kind === 'mode' || rule.before === 'resume_required')
}

export function canChoose(state: AgentUiState, ask: OpenAsk, choice: Choice): boolean {
  return choicesOf(state, ask).includes(choice) && (state.modeCall === null || !needsModeCall(ask, choice))
}

function enabledOf(state: AgentUiState, ask: OpenAsk): readonly Choice[] {
  return choicesOf(state, ask).filter((choice) => canChoose(state, ask, choice))
}

function userMs(askedAt: number, at: number): number {
  return Math.min(MAX_USER_MS, Math.max(0, Math.round(at - askedAt)))
}

function handoffAnswer(ask: AskBase & { readonly input: RequestHandoffInput }, outcome: RequestHandoffResult['outcome'], at: number): ControlAnswer {
  const answer = { tool: 'request_handoff', outcome, user_ms: userMs(ask.askedAt, at) } as const
  return ask.input.kind === 'outside_host' && outcome === 'approved' && ask.input.host !== undefined ? { ...answer, host_approved: ask.input.host } : answer
}

type AnswerBuilders = { readonly [F in AskFamily]: (ask: AskOf<F>, outcome: FamilyOutcomes[F], at: number) => ControlAnswer }

const ANSWER_BUILDERS: AnswerBuilders = {
  listing: (_ask, outcome) => ({ tool: 'confirm_listing', decision: outcome }),
  resolve: handoffAnswer,
  commit: handoffAnswer,
  approve: handoffAnswer,
  payment: (_ask, outcome) => ({ tool: 'stop_at_payment', outcome }),
}

export function answerOf<F extends AskFamily>(ask: AskOf<F>, outcome: FamilyOutcomes[F], at: number): ControlAnswer {
  const build: AnswerBuilders[F] = ANSWER_BUILDERS[ask.family]
  return build(ask, outcome, at)
}

const EMPTY_SLICE: ChatSlice = { task: null, feedTaskId: null, feed: [], seenStepId: null }

function unchanged(state: AgentUiState): Reduced {
  return { state, effects: [] }
}

function ruleOf(family: AskFamily, choice: Choice): Rule<AskFamily> | null {
  const table: { readonly [C in Choice]?: Rule<AskFamily> } = ANSWER_TABLE[family]
  return table[choice] ?? null
}

const MODE_EFFECT = { read: 'read_mode', take_over: 'take_over', resume: 'resume' } as const satisfies {
  readonly [C in ModeCall['call']]: AgentUiEffect['type']
}

function openMode(state: AgentUiState, call: ModeCall['call'], owner: ModeOwner): Reduced {
  const seq = state.modeSeq + 1
  return { state: { ...state, modeSeq: seq, modeCall: { seq, call, owner } }, effects: [{ type: MODE_EFFECT[call], seq }] }
}

function held(ask: OpenAsk): OpenAsk {
  switch (ask.family) {
    case 'resolve':
    case 'commit':
      return { ...ask, phase: 'taken_over' }
    case 'payment':
      return { ...ask, phase: 'paying' }
    case 'listing':
    case 'approve':
      return ask
  }
}

function released(ask: OpenAsk): OpenAsk {
  return ask.phase === 'asking' ? ask : { ...ask, phase: 'asking' }
}

function isHeld(ask: OpenAsk): boolean {
  return ask.phase !== 'asking'
}

function replaceAsk(state: AgentUiState, next: OpenAsk): AgentUiState {
  return { ...state, asks: state.asks.map((ask) => (ask.key === next.key ? next : ask)) }
}

function withControl(state: AgentUiState, control: Control): AgentUiState {
  if (control.mode === 'user' || !state.asks.some(isHeld)) return { ...state, control }
  return { ...state, control, asks: state.asks.map(released) }
}

function withMode(state: AgentUiState, mode: NativeMode): AgentUiState {
  if (mode === 'agent') return withControl(state, { mode: 'agent' })
  return state.control.mode === 'user' ? state : withControl(state, { mode: 'user', hold: null })
}

function userHold(state: AgentUiState): UserHold | null {
  return state.control.mode === 'user' ? state.control.hold : null
}

function withHold(state: AgentUiState, hold: UserHold | null): AgentUiState {
  return withControl(state, { mode: 'user', hold })
}

function holdAsk(state: AgentUiState, ask: OpenAsk): AgentUiState {
  return withHold(replaceAsk(state, { ...held(ask), notice: null }), null)
}

function answered(state: AgentUiState, ask: OpenAsk, outcome: FamilyOutcomes[AskFamily], at: number): Reduced {
  const rest: AgentUiState = { ...state, asks: state.asks.filter((candidate) => candidate.key !== ask.key) }
  return {
    state: rest.control.mode === 'user' ? withHold(rest, null) : rest,
    effects: [{ type: 'answer', key: ask.key, answer: answerOf(ask, outcome, at) }],
  }
}

export const TAKES_USER_HOLD = {
  listing: false,
  approve: false,
  resolve: true,
  commit: true,
  payment: false,
} as const satisfies { readonly [F in AskFamily]: boolean }

function askAborted(state: AgentUiState, key: AskKey): Reduced {
  const ask = state.asks.find((candidate) => candidate.key === key)
  if (ask === undefined) return unchanged(state)
  const rest: AgentUiState = { ...state, asks: state.asks.filter((candidate) => candidate.key !== key) }
  return unchanged(isHeld(ask) ? withHold(rest, { kind: 'stopped', chatId: ask.chatId }) : rest)
}

function canFreeResume(state: AgentUiState): boolean {
  return state.modeCall === null && userHold(state) !== null
}

function freeResume(state: AgentUiState): Reduced {
  const hold = userHold(state)
  if (!canFreeResume(state) || hold === null) return unchanged(state)
  return hold.kind === 'free' ? openMode(state, 'resume', { kind: 'free' }) : unchanged(withHold(state, null))
}

function takesUserHold(ask: OpenAsk): boolean {
  return ask.phase === 'asking' && TAKES_USER_HOLD[ask.family]
}

function askOpened(state: AgentUiState, request: ControlRequest, at: number): Reduced {
  const key = askKey(request.chatId, request.toolUseId)
  if (state.asks.some((ask) => ask.key === key)) return unchanged(state)
  const ask = openAskOf(request, at)
  if (ask === null) return { state, effects: [{ type: 'answer', key, answer: { tool: 'confirm_listing', decision: 'auto_accepted' } }] }
  const appended: AgentUiState = { ...state, asks: [...state.asks, ask] }
  if (userHold(state) !== null && takesUserHold(ask)) return unchanged(holdAsk(appended, ask))
  return unchanged(appended)
}

function choose(state: AgentUiState, key: AskKey, choice: Choice, at: number): Reduced {
  const ask = state.asks.find((candidate) => candidate.key === key)
  if (ask === undefined || !canChoose(state, ask, choice)) return unchanged(state)
  const rule = ruleOf(ask.family, choice)
  if (rule === null) return unchanged(state)
  if (rule.kind === 'mode') return openMode(state, rule.call, { kind: 'ask', key, choice })
  if (rule.before === 'resume_required') return openMode(state, 'resume', { kind: 'ask', key, choice })
  return answered(state, ask, rule.outcome, at)
}

function modeIs(reply: ModeReply, mode: NativeMode): boolean {
  return reply.kind === 'mode' && reply.mode === mode
}

function askReplied(state: AgentUiState, owner: Extract<ModeOwner, { readonly kind: 'ask' }>, reply: ModeReply, at: number): Reduced {
  const ask = state.asks.find((candidate) => candidate.key === owner.key)
  const rule = ask === undefined ? null : ruleOf(ask.family, owner.choice)
  if (ask === undefined || rule === null) return unchanged(state)
  if (rule.kind === 'answer') {
    if (modeIs(reply, 'agent')) return answered(state, ask, rule.outcome, at)
    return unchanged(replaceAsk(state, { ...ask, notice: 'browser_not_ready' }))
  }
  if (rule.call === 'take_over') {
    if (modeIs(reply, 'user')) return unchanged(holdAsk(state, ask))
    return unchanged(replaceAsk(state, { ...ask, notice: 'browser_not_ready' }))
  }
  if (modeIs(reply, 'agent')) return unchanged(replaceAsk(state, { ...released(ask), notice: null }))
  return unchanged(replaceAsk(state, { ...ask, notice: 'browser_not_ready' }))
}

function ownerReplied(state: AgentUiState, call: ModeCall, judged: ModeReply, touched: boolean, at: number): Reduced {
  const owner = call.owner
  switch (owner.kind) {
    case 'mount':
      return unchanged(judged.kind === 'mode' ? state : withControl(state, { mode: 'unknown' }))
    case 'handback':
      return unchanged(state.control.mode === 'agent' || touched ? state : withControl(state, { mode: 'unknown' }))
    case 'start':
      return unchanged(modeIs(judged, 'agent') ? state : startNotReady(state, owner.key))
    case 'free':
      if (call.call === 'take_over') return unchanged(modeIs(judged, 'user') ? { ...withHold(state, { kind: 'free' }), freeNotice: null } : { ...state, freeNotice: 'browser_not_ready' })
      if (call.call === 'resume') return unchanged(modeIs(judged, 'agent') ? { ...state, freeNotice: null } : { ...state, freeNotice: 'browser_not_ready' })
      return unchanged(state)
    case 'ask':
      return askReplied(state, owner, judged, at)
  }
}

const CALL_TARGET = { read: null, take_over: 'user', resume: 'agent' } as const satisfies { readonly [C in ModeCall['call']]: NativeMode | null }

function newerAction(call: ModeCall): NativeMode | null {
  return call.event === undefined || call.event === CALL_TARGET[call.call] ? null : call.event
}

function learnedMode(call: ModeCall, newer: NativeMode | null, reply: ModeReply): NativeMode | null {
  if (newer !== null) return newer
  if (reply.kind === 'mode') return reply.mode
  return call.event ?? null
}

function modeReplied(state: AgentUiState, seq: number, reply: ModeReply, at: number): Reduced {
  const call = state.modeCall
  if (call === null || call.seq !== seq) return unchanged(state)
  const newer = newerAction(call)
  const judged: ModeReply = newer === null ? reply : { kind: 'mode', mode: newer }
  const learned = learnedMode(call, newer, reply)
  const replied: AgentUiState = { ...state, modeCall: null }
  const owned = ownerReplied(learned === null ? replied : withMode(replied, learned), call, judged, newer === 'user', at)
  if (newer !== 'user' || holdsUser(owned.state)) return owned
  return { state: takenOver(owned.state), effects: owned.effects }
}

function takenOver(state: AgentUiState): AgentUiState {
  const target = state.asks.find(takesUserHold)
  return target === undefined ? withHold(state, { kind: 'free' }) : holdAsk(state, target)
}

function modeChanged(state: AgentUiState, mode: NativeMode): Reduced {
  const call = state.modeCall
  if (mode === (call?.event ?? state.control.mode)) return unchanged(state)
  if (call !== null) return unchanged({ ...state, modeCall: { ...call, event: mode } })
  if (mode === 'agent') return unchanged(withControl(state, { mode: 'agent' }))
  return unchanged(takenOver(state))
}

function canFreeTakeOver(state: AgentUiState, chatId: string): boolean {
  const presentation = presentationOf(state)
  const watched = presentation.kind === 'watch' && presentation.chatId === chatId
  return watched && state.modeCall === null && state.control.mode !== 'user' && surfaceOf(state).kind === 'none'
}

function freeTakeOver(state: AgentUiState): Reduced {
  const presentation = presentationOf(state)
  if (presentation.kind !== 'watch' || !canFreeTakeOver(state, presentation.chatId)) return unchanged(state)
  return openMode(state, 'take_over', { kind: 'free' })
}

function stepOutcome(step: StepView): ActionStatus {
  return step.results.find((result) => result.status !== 'ok')?.status ?? 'ok'
}

function sliceOf(slice: ChatSlice, read: ChatRead): ChatSlice {
  const taskId = read.task?.task_id ?? null
  if (taskId !== slice.feedTaskId) return { task: read.task, feedTaskId: taskId, feed: [], seenStepId: read.step?.toolUseId ?? null }
  const current = read.task === slice.task ? slice : { ...slice, task: read.task }
  if (read.step === null || read.step.toolUseId === slice.seenStepId) return current
  const line: FeedLine = { toolUseId: read.step.toolUseId, statusLine: read.step.statusLine, outcome: stepOutcome(read.step) }
  return { ...current, feed: [...current.feed, line].slice(-FEED_LIMIT), seenStepId: read.step.toolUseId }
}

function snapshot(state: AgentUiState, agent: AgentPhase, reads: readonly ChatRead[]): Reduced {
  let chats: Map<string, ChatSlice> | null = null
  for (const read of reads) {
    const slice = (chats ?? state.chats).get(read.chatId) ?? EMPTY_SLICE
    const next = sliceOf(slice, read)
    if (next === slice) continue
    chats ??= new Map(state.chats)
    chats.set(read.chatId, next)
  }
  const consent = agent !== 'running' && state.consent.openFor !== null ? { ...state.consent, openFor: null } : state.consent
  if (chats === null && agent === state.agent && consent === state.consent) return unchanged(state)
  return unchanged({ ...state, agent, chats: chats ?? state.chats, consent })
}

function sameChats(state: AgentUiState, chatIds: readonly string[], activeChatId: string | null): boolean {
  return state.activeChat === activeChatId && state.knownChats.length === chatIds.length && state.knownChats.every((chatId, i) => chatId === chatIds[i])
}

function rowOf(state: AgentUiState, event: AgentUiEvent): Reduced {
  switch (event.type) {
    case 'ask_opened':
      return askOpened(state, event.request, event.at)
    case 'ask_aborted':
      return askAborted(state, event.key)
    case 'choose':
      return choose(state, event.key, event.choice, event.at)
    case 'mode_replied':
      return modeReplied(state, event.seq, event.reply, event.at)
    case 'mode_changed':
      return modeChanged(state, event.mode)
    case 'free_take_over':
      return freeTakeOver(state)
    case 'free_resume':
      return freeResume(state)
    case 'view_mounted':
      return state.modeCall === null ? openMode(state, 'read', { kind: 'mount' }) : unchanged(state)
    case 'snapshot':
      return snapshot(state, event.agent, event.chats)
    case 'chats_known':
      return sameChats(state, event.chatIds, event.activeChatId) ? unchanged(state) : unchanged({ ...state, knownChats: event.chatIds, activeChat: event.activeChatId })
    case 'route_focused':
      return state.route === event.chatId ? unchanged(state) : unchanged({ ...state, route: event.chatId })
    case 'route_blurred':
      return state.route === event.chatId ? unchanged({ ...state, route: null }) : unchanged(state)
    case 'start_tapped':
      return startTapped(state, event.chatId, event.toolUseId)
    case 'cancel_tapped':
      return cancelTapped(state, event.chatId, event.toolUseId)
    case 'consent_agreed':
      return consentAgreed(state)
    case 'consent_declined':
      return state.consent.openFor === null ? unchanged(state) : unchanged({ ...state, consent: { ...state.consent, openFor: null } })
    case 'consent_saved':
      return consentSaved(state, event.ok)
    case 'consent_loaded':
      return state.consent.grant === 'loading' ? unchanged({ ...state, consent: { ...state.consent, grant: event.granted ? 'granted' : 'absent' } }) : unchanged(state)
    case 'start_settled':
      return startSettled(state, event.key, event.chatId, event.outcome)
    case 'cancel_settled':
      return cancelSettled(state, event.key, event.outcome)
  }
}

function isIdle(phase: StartPhase | undefined): boolean {
  return phase === undefined || phase.kind === 'idle'
}

function withStart(state: AgentUiState, key: StartKey, phase: StartPhase): AgentUiState {
  const starts = new Map(state.starts)
  starts.set(key, phase)
  return { ...state, starts }
}

function openStartRequest(state: AgentUiState, chatId: string, toolUseId: string): StartRequest | null {
  const request = startRequestOf(chatId, state.chats.get(chatId)?.task ?? null)
  return request !== null && request.toolUseId === toolUseId ? request : null
}

function requestFor(state: AgentUiState, key: StartKey): StartRequest | null {
  for (const [chatId, slice] of state.chats) {
    const request = startRequestOf(chatId, slice.task)
    if (request !== null && startKey(chatId, request.toolUseId) === key) return request
  }
  return null
}

function startNotReady(state: AgentUiState, key: StartKey): AgentUiState {
  const phase = state.starts.get(key)
  return phase?.kind === 'starting' && phase.wait === 'mode' ? withStart(state, key, { kind: 'idle', failure: { kind: 'unavailable', reason: 'not_ready' } }) : state
}

function waitingFor(state: AgentUiState, wait: 'consent' | 'mode'): readonly (readonly [StartKey, StartRequest])[] {
  return [...state.starts].flatMap(([key, phase]) => (phase.kind === 'starting' && phase.wait === wait ? [[key, phase.request] as const] : []))
}

function withoutClosedStarts(state: AgentUiState): AgentUiState {
  return waitingFor(state, 'mode').reduce(
    (next, [key, request]) =>
      openStartRequest(next, request.chatId, request.toolUseId) === null ? withStart(next, key, { kind: 'idle', failure: { kind: 'unavailable', reason: 'no_open_start' } }) : next,
    state,
  )
}

function startsSent(reduced: Reduced): Reduced {
  if (reduced.state.agent !== 'running' || reduced.state.modeCall !== null) return reduced
  const state = withoutClosedStarts(reduced.state)
  const waiting = waitingFor(state, 'mode')
  const [first] = waiting
  if (first === undefined) return { state, effects: reduced.effects }
  if (state.control.mode !== 'agent') {
    const resume = openMode(state, 'resume', { kind: 'start', key: first[0] })
    return { state: resume.state, effects: [...reduced.effects, ...resume.effects] }
  }
  const sent = waiting.reduce((next, [key, request]) => withStart(next, key, { kind: 'starting', request, wait: 'worker' }), state)
  return { state: sent, effects: [...reduced.effects, ...waiting.map(([key, request]): AgentUiEffect => ({ type: 'start', key, request }))] }
}

function canStart(state: AgentUiState, chatId: string, toolUseId: string): boolean {
  const ready = state.agent === 'running' && state.consent.grant !== 'loading'
  return ready && openStartRequest(state, chatId, toolUseId) !== null && isIdle(state.starts.get(startKey(chatId, toolUseId)))
}

function canCancel(state: AgentUiState, key: StartKey): boolean {
  const phase = state.starts.get(key)
  return state.agent === 'running' && (isIdle(phase) || phase?.kind === 'starting')
}

function startTapped(state: AgentUiState, chatId: string, toolUseId: string): Reduced {
  const key = startKey(chatId, toolUseId)
  const request = openStartRequest(state, chatId, toolUseId)
  if (request === null || !canStart(state, chatId, toolUseId)) return unchanged(state)
  if (!state.consent.noticeReady) return unchanged(withStart(state, key, { kind: 'idle', failure: { kind: 'consent_unavailable' } }))
  if (state.consent.grant === 'absent') return unchanged({ ...state, consent: { ...state.consent, openFor: key } })
  return unchanged(withStart(state, key, { kind: 'starting', request, wait: 'mode' }))
}

function consentAgreed(state: AgentUiState): Reduced {
  const key = state.consent.openFor
  if (key === null) return unchanged(state)
  const closed: AgentUiState = { ...state, consent: { ...state.consent, openFor: null } }
  const request = requestFor(state, key)
  const next = request === null || !isIdle(state.starts.get(key)) ? closed : withStart(closed, key, { kind: 'starting', request, wait: 'consent' })
  return { state: next, effects: [{ type: 'save_consent' }] }
}

function consentSaved(state: AgentUiState, ok: boolean): Reduced {
  const waiting = waitingFor(state, 'consent')
  if (!ok) return unchanged(waiting.reduce((next, [key]) => withStart(next, key, { kind: 'idle', failure: { kind: 'consent_save_failed' } }), state))
  const granted: AgentUiState = { ...state, consent: { ...state.consent, grant: 'granted' } }
  return unchanged(waiting.reduce((next, [key, request]) => withStart(next, key, { kind: 'starting', request, wait: 'mode' }), granted))
}

function startSettled(state: AgentUiState, key: StartKey, chatId: string, outcome: StartOutcome): Reduced {
  const phase = state.starts.get(key)
  switch (outcome.kind) {
    case 'started': {
      if (phase === undefined || phase.kind === 'done') return unchanged(state)
      const next = withStart(state, key, { kind: 'done', outcome: phase.kind === 'starting' ? 'started' : 'cancel_late' })
      return { state: next, effects: [{ type: 'open_run', chatId }] }
    }
    case 'cancelled':
      return phase?.kind === 'starting' || phase?.kind === 'cancelling' ? unchanged(withStart(state, key, { kind: 'done', outcome: 'cancelled' })) : unchanged(state)
    case 'refused':
    case 'unavailable':
      return phase?.kind === 'starting' ? unchanged(withStart(state, key, { kind: 'idle', failure: outcome })) : unchanged(state)
  }
}

function cancelTapped(state: AgentUiState, chatId: string, toolUseId: string): Reduced {
  const key = startKey(chatId, toolUseId)
  if (!canCancel(state, key)) return unchanged(state)
  const cancelling = withStart(state, key, { kind: 'cancelling' })
  const next = state.consent.openFor === key ? { ...cancelling, consent: { ...cancelling.consent, openFor: null } } : cancelling
  return { state: next, effects: [{ type: 'cancel_start', key, chatId, toolUseId }] }
}

const CANCEL_PHASE = {
  cancelled: { kind: 'done', outcome: 'cancelled' },
  already_answered: { kind: 'idle', failure: null },
  unavailable: { kind: 'idle', failure: { kind: 'cancel_failed' } },
} as const satisfies { readonly [O in CancelStartOutcome]: StartPhase }

function cancelSettled(state: AgentUiState, key: StartKey, outcome: CancelStartOutcome): Reduced {
  return state.starts.get(key)?.kind === 'cancelling' ? unchanged(withStart(state, key, CANCEL_PHASE[outcome])) : unchanged(state)
}

function watchedStatus(state: AgentUiState, chatId: string): boolean {
  const status = state.chats.get(chatId)?.task?.status
  return status !== undefined && STATUS_RULES[status].watch
}

function liveChat(state: AgentUiState): string | null {
  if (state.route !== null && watchedStatus(state, state.route)) return state.route
  return state.knownChats.find((chatId) => watchedStatus(state, chatId)) ?? null
}

function holdsUser(state: AgentUiState): boolean {
  const hold = userHold(state)
  return state.asks.some(isHeld) || hold?.kind === 'stopped' || (hold?.kind === 'free' && liveChat(state) !== null)
}

function handedBack(reduced: Reduced): Reduced {
  const state = reduced.state
  if (state.agent !== 'running' || state.control.mode !== 'user' || state.modeCall !== null || holdsUser(state)) return reduced
  const handback = openMode(state, 'resume', { kind: 'handback' })
  return { state: handback.state, effects: [...handback.effects, ...reduced.effects] }
}

export function reduceAgentUi(state: AgentUiState, event: AgentUiEvent): Reduced {
  return startsSent(handedBack(rowOf(state, event)))
}

export type ComposerLock = 'start_open' | 'shopping'

export const STATUS_RULES = {
  created: { lock: 'start_open', watch: false },
  running: { lock: 'shopping', watch: true },
  needs_user: { lock: 'shopping', watch: true },
  at_payment: { lock: 'shopping', watch: true },
  user_paying: { lock: 'shopping', watch: true },
  awaiting_confirmation: { lock: null, watch: false },
  ordered: { lock: null, watch: false },
  abandoned: { lock: null, watch: false },
  aborted: { lock: null, watch: false },
  expired: { lock: null, watch: false },
  failed: { lock: null, watch: false },
} as const satisfies { readonly [S in TaskStatus]: { readonly lock: ComposerLock | null; readonly watch: boolean } }

export type Presentation =
  | { readonly kind: 'hidden' }
  | { readonly kind: 'watch'; readonly chatId: string }
  | { readonly kind: 'take_over'; readonly chatId: string; readonly ask: AskKey | null }
  | { readonly kind: 'paying'; readonly chatId: string; readonly ask: AskKey }

export function presentationOf(state: AgentUiState): Presentation {
  const resuming = state.modeCall?.call === 'resume'
  const owned = resuming ? undefined : state.asks.find(isHeld)
  if (owned !== undefined) return owned.phase === 'paying' ? { kind: 'paying', chatId: owned.chatId, ask: owned.key } : { kind: 'take_over', chatId: owned.chatId, ask: owned.key }
  const hold = resuming ? null : userHold(state)
  if (hold?.kind === 'stopped') return { kind: 'take_over', chatId: hold.chatId, ask: null }
  const live = liveChat(state)
  if (hold?.kind === 'free' && live !== null) return { kind: 'take_over', chatId: live, ask: null }
  if (state.route !== null && watchedStatus(state, state.route)) return { kind: 'watch', chatId: state.route }
  return { kind: 'hidden' }
}

export interface LayerInput {
  readonly presentation: Presentation
  readonly resuming: boolean
}

export function layerOf(state: AgentUiState): LayerInput {
  return { presentation: presentationOf(state), resuming: state.modeCall?.call === 'resume' }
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
    }

export function surfaceOf(state: AgentUiState): Surface {
  if (state.consent.openFor !== null) return { kind: 'consent' }
  const presentation = presentationOf(state)
  if (presentation.kind === 'paying' || (presentation.kind === 'take_over' && presentation.ask !== null)) return { kind: 'none' }
  const ask = state.asks.find((candidate) => candidate.phase === 'asking')
  if (ask === undefined) return { kind: 'none' }
  return {
    kind: 'ask',
    ask,
    task: state.chats.get(ask.chatId)?.task ?? null,
    choices: choicesOf(state, ask),
    pending: state.modeCall !== null,
    enabled: enabledOf(state, ask),
    elsewhere: ask.chatId !== (state.route ?? state.activeChat),
  }
}

export type Banner =
  | { readonly kind: 'ask'; readonly ask: OpenAsk; readonly choices: readonly Choice[]; readonly pending: boolean; readonly enabled: readonly Choice[] }
  | { readonly kind: 'free'; readonly canResume: boolean; readonly notice: AskNotice | null; readonly stopped: boolean }

function askBanner(state: AgentUiState, ask: OpenAsk): Banner {
  return { kind: 'ask', ask, choices: choicesOf(state, ask), pending: state.modeCall !== null, enabled: enabledOf(state, ask) }
}

function resumingAsk(state: AgentUiState): OpenAsk | null {
  const call = state.modeCall
  if (call === null || call.call !== 'resume' || call.owner.kind !== 'ask') return null
  const key = call.owner.key
  return state.asks.find((ask) => ask.key === key && isHeld(ask)) ?? null
}

export function bannerOf(state: AgentUiState): Banner | null {
  const resuming = resumingAsk(state)
  if (resuming !== null) return askBanner(state, resuming)
  const presentation = presentationOf(state)
  if (presentation.kind === 'hidden' || presentation.kind === 'watch') return null
  if (presentation.ask === null) return { kind: 'free', canResume: canFreeResume(state), notice: state.freeNotice, stopped: userHold(state)?.kind === 'stopped' }
  const ask = state.asks.find((candidate) => candidate.key === presentation.ask)
  return ask === undefined ? null : askBanner(state, ask)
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

function lowerInr(a: number, b: number): number {
  return toPaise(a) <= toPaise(b) ? a : b
}

function defaultTotalLimit(task: TaskState): number {
  return lowerInr(DEFAULT_TASK_SETTINGS.max_total_inr, task.spec.caps.max_total_inr)
}

export function totalLimitOf(task: TaskState): number {
  return task.settings?.max_total_inr ?? defaultTotalLimit(task)
}

export function agentTargetOf(task: TaskState): Target | null {
  const granted = task.start_grant?.target_id
  const targets = task.spec.targets
  return targets.find((target) => granted !== undefined && target.targetId === granted) ?? targets.find((target) => target.policyMode === 'agent') ?? null
}

export function startRequestOf(chatId: string, task: TaskState | null): StartRequest | null {
  if (task === null || task.status !== 'created' || task.pending?.phase !== 'start' || task.start_grant !== undefined) return null
  const target = agentTargetOf(task)
  if (target === null) return null
  return { chatId, toolUseId: task.pending.tool_use_id, targetId: target.targetId, settings: { ...DEFAULT_TASK_SETTINGS, max_total_inr: defaultTotalLimit(task) } }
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

export function composerLockOf(state: AgentUiState, chatId: string): ComposerLock | null {
  const task = state.chats.get(chatId)?.task ?? null
  return task === null ? null : STATUS_RULES[task.status].lock
}

export function chatsToRead(state: AgentUiState): readonly string[] {
  const route = state.route === null ? [] : [state.route]
  return [...new Set([...state.knownChats, ...state.asks.map((ask) => ask.chatId), ...route])]
}

export const PAYMENT_FLAGS = ['total_over_limit', 'unit_over_cap', 'quantity_differs', 'total_differs_from_lines'] as const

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
    quantity_differs: task !== null && input.lines.reduce((sum, line) => sum + line.quantity, 0) !== task.spec.caps.quantity,
    total_differs_from_lines: Math.abs(lines - total) > LINE_GAP_PAISE,
  }
  return PAYMENT_FLAGS.filter((flag) => raised[flag])
}

export const WATCH_FRACTION = 0.55

export type HiddenPlacement = 'transparent' | 'offscreen'

export const HIDDEN_PLACEMENT: HiddenPlacement = 'transparent'

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface LayerFrame {
  readonly opacity: 0 | 1
  readonly touches: boolean
  readonly accessible: boolean
  readonly clip: Rect
  readonly view: Rect
  readonly banner: boolean
}

export function frameOf(
  layer: LayerInput,
  screen: { readonly width: number; readonly height: number },
  insets: { readonly top: number; readonly bottom: number },
  bannerHeight: number,
  hidden: HiddenPlacement = HIDDEN_PLACEMENT,
): LayerFrame {
  const width = screen.width
  const below = screen.height - insets.top
  const touches = !layer.resuming
  const page: Rect = { x: 0, y: 0, width, height: below }
  switch (layer.presentation.kind) {
    case 'hidden':
      return hidden === 'transparent'
        ? { opacity: 0, touches: false, accessible: false, clip: { x: 0, y: insets.top, width, height: below }, view: page, banner: false }
        : { opacity: 1, touches: false, accessible: false, clip: { x: width, y: insets.top, width, height: below }, view: page, banner: false }
    case 'watch':
      return { opacity: 1, touches: false, accessible: false, clip: { x: 0, y: insets.top, width, height: watchHeight(screen, insets) }, view: page, banner: false }
    case 'take_over':
    case 'paying':
      return {
        opacity: 1,
        touches,
        accessible: true,
        clip: { x: 0, y: 0, width, height: screen.height },
        view: { x: 0, y: insets.top + bannerHeight, width, height: screen.height - insets.top - bannerHeight - insets.bottom },
        banner: true,
      }
  }
}

export function watchHeight(screen: { readonly height: number }, insets: { readonly top: number }): number {
  return Math.round((screen.height - insets.top) * WATCH_FRACTION)
}
