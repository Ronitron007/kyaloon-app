import type {
  ActionStatus,
  ApprovalKind,
  ConfirmListingInput,
  ConfirmListingResult,
  HandoffKind,
  NativeMode,
  RequestHandoffInput,
  RequestHandoffResult,
  StartPurchaseTaskResult,
  StopAtPaymentInput,
  StopAtPaymentResult,
  TaskState,
} from '../../agent/agent-contracts'
import type { AgentPhase, ControlAnswer, ControlRequest, StartOutcome } from '../../agent/client'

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
  approval: 'approve',
  outside_host: 'approve',
} as const satisfies { readonly [K in HandoffKind]: 'resolve' | 'approve' }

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

export function familyOf(request: ControlRequest): AskFamily | 'auto' {
  switch (request.tool) {
    case 'confirm_listing':
      return request.input.verdict === 'exact' ? 'auto' : 'listing'
    case 'stop_at_payment':
      return 'payment'
    case 'request_handoff':
      if (request.input.kind !== 'approval') return HANDOFF_FAMILY[request.input.kind]
      return request.input.approval === undefined ? 'commit' : APPROVAL_FAMILY[request.input.approval]
  }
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
    case 'request_handoff': {
      const family = familyOf(request)
      if (family === 'resolve' || family === 'commit' || family === 'approve') return { ...base, family, input: request.input, phase: 'asking' }
      return null
    }
  }
}

export type ModeOwner =
  | { readonly kind: 'ask'; readonly key: AskKey; readonly choice: Choice }
  | { readonly kind: 'free' }
  | { readonly kind: 'handback' }
  | { readonly kind: 'start' }
  | { readonly kind: 'mount' }

export interface ModeCall {
  readonly seq: number
  readonly call: 'read' | 'take_over' | 'resume'
  readonly owner: ModeOwner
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

export type StartPhase =
  | { readonly kind: 'idle'; readonly failure: StartFailure | null }
  | { readonly kind: 'starting' }
  | { readonly kind: 'cancelling' }
  | { readonly kind: 'done'; readonly outcome: 'started' | 'cancelled' }

export interface AgentUiState {
  readonly agent: AgentPhase
  readonly mode: NativeMode | 'unknown'
  readonly modeCall: ModeCall | null
  readonly modeSeq: number
  readonly freeTakeOver: boolean
  readonly freeNotice: AskNotice | null
  readonly asks: readonly OpenAsk[]
  readonly knownChats: readonly string[]
  readonly activeChat: string | null
  readonly chats: ReadonlyMap<string, ChatSlice>
  readonly route: string | null
  readonly consent: ConsentState
  readonly starts: ReadonlyMap<StartKey, StartPhase>
}

export const MAX_USER_MS = 86_400_000
export const FEED_LIMIT = 50

export function initialState(noticeReady: boolean): AgentUiState {
  return {
    agent: 'running',
    mode: 'unknown',
    modeCall: null,
    modeSeq: 0,
    freeTakeOver: false,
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

export function choicesOf(state: AgentUiState, ask: OpenAsk): readonly Choice[] {
  const idle = state.modeCall === null
  const starred = (choice: Choice): readonly Choice[] => (idle ? [choice] : [])
  switch (ask.family) {
    case 'listing':
      return ['accept', 'reject', 'end']
    case 'approve':
      return ['approve', 'decline', 'end']
    case 'resolve':
      return [...starred(ask.phase === 'asking' ? 'take_over' : 'resume'), 'cannot', 'end']
    case 'commit':
      return [...starred(ask.phase === 'asking' ? 'take_over' : 'resume'), 'end']
    case 'payment':
      if (ask.phase === 'paying') return ['paid', 'not_paid', ...starred('give_back')]
      return ask.recovered ? ['paid', 'not_paid', ...starred('pay')] : [...starred('pay'), 'do_not_buy']
  }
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
