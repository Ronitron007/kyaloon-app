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
import type { ChoreRead, ModeReply, ModeStamp } from '../../agent/browser/agentBrowser'
import type { AgentPhase, CancelStartOutcome, ControlAnswer, ControlRequest, StartOutcome, StartRequest, StepView } from '../../agent/client'
import type { ChoreWatch } from './agent-ui-hand-back'
import type { DockKey } from './agent-ui-select'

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

const HANDOFF_FAMILY = {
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

type HandoffFamilies = typeof HANDOFF_FAMILY

export type ResolveKind = { readonly [K in keyof HandoffFamilies]: HandoffFamilies[K] extends 'resolve' ? K : never }[keyof HandoffFamilies]

const APPROVAL_FAMILY = {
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

export type HeldChoice = Exclude<Choice, 'pay' | 'take_over' | 'accept' | 'reject' | 'approve' | 'decline' | 'do_not_buy'>

const HELD_CHOICE = {
  end: true,
  resume: true,
  cannot: true,
  give_back: true,
  paid: true,
  not_paid: true,
  pay: false,
  take_over: false,
  accept: false,
  reject: false,
  approve: false,
  decline: false,
  do_not_buy: false,
} as const satisfies { readonly [C in Choice]: C extends HeldChoice ? true : false }

export function isHeldChoice(choice: Choice): choice is HeldChoice {
  return HELD_CHOICE[choice]
}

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

export type HandoffAskInput =
  | (RequestHandoffInput & { readonly kind: Exclude<HandoffKind, 'approval'> })
  | (RequestHandoffInput & { readonly kind: 'approval'; readonly approval: ApprovalKind })

function handoffAskInput(input: RequestHandoffInput): HandoffAskInput | null {
  if (input.kind !== 'approval') return { ...input, kind: input.kind }
  const approval = input.approval
  return approval === undefined ? null : { ...input, kind: 'approval', approval }
}

function handoffFamily(input: HandoffAskInput): 'resolve' | 'commit' | 'approve' {
  return input.kind === 'approval' ? APPROVAL_FAMILY[input.approval] : HANDOFF_FAMILY[input.kind]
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

type ListingAskInput = ConfirmListingInput & { readonly verdict: Exclude<ListingVerdict, 'exact'> }

interface AskShapes {
  readonly listing: { readonly input: ListingAskInput; readonly phase: 'asking' }
  readonly resolve: { readonly input: HandoffAskInput; readonly phase: 'asking' | 'taken_over' }
  readonly commit: { readonly input: HandoffAskInput; readonly phase: 'asking' | 'taken_over' }
  readonly approve: { readonly input: HandoffAskInput; readonly phase: 'asking' }
  readonly payment: { readonly input: StopAtPaymentInput; readonly phase: 'asking' | 'paying' }
}

export type AskOf<F extends AskFamily> = AskBase & { readonly family: F } & AskShapes[F]

export type OpenAsk = { readonly [F in AskFamily]: AskOf<F> }[AskFamily]

export function askOrAnswerOf(request: ControlRequest, at: number): OpenAsk | ControlAnswer {
  const base: AskBase = {
    key: askKey(request.chatId, request.toolUseId),
    chatId: request.chatId,
    toolUseId: request.toolUseId,
    askedAt: at,
    recovered: request.recovered,
    notice: null,
  }
  switch (request.tool) {
    case 'confirm_listing': {
      const verdict = request.input.verdict
      return verdict === 'exact' ? { tool: 'confirm_listing', decision: 'auto_accepted' } : { ...base, family: 'listing', input: { ...request.input, verdict }, phase: 'asking' }
    }
    case 'stop_at_payment':
      return { ...base, family: 'payment', input: request.input, phase: 'asking' }
    case 'request_handoff': {
      const input = handoffAskInput(request.input)
      return input === null ? { tool: 'request_handoff', outcome: 'declined', user_ms: 0 } : { ...base, family: handoffFamily(input), input, phase: 'asking' }
    }
  }
}

export type ModeOwner =
  | { readonly kind: 'ask'; readonly key: AskKey; readonly chatId: string; readonly choice: Choice }
  | { readonly kind: 'free'; readonly chatId: string }
  | { readonly kind: 'handback' }
  | { readonly kind: 'start'; readonly key: StartKey }
  | { readonly kind: 'mount' }

export interface ModeCall {
  readonly seq: number
  readonly call: 'read' | 'take_over' | 'resume'
  readonly owner: ModeOwner
  readonly event?: ModeStamp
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
  | { readonly kind: 'starting'; readonly wait: 'consent' | 'mode'; readonly chatId: string; readonly toolUseId: string }
  | { readonly kind: 'starting'; readonly wait: 'worker' }
  | { readonly kind: 'cancelling' }
  | { readonly kind: 'done'; readonly outcome: 'started' | 'cancelled' | 'cancel_late' }

export interface UserHold {
  readonly kind: 'free' | 'stopped'
  readonly chatId: string
}

export type Control = { readonly mode: 'agent' } | { readonly mode: 'unknown' } | { readonly mode: 'user'; readonly hold: UserHold | null }

export const SWAP_INERT_MS = 300

export interface DockState {
  readonly panel: { readonly key: DockKey; readonly openedAt: number } | null
  readonly closedAt: number | null
  readonly tucked: DockKey | null
  readonly minimised: AskKey | null
  readonly shownAt: number | null
}

const CLOSED_DOCK: DockState = { panel: null, closedAt: null, tucked: null, minimised: null, shownAt: null }

export interface AgentUiState {
  readonly agent: AgentPhase
  readonly control: Control
  readonly modeCall: ModeCall | null
  readonly modeSeq: number
  readonly modeGen: number
  readonly freeNotice: AskNotice | null
  readonly asks: readonly OpenAsk[]
  readonly knownChats: readonly string[]
  readonly activeChat: string | null
  readonly chats: ReadonlyMap<string, ChatSlice>
  readonly route: string | null
  readonly consent: ConsentState
  readonly starts: ReadonlyMap<StartKey, StartPhase>
  readonly chore: ChoreWatch | null
  readonly choreSeq: number
  readonly dock: DockState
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
  | { readonly type: 'keep_control'; readonly key: AskKey }
  | { readonly type: 'dock_toggled' }
  | { readonly type: 'dock_closed' }
  | { readonly type: 'watch_tapped' }
  | { readonly type: 'page_tucked' }
  | { readonly type: 'page_shown'; readonly chatId: string }
  | { readonly type: 'ask_minimised'; readonly key: AskKey }
  | { readonly type: 'ask_restored'; readonly key: AskKey }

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
  | { readonly type: 'mode_changed'; readonly mode: NativeMode; readonly gen: number }
  | { readonly type: 'mode_replied'; readonly seq: number; readonly reply: ModeReply }
  | { readonly type: 'consent_loaded'; readonly granted: boolean }
  | { readonly type: 'consent_saved'; readonly ok: boolean }
  | { readonly type: 'start_settled'; readonly key: StartKey; readonly chatId: string; readonly outcome: StartOutcome }
  | { readonly type: 'cancel_settled'; readonly key: StartKey; readonly outcome: CancelStartOutcome }
  | { readonly type: 'chore_read'; readonly seq: number; readonly read: ChoreRead }
  | { readonly type: 'clock' }

export type AgentUiEvent = (UiAction | SystemEvent) & { readonly at: number }

export type AgentUiEffect =
  | { readonly type: 'answer'; readonly key: AskKey; readonly answer: ControlAnswer }
  | { readonly type: 'take_over'; readonly seq: number }
  | { readonly type: 'resume'; readonly seq: number; readonly quietMs?: number }
  | { readonly type: 'read_mode'; readonly seq: number }
  | { readonly type: 'start'; readonly key: StartKey; readonly request: StartRequest }
  | { readonly type: 'cancel_start'; readonly key: StartKey; readonly chatId: string; readonly toolUseId: string }
  | { readonly type: 'save_consent' }
  | { readonly type: 'open_run'; readonly chatId: string }
  | { readonly type: 'read_chore'; readonly seq: number }
  | { readonly type: 'back_to_chat' }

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
    modeGen: 0,
    freeNotice: null,
    asks: [],
    knownChats: [],
    activeChat: null,
    chats: new Map(),
    route: null,
    consent: { grant: 'loading', openFor: null, noticeReady },
    starts: new Map(),
    chore: null,
    choreSeq: 0,
    dock: CLOSED_DOCK,
  }
}

export function choicesOf(ask: OpenAsk): readonly Choice[] {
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

export function userMs(askedAt: number, at: number): number {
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

export const EMPTY_SLICE: ChatSlice = { task: null, feedTaskId: null, feed: [], seenStepId: null }

export function ruleOf(family: AskFamily, choice: Choice): Rule<AskFamily> | null {
  const table: { readonly [C in Choice]?: Rule<AskFamily> } = ANSWER_TABLE[family]
  return table[choice] ?? null
}

export function isHeld(ask: OpenAsk): boolean {
  return ask.phase !== 'asking'
}

export function userHold(state: AgentUiState): UserHold | null {
  return state.control.mode === 'user' ? state.control.hold : null
}

export const TAKES_USER_HOLD = {
  listing: false,
  approve: false,
  resolve: true,
  commit: true,
  payment: false,
} as const satisfies { readonly [F in AskFamily]: boolean }

export function isIdle(phase: StartPhase | undefined): boolean {
  return phase === undefined || phase.kind === 'idle'
}

export function openStartRequest(state: AgentUiState, chatId: string, toolUseId: string): StartRequest | null {
  const request = startRequestOf(chatId, state.chats.get(chatId)?.task ?? null)
  return request !== null && request.toolUseId === toolUseId ? request : null
}

export function watchedStatus(state: AgentUiState, chatId: string): boolean {
  const status = state.chats.get(chatId)?.task?.status
  return status !== undefined && STATUS_RULES[status].watch
}

export function liveTaskIn(state: AgentUiState, chatId: string): boolean {
  return state.agent === 'running' && watchedStatus(state, chatId)
}

export function liveChat(state: AgentUiState): string | null {
  if (state.route !== null && watchedStatus(state, state.route)) return state.route
  return state.knownChats.find((chatId) => watchedStatus(state, chatId)) ?? null
}

export function holdsUser(state: AgentUiState): boolean {
  return state.asks.some(isHeld) || userHold(state) !== null
}

export function anotherHeld(state: AgentUiState, key: AskKey): boolean {
  return state.asks.some((ask) => ask.key !== key && isHeld(ask))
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
