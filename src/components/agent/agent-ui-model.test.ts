import { fc, test } from '@fast-check/vitest'
import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  NativeMode,
  TaskStatus,
  parseContract,
  toPaise,
  validateControlResult,
  type ConfirmListingInput,
  type JsonValue,
  type RequestHandoffInput,
  type StopAtPaymentInput,
  type TaskState,
} from '../../agent/agent-contracts'
import type { ChoreRead, ModeReply, ModeStamp } from '../../agent/browser/agentBrowser'
import type { ChoreFact } from '../../agent/runtime/chore-facts'
import { goldenText } from '../../agent/browser/testSupport'
import type { AgentPhase, CancelStartOutcome, ControlRequest, StartOutcome, StepView } from '../../agent/client'
import { RIG_SETTINGS, rigSpec, rigTask, rigUuid } from '../../agent/client/testing/client-rig'
import { CHOICE_LABEL } from './agent-ui-copy'
import { APPROVAL_SEEDS, HANDOFF_SEEDS, LISTING_SEEDS, PAYMENT_SEEDS } from '../../agent/client/testing/control-seeds'
import { holdsUser } from './agent-ui-state'
import { dockKeysOf, dockViewOf, uiActionOf, type CirclePlace, type DockButton, type DockShown, type DockView } from './agent-ui-dock'
import {
  SWAP_INERT_MS,
  ANSWER_TABLE,
  FEED_LIMIT,
  MAX_USER_MS,
  STATUS_RULES,
  answerOf,
  askKey,
  bannerOf,
  canChoose,
  chatsToRead,
  choicesOf,
  choreWakeAtOf,
  composerLockOf,
  dockKeyOf,
  dockOf,
  frameOf,
  panelOpenOf,
  paymentFlagsOf,
  presentationOf,
  returnOf,
  runViewOf,
  pageRectOf,
  initialState,
  askOrAnswerOf,
  reduceAgentUi,
  startCardOf,
  startKey,
  startRequestOf,
  totalLimitOf,
  agentTargetOf,
  surfaceOf,
  tuckHolds,
  watchTargetOf,
  type AgentUiEffect,
  type AgentUiEvent,
  type AgentUiState,
  type AnswerRule,
  type AskKey,
  type HiddenPlacement,
  type Presentation,
  type Surface,
  type AskFamily,
  type AskOf,
  type Choice,
  type HandoffAskInput,
  type FamilyOutcomes,
  type OpenAsk,
  type SystemEvent,
  type UiAction,
} from './agent-ui-model'

function modeOf(state: AgentUiState): AgentUiState['control']['mode'] {
  return state.control.mode
}

function isFree(state: AgentUiState): boolean {
  return state.control.mode === 'user' && state.control.hold?.kind === 'free'
}

function holdOf(state: AgentUiState): { readonly kind: 'free' | 'stopped'; readonly chatId: string } | null {
  return state.control.mode === 'user' ? state.control.hold : null
}

const FC_SEED = process.env.FC_SEED === undefined || process.env.FC_SEED === '' ? null : Number(process.env.FC_SEED)

function params(numRuns: number): { readonly numRuns: number; readonly seed?: number } {
  return FC_SEED === null ? { numRuns } : { numRuns, seed: FC_SEED }
}

const CHAT = 'chat-a'
const AT = 1_760_000_000_000
const PAGE: JsonValue = JSON.parse(goldenText('PageSnapshot.basic.json'))

function handoff(input: RequestHandoffInput, toolUseId = 'toolu_handoff', recovered = false): ControlRequest {
  return { tool: 'request_handoff', chatId: CHAT, toolUseId, recovered, input }
}

function listing(input: ConfirmListingInput, toolUseId = 'toolu_listing'): ControlRequest {
  return { tool: 'confirm_listing', chatId: CHAT, toolUseId, recovered: false, input }
}

function payment(input: StopAtPaymentInput, toolUseId = 'toolu_payment', recovered = false): ControlRequest {
  return { tool: 'stop_at_payment', chatId: CHAT, toolUseId, recovered, input }
}

function familyOfRequest(request: ControlRequest): AskFamily | 'auto' {
  const ask = askOrAnswerOf(request, AT)
  return 'tool' in ask ? 'auto' : ask.family
}

function opened(request: ControlRequest): OpenAsk {
  const ask = askOrAnswerOf(request, AT)
  if ('tool' in ask) throw new Error(`no ask opens for ${request.tool}`)
  return ask
}

function handoffInput(input: RequestHandoffInput): HandoffAskInput {
  const ask = opened(handoff(input))
  if (ask.family === 'listing' || ask.family === 'payment') throw new Error(`the ${input.kind} handoff opened a ${ask.family} ask`)
  return ask.input
}

function base(toolUseId: string, recovered = false) {
  return { key: askKey(CHAT, toolUseId), chatId: CHAT, toolUseId, askedAt: AT, recovered, notice: null }
}

function resolveAsk(phase: 'asking' | 'taken_over'): AskOf<'resolve'> {
  return { ...base('toolu_login'), family: 'resolve', input: handoffInput(HANDOFF_SEEDS.login), phase }
}

function commitAsk(phase: 'asking' | 'taken_over'): AskOf<'commit'> {
  return { ...base('toolu_commit'), family: 'commit', input: handoffInput(APPROVAL_SEEDS.commit_method_selected), phase }
}

function approveAsk(input: RequestHandoffInput = HANDOFF_SEEDS.address): AskOf<'approve'> {
  return { ...base('toolu_approve'), family: 'approve', input: handoffInput(input), phase: 'asking' }
}

function listingAsk(): AskOf<'listing'> {
  return { ...base('toolu_listing'), family: 'listing', input: { ...LISTING_SEEDS.unsure, verdict: 'unsure' }, phase: 'asking' }
}

function paymentAsk(phase: 'asking' | 'paying', recovered = false): AskOf<'payment'> {
  return { ...base('toolu_payment', recovered), family: 'payment', input: PAYMENT_SEEDS.plain, phase }
}

describe('M1: the answer table and the family rules', () => {
  it('every answer rule of every kind passes validateControlResult', () => {
    const requests: readonly { readonly name: string; readonly request: ControlRequest }[] = [
      ...Object.entries(HANDOFF_SEEDS).map(([kind, input]) => ({ name: `handoff ${kind}`, request: handoff(input) })),
      ...Object.entries(APPROVAL_SEEDS).map(([approval, input]) => ({ name: `approval ${approval}`, request: handoff(input) })),
      ...Object.entries(LISTING_SEEDS)
        .filter(([verdict]) => verdict !== 'exact')
        .map(([verdict, input]) => ({ name: `listing ${verdict}`, request: listing(input) })),
      { name: 'payment plain', request: payment(PAYMENT_SEEDS.plain) },
    ]
    const failures: unknown[] = []
    let checked = 0
    for (const { name, request } of requests) {
      const ask = opened(request)
      for (const [choice, rule] of Object.entries(ANSWER_TABLE[ask.family])) {
        if (rule.kind !== 'answer') continue
        const { tool, ...fields } = answerOf(ask, rule.outcome, AT + 1500)
        const result = { source: 'phone', tool_use_id: request.toolUseId, ...fields, ...(rule.outcome === 'resolved' ? { page: PAGE } : {}) }
        const errors = validateControlResult(tool, request.input, result)
        checked += 1
        if (errors.length > 0) failures.push({ name, choice, errors })
      }
    }
    expect(failures).toEqual([])
    expect(checked).toBe(59)
  })

  it('auto_accepted passes only for verdict exact', () => {
    const seen = Object.fromEntries(
      Object.entries(LISTING_SEEDS).map(([verdict, input]) => {
        const errors = validateControlResult('confirm_listing', input, { source: 'phone', tool_use_id: 'toolu_listing', decision: 'auto_accepted' })
        return [verdict, { family: familyOfRequest(listing(input)), contractAccepts: errors.length === 0 }]
      }),
    )
    expect(seen).toEqual({
      exact: { family: 'auto', contractAccepts: true },
      different_pack: { family: 'listing', contractAccepts: false },
      different_product: { family: 'listing', contractAccepts: false },
      unsure: { family: 'listing', contractAccepts: false },
    })
  })

  it('askOrAnswerOf maps every kind and approval through the family tables', () => {
    const kinds = Object.fromEntries(Object.entries(HANDOFF_SEEDS).map(([kind, input]) => [kind, familyOfRequest(handoff(input))]))
    expect(kinds).toEqual({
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
    })
    const approvals = Object.fromEntries(Object.entries(APPROVAL_SEEDS).map(([approval, input]) => [approval, familyOfRequest(handoff(input))]))
    expect(approvals).toEqual({
      unit_price_over_cap: 'approve',
      total_over_cap: 'approve',
      unexpected_cart_line: 'approve',
      substitute: 'approve',
      coupon_side_effect: 'approve',
      commit_method_selected: 'commit',
    })
    expect(familyOfRequest(payment(PAYMENT_SEEDS.plain))).toBe('payment')
  })

  it('a handoff of kind approval with no approval opens no ask and answers declined at once, so no generic approval card can show (B2-6)', () => {
    const { approval: _dropped, ...input } = HANDOFF_SEEDS.approval
    const d = watching()
    expect({ effects: d.send({ type: 'ask_opened', request: handoff(input) }), asks: d.state.asks, surface: surfaceOf(d.state) }).toEqual({
      effects: [{ type: 'answer', key: HANDOFF_KEY, answer: { tool: 'request_handoff', outcome: 'declined', user_ms: 0 } }],
      asks: [],
      surface: { kind: 'none' },
    })
  })

  it('FamilyOutcomes of commit, payment and listing are exact unions', () => {
    expectTypeOf<FamilyOutcomes['commit']>().toEqualTypeOf<'declined' | 'cancelled'>()
    expectTypeOf<FamilyOutcomes['payment']>().toEqualTypeOf<'abandoned' | 'user_says_ordered' | 'user_says_not_ordered'>()
    expectTypeOf<FamilyOutcomes['listing']>().toEqualTypeOf<'user_accepted' | 'user_rejected' | 'cancelled'>()
  })

  it('the resolved rule has before resume_required', () => {
    expectTypeOf<typeof ANSWER_TABLE.resolve.resume.before>().toEqualTypeOf<'resume_required'>()
    expectTypeOf<AnswerRule<'resolved'>['before']>().toEqualTypeOf<'resume_required'>()
    expectTypeOf<AnswerRule<'declined'>['before']>().toEqualTypeOf<'none' | 'resume_required'>()
  })

  it('answerOf clamps user_ms to 0 and to MAX_USER_MS, and rounds', () => {
    const ask = resolveAsk('taken_over')
    const userMs = (at: number) => {
      const answer = answerOf(ask, 'resolved', at)
      return answer.tool === 'request_handoff' ? answer.user_ms : null
    }
    expect([userMs(AT - 5_000), userMs(AT + MAX_USER_MS + 10), userMs(AT + 1234.6), userMs(AT + 1234.4)]).toEqual([0, MAX_USER_MS, 1235, 1234])
  })

  it('answerOf sets host_approved only for outside_host with approved', () => {
    const outside = approveAsk(HANDOFF_SEEDS.outside_host)
    expect(answerOf(outside, 'approved', AT + 10)).toStrictEqual({ tool: 'request_handoff', outcome: 'approved', user_ms: 10, host_approved: 'secure.payu.in' })
    expect(answerOf(outside, 'declined', AT + 10)).toStrictEqual({ tool: 'request_handoff', outcome: 'declined', user_ms: 10 })
    expect(answerOf(approveAsk(HANDOFF_SEEDS.address), 'approved', AT + 10)).toStrictEqual({ tool: 'request_handoff', outcome: 'approved', user_ms: 10 })
  })

  it('choicesOf gives each row of the spec table, also the recovered payment, and canChoose turns off only the starred choice while a mode call runs', () => {
    const idle = initialState(true)
    const busy: AgentUiState = { ...idle, modeCall: { seq: 1, call: 'read', owner: { kind: 'mount' } } }
    const rows: readonly (readonly [string, OpenAsk])[] = [
      ['listing asking', listingAsk()],
      ['resolve asking', resolveAsk('asking')],
      ['resolve taken_over', resolveAsk('taken_over')],
      ['commit asking', commitAsk('asking')],
      ['commit taken_over', commitAsk('taken_over')],
      ['approve asking', approveAsk()],
      ['payment asking', paymentAsk('asking')],
      ['payment asking recovered', paymentAsk('asking', true)],
      ['payment paying', paymentAsk('paying')],
    ]
    const offWhen = (state: AgentUiState, ask: OpenAsk) => choicesOf(ask).filter((choice) => !canChoose(state, ask, choice))
    const table = Object.fromEntries(rows.map(([name, ask]) => [name, { choices: choicesOf(ask), idleOff: offWhen(idle, ask), busyOff: offWhen(busy, ask) }]))
    expect(table).toEqual({
      'listing asking': { choices: ['accept', 'reject', 'end'], idleOff: [], busyOff: [] },
      'resolve asking': { choices: ['take_over', 'cannot', 'end'], idleOff: [], busyOff: ['take_over'] },
      'resolve taken_over': { choices: ['resume', 'cannot', 'end'], idleOff: [], busyOff: ['resume'] },
      'commit asking': { choices: ['take_over', 'end'], idleOff: [], busyOff: ['take_over'] },
      'commit taken_over': { choices: ['resume', 'end'], idleOff: [], busyOff: ['resume'] },
      'approve asking': { choices: ['approve', 'decline', 'end'], idleOff: [], busyOff: [] },
      'payment asking': { choices: ['pay', 'do_not_buy'], idleOff: [], busyOff: ['pay'] },
      'payment asking recovered': { choices: ['paid', 'not_paid', 'pay'], idleOff: [], busyOff: ['pay'] },
      'payment paying': { choices: ['paid', 'not_paid', 'give_back'], idleOff: [], busyOff: ['give_back'] },
    })
  })

  it('a second tap on the first slot during the Take over or I will pay call does nothing, because the starred choice keeps its slot (B1)', () => {
    const cases = [
      { name: 'payment', request: payment(PAYMENT_SEEDS.plain), key: PAYMENT_KEY, starred: 'pay' },
      { name: 'commit', request: handoff(APPROVAL_SEEDS.commit_method_selected), key: HANDOFF_KEY, starred: 'take_over' },
      { name: 'login', request: handoff(HANDOFF_SEEDS.login), key: HANDOFF_KEY, starred: 'take_over' },
    ] as const
    const seen = cases.map(({ name, request, key, starred }) => {
      const d = driver()
      d.send({ type: 'ask_opened', request })
      const before = surfaceOf(d.state)
      const first = d.send({ type: 'choose', key, choice: starred })
      const during = surfaceOf(d.state)
      const slot = during.kind === 'ask' ? during.choices[0] : undefined
      const second = slot === undefined ? null : d.send({ type: 'choose', key, choice: slot })
      const sheet = (surface: Surface) => (surface.kind === 'ask' ? { choices: surface.choices, pending: surface.pending, enabled: surface.enabled } : surface.kind)
      return { name, before: sheet(before), first: first.map((effect) => effect.type), during: sheet(during), second, asks: d.state.asks.length }
    })
    expect(seen).toEqual([
      {
        name: 'payment',
        before: { choices: ['pay', 'do_not_buy'], pending: false, enabled: ['pay', 'do_not_buy'] },
        first: ['take_over'],
        during: { choices: ['pay', 'do_not_buy'], pending: true, enabled: ['do_not_buy'] },
        second: [],
        asks: 1,
      },
      {
        name: 'commit',
        before: { choices: ['take_over', 'end'], pending: false, enabled: ['take_over', 'end'] },
        first: ['take_over'],
        during: { choices: ['take_over', 'end'], pending: true, enabled: ['end'] },
        second: [],
        asks: 1,
      },
      {
        name: 'login',
        before: { choices: ['take_over', 'cannot', 'end'], pending: false, enabled: ['take_over', 'cannot', 'end'] },
        first: ['take_over'],
        during: { choices: ['take_over', 'cannot', 'end'], pending: true, enabled: ['cannot', 'end'] },
        second: [],
        asks: 1,
      },
    ])
  })

  it('the banner keeps Resume in its slot while another mode call runs, and marks it pending (B1)', () => {
    const d = watching()
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'mode_changed', mode: 'user', gen: 1 })
    const idle = bannerOf(d.state)
    d.send({ type: 'view_mounted' })
    expect({ idle, busy: bannerOf(d.state), resume: d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' }) }).toEqual({
      idle: { kind: 'ask', ask: onlyAsk(d), choices: ['resume', 'cannot', 'end'], pending: false, enabled: ['resume', 'cannot', 'end'], handingBack: false },
      busy: { kind: 'ask', ask: onlyAsk(d), choices: ['resume', 'cannot', 'end'], pending: true, enabled: ['cannot', 'end'], handingBack: false },
      resume: [],
    })
  })
})

function taskOf(status: TaskStatus, overrides: Partial<TaskState> = {}): TaskState {
  return rigTask({ executorId: rigUuid(1), connectionId: rigUuid(2), status, ...overrides })
}

const TASKS = new Map<TaskStatus, TaskState>()

function cachedTask(status: TaskStatus): TaskState {
  const known = TASKS.get(status)
  if (known !== undefined) return known
  const made = status === 'created' ? taskOf(status, { settings: null, active_run_id: null }) : status === 'failed' ? taskOf(status, { failure_code: 'cannot_proceed' }) : taskOf(status)
  TASKS.set(status, made)
  return made
}

interface Driver {
  readonly state: AgentUiState
  send(event: UiAction | SystemEvent, at?: number): readonly AgentUiEffect[]
}

function driver(start: AgentUiState = initialState(true)): Driver {
  let state = start
  return {
    get state() {
      return state
    },
    send(event, at = AT) {
      const reduced = reduceAgentUi(state, { ...event, at })
      state = reduced.state
      return reduced.effects
    },
  }
}

function watching(status: TaskStatus = 'running'): Driver {
  const d = driver()
  d.send({ type: 'chats_known', chatIds: [CHAT], activeChatId: CHAT })
  d.send({ type: 'route_focused', chatId: CHAT })
  d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask(status), step: null }] })
  return d
}

function user(gen: number): ModeReply {
  return { kind: 'mode', mode: 'user', gen }
}

function agent(gen: number): ModeReply {
  return { kind: 'mode', mode: 'agent', gen }
}

function stamped(reply: ModeReply, gen: number): ModeReply {
  return reply.kind === 'mode' ? { ...reply, gen } : reply
}

function knownGenOf(state: AgentUiState): number {
  return state.modeCall?.event?.gen ?? state.modeGen
}
const HANDOFF_KEY = askKey(CHAT, 'toolu_handoff')
const PAYMENT_KEY = askKey(CHAT, 'toolu_payment')

const STOPPED_BANNER = { kind: 'free', canResume: true, notice: null, stopped: true } as const

function onlyAsk(d: Driver): OpenAsk {
  const [ask, ...rest] = d.state.asks
  if (ask === undefined || rest.length > 0) throw new Error(`expected one ask, got ${d.state.asks.length}`)
  return ask
}

describe('M2: the ask and mode transitions', () => {
  it('an exact listing answers auto_accepted and opens no ask', () => {
    const d = driver()
    expect(d.send({ type: 'ask_opened', request: listing(LISTING_SEEDS.exact) })).toEqual([
      { type: 'answer', key: askKey(CHAT, 'toolu_listing'), answer: { tool: 'confirm_listing', decision: 'auto_accepted' } },
    ])
    expect(d.state.asks).toEqual([])
  })

  it('login: take over, then resume, answers resolved only after the mode reply agent', () => {
    const d = driver()
    expect(d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })).toEqual([])
    expect(d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })).toEqual([{ type: 'take_over', seq: 1 }])
    expect(d.send({ type: 'mode_replied', seq: 1, reply: user(1) })).toEqual([])
    expect(onlyAsk(d).phase).toBe('taken_over')
    expect(d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })).toEqual([{ type: 'resume', seq: 2 }])
    expect(d.send({ type: 'mode_changed', mode: 'agent', gen: 2 })).toEqual([])
    expect(onlyAsk(d).phase).toBe('taken_over')
    expect(d.send({ type: 'mode_replied', seq: 2, reply: agent(2) }, AT + 4000)).toEqual([
      { type: 'answer', key: HANDOFF_KEY, answer: { tool: 'request_handoff', outcome: 'resolved', user_ms: 4000 } },
    ])
    expect(d.state.asks).toEqual([])
  })

  it('a no_view reply to resume keeps the ask taken_over with browser_not_ready and sends nothing', () => {
    const d = driver()
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })
    expect(d.send({ type: 'mode_replied', seq: 2, reply: { kind: 'no_view' } })).toEqual([])
    expect(onlyAsk(d)).toMatchObject({ phase: 'taken_over', notice: 'browser_not_ready' })
    expect(d.state.modeCall).toBeNull()
  })

  it('a mode_replied with another seq changes nothing', () => {
    const d = driver()
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    const before = d.state
    expect(d.send({ type: 'mode_replied', seq: 2, reply: user(1) })).toEqual([])
    expect(d.send({ type: 'mode_replied', seq: 0, reply: user(1) })).toEqual([])
    expect(d.state).toBe(before)
  })

  it('a touch event with an asking login ask moves it to taken_over, and with no ask sets freeTakeOver', () => {
    const asking = watching()
    asking.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    expect(asking.send({ type: 'mode_changed', mode: 'user', gen: 1 })).toEqual([])
    expect({ mode: modeOf(asking.state), phase: onlyAsk(asking).phase, free: isFree(asking.state) }).toEqual({ mode: 'user', phase: 'taken_over', free: false })
    const empty = watching()
    expect(empty.send({ type: 'mode_changed', mode: 'user', gen: 1 })).toEqual([])
    expect({ mode: modeOf(empty.state), free: isFree(empty.state) }).toEqual({ mode: 'user', free: true })
  })

  it('mode unknown allows the free take-over, and view_mounted opens one read', () => {
    const d = watching()
    expect(modeOf(d.state)).toBe('unknown')
    expect(d.send({ type: 'free_take_over' })).toEqual([{ type: 'take_over', seq: 1 }])
    const mount = driver()
    expect(mount.send({ type: 'view_mounted' })).toEqual([{ type: 'read_mode', seq: 1 }])
    expect(mount.send({ type: 'view_mounted' })).toEqual([])
    expect(mount.state.modeCall).toEqual({ seq: 1, call: 'read', owner: { kind: 'mount' } })
  })

  it('give back resumes and returns the payment ask to asking with no answer', () => {
    const d = driver()
    d.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    expect(d.send({ type: 'choose', key: PAYMENT_KEY, choice: 'pay' })).toEqual([{ type: 'take_over', seq: 1 }])
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    expect(onlyAsk(d).phase).toBe('paying')
    expect(d.send({ type: 'choose', key: PAYMENT_KEY, choice: 'give_back' })).toEqual([{ type: 'resume', seq: 2 }])
    expect(d.send({ type: 'mode_replied', seq: 2, reply: agent(2) })).toEqual([])
    expect(onlyAsk(d)).toMatchObject({ phase: 'asking', notice: null })
  })

  it('I paid in user mode gives the effects resume, then answer', () => {
    const d = driver()
    d.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    d.send({ type: 'choose', key: PAYMENT_KEY, choice: 'pay' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    expect(d.send({ type: 'choose', key: PAYMENT_KEY, choice: 'paid' })).toEqual([
      { type: 'resume', seq: 2 },
      { type: 'answer', key: PAYMENT_KEY, answer: { tool: 'stop_at_payment', outcome: 'user_says_ordered' } },
    ])
    expect(d.state.modeCall).toEqual({ seq: 2, call: 'resume', owner: { kind: 'handback' } })
  })

  it('a failed hand-back sets mode unknown and the next event opens no second hand-back', () => {
    const d = driver()
    expect(d.send({ type: 'mode_changed', mode: 'user', gen: 1 })).toEqual([{ type: 'resume', seq: 1 }])
    expect(d.send({ type: 'mode_replied', seq: 1, reply: { kind: 'failed' } })).toEqual([])
    expect(modeOf(d.state)).toBe('unknown')
    expect(d.send({ type: 'route_focused', chatId: CHAT })).toEqual([])
    expect(d.state.modeCall).toBeNull()
  })

  it('End task answers cancelled while a take-over call is in flight', () => {
    const d = driver()
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    expect(d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'end' }, AT + 900)).toEqual([
      { type: 'answer', key: HANDOFF_KEY, answer: { tool: 'request_handoff', outcome: 'cancelled', user_ms: 900 } },
    ])
    expect(d.state.asks).toEqual([])
  })

  it('an abort of a paying ask keeps the page with the user, the banner says the agent stopped, and Close hands the page back (A4)', () => {
    const d = watching('user_paying')
    d.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    d.send({ type: 'choose', key: PAYMENT_KEY, choice: 'pay' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    const aborted = d.send({ type: 'ask_aborted', key: PAYMENT_KEY })
    const kept = { aborted, presentation: presentationOf(d.state), banner: bannerOf(d.state) }
    d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('expired'), step: null }] })
    const ended = presentationOf(d.state)
    expect({ kept, ended, close: d.send({ type: 'free_resume' }), owner: d.state.modeCall?.owner }).toEqual({
      kept: { aborted: [], presentation: { kind: 'take_over', chatId: CHAT, ask: null }, banner: { kind: 'free', canResume: true, notice: null, stopped: true } },
      ended: { kind: 'take_over', chatId: CHAT, ask: null },
      close: [{ type: 'resume', seq: 2 }],
      owner: { kind: 'handback' },
    })
  })

  it('an abort of a held ask while the client halts starts no hand-back, and Close only hides the page (A4)', () => {
    const d = driver()
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    const aborted = d.send({ type: 'ask_aborted', key: HANDOFF_KEY })
    const halted = d.send({ type: 'snapshot', agent: 'halted', chats: [{ chatId: CHAT, task: null, step: null }] })
    const kept = presentationOf(d.state)
    expect({ aborted, halted, kept, close: d.send({ type: 'free_resume' }), after: presentationOf(d.state), mode: modeOf(d.state) }).toEqual({
      aborted: [],
      halted: [],
      kept: { kind: 'take_over', chatId: CHAT, ask: null },
      close: [],
      after: { kind: 'hidden' },
      mode: 'user',
    })
  })

  it('a client halt during a free take-over keeps the page with the user and shows Close, and Close only hides the page (A2-2)', () => {
    const d = watching()
    d.send({ type: 'free_take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    const halted = d.send({ type: 'snapshot', agent: 'halted', chats: [{ chatId: CHAT, task: null, step: null }] })
    const kept = { halted, presentation: presentationOf(d.state), banner: bannerOf(d.state) }
    expect({ kept, close: d.send({ type: 'free_resume' }), after: presentationOf(d.state), mode: modeOf(d.state) }).toEqual({
      kept: { halted: [], presentation: { kind: 'take_over', chatId: CHAT, ask: null }, banner: STOPPED_BANNER },
      close: [],
      after: { kind: 'hidden' },
      mode: 'user',
    })
  })

  it('a final task during a free take-over keeps the page with the user until Close, and Close hands it back (A2-2)', () => {
    const d = watching()
    d.send({ type: 'free_take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    const ended = d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('expired'), step: null }] })
    const kept = { ended, presentation: presentationOf(d.state), banner: bannerOf(d.state) }
    expect({ kept, close: d.send({ type: 'free_resume' }), owner: d.state.modeCall?.owner }).toEqual({
      kept: { ended: [], presentation: { kind: 'take_over', chatId: CHAT, ask: null }, banner: STOPPED_BANNER },
      close: [{ type: 'resume', seq: 2 }],
      owner: { kind: 'handback' },
    })
  })

  it('a user reply that comes after a halt, for an aborted I will pay or for a free Take over call, keeps the page with Close (A2-3)', () => {
    const pay = watching()
    pay.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    pay.send({ type: 'choose', key: PAYMENT_KEY, choice: 'pay' })
    pay.send({ type: 'ask_aborted', key: PAYMENT_KEY })
    pay.send({ type: 'snapshot', agent: 'halted', chats: [{ chatId: CHAT, task: null, step: null }] })
    const paid = pay.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    const free = watching()
    free.send({ type: 'free_take_over' })
    free.send({ type: 'snapshot', agent: 'halted', chats: [{ chatId: CHAT, task: null, step: null }] })
    const freed = free.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    const viewOf = (d: Driver) => ({ presentation: presentationOf(d.state), banner: bannerOf(d.state) })
    const stopped = { presentation: { kind: 'take_over', chatId: CHAT, ask: null }, banner: STOPPED_BANNER }
    expect({ pay: { effects: paid, ...viewOf(pay) }, free: { effects: freed, ...viewOf(free) } }).toEqual({ pay: { effects: [], ...stopped }, free: { effects: [], ...stopped } })
  })

  it('a user reply for an aborted I will pay keeps the page with Close when the task ended while the agent runs, in each order of the reply and the abort (A3-1)', () => {
    const late = watching()
    late.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    late.send({ type: 'choose', key: PAYMENT_KEY, choice: 'pay' })
    late.send({ type: 'ask_aborted', key: PAYMENT_KEY })
    late.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('expired'), step: null }] })
    const lateEffects = late.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    const early = watching()
    early.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    early.send({ type: 'choose', key: PAYMENT_KEY, choice: 'pay' })
    early.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    early.send({ type: 'ask_aborted', key: PAYMENT_KEY })
    const earlyEffects = early.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('expired'), step: null }] })
    const viewOf = (d: Driver, effects: readonly AgentUiEffect[]) => ({ effects, control: d.state.control, presentation: presentationOf(d.state), banner: bannerOf(d.state) })
    const stopped = { effects: [], control: { mode: 'user', hold: { kind: 'stopped', chatId: CHAT } }, presentation: { kind: 'take_over', chatId: CHAT, ask: null }, banner: STOPPED_BANNER }
    expect({ late: viewOf(late, lateEffects), early: viewOf(early, earlyEffects) }).toEqual({ late: stopped, early: stopped })
  })

  it('an abort removes the ask, and a later reply for its mode call sends no answer and only hands back while the chat is watched', () => {
    const d = watching('needs_user')
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    expect(d.send({ type: 'ask_aborted', key: HANDOFF_KEY })).toEqual([])
    expect(d.state.asks).toEqual([])
    expect(d.send({ type: 'mode_replied', seq: 1, reply: user(1) })).toEqual([{ type: 'resume', seq: 2 }])
    expect({ mode: modeOf(d.state), asks: d.state.asks, owner: d.state.modeCall?.owner }).toEqual({ mode: 'user', asks: [], owner: { kind: 'handback' } })
  })

  it('a touch during the mount read: the user event beats the stale agent reply, and the touch becomes a free take-over', () => {
    const d = watching()
    expect(d.send({ type: 'view_mounted' })).toEqual([{ type: 'read_mode', seq: 1 }])
    expect(d.send({ type: 'mode_changed', mode: 'user', gen: 1 })).toEqual([])
    expect(d.send({ type: 'mode_replied', seq: 1, reply: agent(0) })).toEqual([])
    expect({ mode: modeOf(d.state), free: isFree(d.state), call: d.state.modeCall, presentation: presentationOf(d.state) }).toEqual({
      mode: 'user',
      free: true,
      call: null,
      presentation: { kind: 'take_over', chatId: CHAT, ask: null },
    })
  })

  it('a touch before the mount read makes a free take-over in each order of its event and the reply, because the reply carries a user generation the model did not know (N22-R78)', () => {
    const before = watching()
    expect(before.send({ type: 'view_mounted' })).toEqual([{ type: 'read_mode', seq: 1 }])
    expect(before.send({ type: 'mode_changed', mode: 'user', gen: 1 })).toEqual([])
    expect(before.send({ type: 'mode_replied', seq: 1, reply: user(1) })).toEqual([])
    const after = watching()
    after.send({ type: 'view_mounted' })
    expect(after.send({ type: 'mode_replied', seq: 1, reply: user(1) })).toEqual([])
    const held = after.state
    expect(after.send({ type: 'mode_changed', mode: 'user', gen: 1 })).toEqual([])
    const seen = (d: Driver) => ({ mode: modeOf(d.state), free: isFree(d.state), call: d.state.modeCall, gen: d.state.modeGen })
    expect({ before: seen(before), after: seen(after), same: after.state === held }).toEqual({
      before: { mode: 'user', free: true, call: null, gen: 1 },
      after: { mode: 'user', free: true, call: null, gen: 1 },
      same: true,
    })
  })

  it('a mount read that replies the user generation the model already knows keeps the hold it has', () => {
    const d = watching()
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'mode_changed', mode: 'user', gen: 1 })
    d.send({ type: 'view_mounted' })
    expect(d.send({ type: 'mode_replied', seq: 1, reply: user(1) })).toEqual([])
    expect({ mode: modeOf(d.state), phase: onlyAsk(d).phase, free: isFree(d.state) }).toEqual({ mode: 'user', phase: 'taken_over', free: false })
  })

  it('a touch during the mount read with an open login ask takes the ask over, as E3 does', () => {
    const d = watching()
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'view_mounted' })
    d.send({ type: 'mode_changed', mode: 'user', gen: 1 })
    expect(d.send({ type: 'mode_replied', seq: 1, reply: agent(0) })).toEqual([])
    expect({ mode: modeOf(d.state), phase: onlyAsk(d).phase, free: isFree(d.state) }).toEqual({ mode: 'user', phase: 'taken_over', free: false })
  })

  it('a touch after the resume of a login ask keeps the ask taken over and sends no resolved answer', () => {
    const d = watching()
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    expect(d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })).toEqual([{ type: 'resume', seq: 2 }])
    expect(d.send({ type: 'mode_changed', mode: 'agent', gen: 2 })).toEqual([])
    expect(d.send({ type: 'mode_changed', mode: 'user', gen: 3 })).toEqual([])
    expect(d.send({ type: 'mode_replied', seq: 2, reply: agent(2) })).toEqual([])
    expect({ mode: modeOf(d.state), call: d.state.modeCall, ask: onlyAsk(d) }).toMatchObject({ mode: 'user', call: null, ask: { phase: 'taken_over', notice: 'browser_not_ready' } })
  })

  it('the agent echo of a login resume with a failed reply sends no resolved answer, because only the reply of the call proves the mode (A9)', () => {
    for (const failure of [{ kind: 'failed' }, { kind: 'no_view' }] as const) {
      const d = watching()
      d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
      d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
      d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
      d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })
      d.send({ type: 'mode_changed', mode: 'agent', gen: 2 })
      expect({ failure: failure.kind, effects: d.send({ type: 'mode_replied', seq: 2, reply: failure }, AT + 3000) }).toEqual({ failure: failure.kind, effects: [] })
      expect(onlyAsk(d).notice).toBe('browser_not_ready')
    }
  })

  it('I cannot do this during a Take over call hands the page back in each echo order, because the user echo of the call is not a touch (A2)', () => {
    for (const order of ['before_reply', 'after_reply'] as const) {
      const d = watching('needs_user')
      d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
      expect(d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })).toEqual([{ type: 'take_over', seq: 1 }])
      expect(d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'cannot' }, AT + 700)).toEqual([
        { type: 'answer', key: HANDOFF_KEY, answer: { tool: 'request_handoff', outcome: 'declined', user_ms: 700 } },
      ])
      if (order === 'before_reply') d.send({ type: 'mode_changed', mode: 'user', gen: 1 })
      const replied = d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
      if (order === 'after_reply') d.send({ type: 'mode_changed', mode: 'user', gen: 1 })
      expect({ order, replied, owner: d.state.modeCall?.owner, presentation: presentationOf(d.state).kind }).toEqual({
        order,
        replied: [{ type: 'resume', seq: 2 }],
        owner: { kind: 'handback' },
        presentation: 'watch',
      })
    }
  })

  it('an agent event during a hand-back whose reply fails ends in mode agent, as E6 does', () => {
    const d = driver()
    expect(d.send({ type: 'mode_changed', mode: 'user', gen: 1 })).toEqual([{ type: 'resume', seq: 1 }])
    expect(d.send({ type: 'mode_changed', mode: 'agent', gen: 2 })).toEqual([])
    expect(d.send({ type: 'mode_replied', seq: 1, reply: { kind: 'failed' } })).toEqual([])
    expect({ mode: modeOf(d.state), call: d.state.modeCall, free: isFree(d.state) }).toEqual({ mode: 'agent', call: null, free: false })
  })

  it('a touch after a hand-back resume decides the mode: the stale agent reply loses, and the touch becomes a free take-over', () => {
    const d = watching()
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'mode_changed', mode: 'user', gen: 1 })
    expect(d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'cannot' }, AT + 500)).toEqual([
      { type: 'resume', seq: 1 },
      { type: 'answer', key: HANDOFF_KEY, answer: { tool: 'request_handoff', outcome: 'declined', user_ms: 500 } },
    ])
    d.send({ type: 'mode_changed', mode: 'agent', gen: 2 })
    d.send({ type: 'mode_changed', mode: 'user', gen: 3 })
    expect(d.send({ type: 'mode_replied', seq: 1, reply: agent(2) })).toEqual([])
    expect({ mode: modeOf(d.state), free: isFree(d.state), call: d.state.modeCall, presentation: presentationOf(d.state) }).toEqual({
      mode: 'user',
      free: true,
      call: null,
      presentation: { kind: 'take_over', chatId: CHAT, ask: null },
    })
  })

  it('a free take-over whose hand-back fails leaves Take over on for the next task, because no free hold outlives user mode (A5)', () => {
    const d = watching()
    expect(d.send({ type: 'free_take_over' })).toEqual([{ type: 'take_over', seq: 1 }])
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    expect(d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('awaiting_confirmation'), step: null }] })).toEqual([])
    expect(d.send({ type: 'free_resume' })).toEqual([{ type: 'resume', seq: 2 }])
    d.send({ type: 'mode_replied', seq: 2, reply: { kind: 'no_view' } })
    const next = taskOf('running', { task_id: 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E3G', spec: { ...cachedTask('running').spec, task_id: 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E3G' } })
    d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: next, step: null }] })
    expect({ presentation: presentationOf(d.state).kind, canTakeOver: runViewOf(d.state, CHAT).canTakeOver }).toEqual({ presentation: 'watch', canTakeOver: true })
    expect(d.send({ type: 'free_take_over' })).toEqual([{ type: 'take_over', seq: 3 }])
  })

  it('a hand-back resume that replies user sets mode unknown and opens no second hand-back until a new mode event', () => {
    const d = driver()
    expect(d.send({ type: 'mode_changed', mode: 'user', gen: 1 })).toEqual([{ type: 'resume', seq: 1 }])
    expect(d.send({ type: 'mode_replied', seq: 1, reply: user(1) })).toEqual([])
    expect({ mode: modeOf(d.state), call: d.state.modeCall }).toEqual({ mode: 'unknown', call: null })
    expect(d.send({ type: 'route_focused', chatId: CHAT })).toEqual([])
    expect(d.send({ type: 'mode_changed', mode: 'user', gen: 2 })).toEqual([{ type: 'resume', seq: 2 }])
  })

  it('a login ask that arrives during a free take-over takes the hold and opens taken_over', () => {
    const login = watching()
    login.send({ type: 'mode_changed', mode: 'user', gen: 1 })
    login.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    expect({ phase: onlyAsk(login).phase, free: isFree(login.state) }).toEqual({ phase: 'taken_over', free: false })
  })

  it('a login ask that opens during the free Take over call takes the hold at the reply, as it does after the reply (A2-4)', () => {
    const during = watching()
    during.send({ type: 'free_take_over' })
    during.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    during.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    const after = watching()
    after.send({ type: 'free_take_over' })
    after.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    after.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    const held = (d: Driver) => ({ phase: onlyAsk(d).phase, control: d.state.control, surface: surfaceOf(d.state).kind, presentation: presentationOf(d.state) })
    const expected = { phase: 'taken_over', control: { mode: 'user', hold: null }, surface: 'none', presentation: { kind: 'take_over', chatId: CHAT, ask: HANDOFF_KEY } }
    expect({ during: held(during), after: held(after) }).toEqual({ during: expected, after: expected })
  })

  it('a payment ask during a free take-over opens in asking, so the review sheet and its flags show over the take-over frame, and I will pay then holds the page (A3)', () => {
    const pay = watching()
    pay.send({ type: 'mode_changed', mode: 'user', gen: 1 })
    pay.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.flagged) })
    const surface = surfaceOf(pay.state)
    expect({
      phase: onlyAsk(pay).phase,
      presentation: presentationOf(pay.state),
      flags: surface.kind === 'ask' && surface.ask.family === 'payment' ? paymentFlagsOf(surface.ask.input, surface.task) : surface.kind,
    }).toEqual({
      phase: 'asking',
      presentation: { kind: 'take_over', chatId: CHAT, ask: null },
      flags: ['total_over_limit', 'quantity_differs', 'total_differs_from_lines'],
    })
    expect(pay.send({ type: 'choose', key: PAYMENT_KEY, choice: 'pay' })).toEqual([{ type: 'take_over', seq: 1 }])
    pay.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    expect({ phase: onlyAsk(pay).phase, free: isFree(pay.state), presentation: presentationOf(pay.state) }).toEqual({
      phase: 'paying',
      free: false,
      presentation: { kind: 'paying', chatId: CHAT, ask: PAYMENT_KEY },
    })
  })

  it('a login ask that opens during the I will pay call of a free hold stays in asking, so the reply holds only the payment ask (A3-2, T6)', () => {
    const d = watching()
    d.send({ type: 'free_take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    d.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    d.send({ type: 'choose', key: PAYMENT_KEY, choice: 'pay' })
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    const opened = d.state.asks.map((ask) => [ask.family, ask.phase])
    const replied = d.send({ type: 'mode_replied', seq: 2, reply: user(1) })
    expect({ opened, replied, asks: d.state.asks.map((ask) => [ask.family, ask.phase]), control: d.state.control, presentation: presentationOf(d.state) }).toEqual({
      opened: [
        ['payment', 'asking'],
        ['resolve', 'asking'],
      ],
      replied: [],
      asks: [
        ['payment', 'paying'],
        ['resolve', 'asking'],
      ],
      control: { mode: 'user', hold: null },
      presentation: { kind: 'paying', chatId: CHAT, ask: PAYMENT_KEY },
    })
  })

  it('while one ask holds the page, a choice of another ask that needs a mode call does nothing, and its answers still act (A3-2)', () => {
    const d = watching()
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    d.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    const before = d.state
    const pay = d.send({ type: 'choose', key: PAYMENT_KEY, choice: 'pay' })
    expect({ pay, same: d.state === before, enabled: choicesOf(paymentAsk('asking')).filter((choice) => canChoose(d.state, paymentAsk('asking'), choice)) }).toEqual({ pay: [], same: true, enabled: ['do_not_buy'] })
    expect({ effects: d.send({ type: 'choose', key: PAYMENT_KEY, choice: 'do_not_buy' }), asks: d.state.asks.map((ask) => [ask.family, ask.phase]), control: d.state.control }).toEqual({
      effects: [{ type: 'answer', key: PAYMENT_KEY, answer: { tool: 'stop_at_payment', outcome: 'abandoned' } }],
      asks: [['resolve', 'taken_over']],
      control: { mode: 'user', hold: null },
    })
  })

  it('a take-over reply for an ask while another ask holds the page puts the ask back in asking, so one ask holds the page (A3-2)', () => {
    const d = watching()
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    d.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    const raced = driver({ ...d.state, modeSeq: 2, modeCall: { seq: 2, call: 'take_over', owner: { kind: 'ask', key: PAYMENT_KEY, chatId: CHAT, choice: 'pay' } } })
    expect({ replied: raced.send({ type: 'mode_replied', seq: 2, reply: user(1) }), asks: raced.state.asks.map((ask) => [ask.family, ask.phase, ask.notice]), control: raced.state.control }).toEqual({
      replied: [],
      asks: [
        ['resolve', 'taken_over', null],
        ['payment', 'asking', null],
      ],
      control: { mode: 'user', hold: null },
    })
  })

  it('an answer to an ask of chat B keeps a stopped hold of chat A, so the page stays with the user until Close (A3-2, T5)', () => {
    const d = driver()
    d.send({ type: 'chats_known', chatIds: CHATS, activeChatId: CHAT })
    d.send({ type: 'route_focused', chatId: CHAT })
    d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('needs_user'), step: null }, { chatId: CHAT_B, task: cachedTask('running'), step: null }] })
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    d.send({ type: 'ask_aborted', key: HANDOFF_KEY })
    d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('expired'), step: null }] })
    const approveKey = askKey(CHAT_B, 'toolu_b')
    d.send({ type: 'ask_opened', request: inChat(handoff(HANDOFF_SEEDS.address, 'toolu_b'), CHAT_B) })
    const approved = d.send({ type: 'choose', key: approveKey, choice: 'approve' }, AT + 800)
    expect({ approved, control: d.state.control, call: d.state.modeCall, presentation: presentationOf(d.state), banner: bannerOf(d.state) }).toEqual({
      approved: [{ type: 'answer', key: approveKey, answer: { tool: 'request_handoff', outcome: 'approved', user_ms: 800 } }],
      control: { mode: 'user', hold: { kind: 'stopped', chatId: CHAT } },
      call: null,
      presentation: { kind: 'take_over', chatId: CHAT, ask: null },
      banner: STOPPED_BANNER,
    })
  })

  it('an answer during a free hold ends the free hold, so Use this listing hands the page back with resume before the answer (C3-16)', () => {
    const d = watching()
    d.send({ type: 'free_take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    d.send({ type: 'ask_opened', request: listing(LISTING_SEEDS.unsure) })
    const accepted = d.send({ type: 'choose', key: askKey(CHAT, 'toolu_listing'), choice: 'accept' })
    expect({ accepted, control: d.state.control, owner: d.state.modeCall?.owner }).toEqual({
      accepted: [
        { type: 'resume', seq: 2 },
        { type: 'answer', key: askKey(CHAT, 'toolu_listing'), answer: { tool: 'confirm_listing', decision: 'user_accepted' } },
      ],
      control: { mode: 'user', hold: null },
      owner: { kind: 'handback' },
    })
  })

  it('a touch with only a payment ask open makes a free hold and keeps the review sheet, so no touch skips the review (A3)', () => {
    const d = watching()
    d.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    d.send({ type: 'mode_changed', mode: 'user', gen: 1 })
    expect({ phase: onlyAsk(d).phase, free: isFree(d.state), surface: surfaceOf(d.state).kind }).toEqual({ phase: 'asking', free: true, surface: 'ask' })
  })
})

const CHAT_B = 'chat-b'
const CHATS = [CHAT, CHAT_B] as const
const ASK_IDS = ['toolu_a', 'toolu_b'] as const
const ASK_SEEDS: readonly ((toolUseId: string, recovered: boolean) => ControlRequest)[] = [
  ...Object.values(HANDOFF_SEEDS).map((input) => (toolUseId: string, recovered: boolean) => handoff(input, toolUseId, recovered)),
  ...Object.values(APPROVAL_SEEDS).map((input) => (toolUseId: string, recovered: boolean) => handoff(input, toolUseId, recovered)),
  ...Object.values(LISTING_SEEDS).map((input) => (toolUseId: string) => listing(input, toolUseId)),
  (toolUseId: string, recovered: boolean) => payment(PAYMENT_SEEDS.plain, toolUseId, recovered),
  (toolUseId: string, recovered: boolean) => payment(PAYMENT_SEEDS.flagged, toolUseId, recovered),
]
const START_OUTCOMES: readonly StartOutcome[] = [{ kind: 'started' }, { kind: 'cancelled' }, { kind: 'refused', code: 'invalid_frame' }, { kind: 'unavailable', reason: 'not_ready' }]
const CANCEL_OUTCOMES: readonly CancelStartOutcome[] = ['cancelled', 'already_answered', 'unavailable']
const CONSENT_EVENTS: readonly (UiAction | SystemEvent)[] = [
  { type: 'consent_agreed' },
  { type: 'consent_declined' },
  { type: 'consent_loaded', granted: true },
  { type: 'consent_loaded', granted: false },
  { type: 'consent_saved', ok: true },
  { type: 'consent_saved', ok: false },
]

function chatOf(index: number): string {
  return CHATS[index] ?? CHAT
}

function inChat(request: ControlRequest, chatId: string): ControlRequest {
  return { ...request, chatId }
}
const CHOICES: readonly Choice[] = Object.keys(CHOICE_LABEL).filter((value): value is Choice => Object.hasOwn(CHOICE_LABEL, value))
const STATUSES: readonly TaskStatus[] = TaskStatus.options
const REPLIES: readonly ModeReply[] = [user(0), agent(0), { kind: 'no_view' }, { kind: 'failed' }]
const MODES: readonly NativeMode[] = NativeMode.options
const PHASE_WEIGHTS: { readonly [P in AgentPhase]: number } = { running: 6, halted: 1, stopped: 1 }
const PHASES: readonly AgentPhase[] = Object.entries(PHASE_WEIGHTS).flatMap(([phase, weight]) => (isPhase(phase) ? Array.from({ length: weight }, () => phase) : []))

function isPhase(value: string): value is AgentPhase {
  return Object.hasOwn(PHASE_WEIGHTS, value)
}

type Command =
  | { readonly kind: 'open'; readonly chat: number; readonly id: number; readonly seed: number; readonly recovered: boolean }
  | { readonly kind: 'abort'; readonly chat: number; readonly id: number }
  | { readonly kind: 'choose'; readonly chat: number; readonly id: number; readonly choice: number; readonly offered: boolean }
  | { readonly kind: 'mode_changed'; readonly mode: number }
  | { readonly kind: 'reply'; readonly reply: number; readonly current: boolean; readonly seq: number; readonly late: boolean }
  | { readonly kind: 'snapshot'; readonly chat: number; readonly status: number; readonly agent: number; readonly gone: boolean; readonly start: number }
  | { readonly kind: 'route'; readonly chat: number; readonly focus: boolean }
  | { readonly kind: 'chats'; readonly active: number }
  | { readonly kind: 'start'; readonly chat: number; readonly cancel: boolean }
  | { readonly kind: 'consent'; readonly event: number }
  | { readonly kind: 'start_settled'; readonly chat: number; readonly outcome: number }
  | { readonly kind: 'cancel_settled'; readonly chat: number; readonly outcome: number }
  | { readonly kind: 'free_take_over' }
  | { readonly kind: 'free_resume' }
  | { readonly kind: 'view_mounted' }
  | { readonly kind: 'chore_read'; readonly current: boolean; readonly seq: number; readonly read: ChoreRead }
  | { readonly kind: 'clock' }
  | { readonly kind: 'keep_control'; readonly chat: number; readonly id: number; readonly current: boolean }
  | { readonly kind: 'dock_toggled' }
  | { readonly kind: 'dock_closed' }
  | { readonly kind: 'watch_tapped' }
  | { readonly kind: 'page_tucked' }
  | { readonly kind: 'page_shown'; readonly chat: number }
  | { readonly kind: 'ask_minimised'; readonly chat: number; readonly id: number; readonly current: boolean }
  | { readonly kind: 'ask_restored'; readonly chat: number; readonly id: number; readonly current: boolean }

function mostly(value: boolean, odds: number): fc.Arbitrary<boolean> {
  return fc.nat(odds).map((n) => (n === 0 ? !value : value))
}

function arbChoreFactsOf(odds: number) {
  return fc.record({
    login_wall: mostly(false, odds),
    otp_prompt: mostly(false, odds),
    challenge: mostly(false, odds),
    location_prompt: mostly(false, odds),
    login_stage: mostly(false, odds),
    payment_stage: mostly(false, 2 * odds),
    modal_open: mostly(false, odds),
  })
}

function arbChoreReadOf(idleMs: fc.Arbitrary<number>, odds: number): fc.Arbitrary<ChoreRead> {
  return fc.oneof(
    {
      arbitrary: fc.record({ kind: fc.constant('read' as const), facts: arbChoreFactsOf(odds), idleMs, active: mostly(true, odds + 2), keyboard: mostly(false, odds - 1), loading: mostly(false, odds + 2) }),
      weight: 2 * odds,
    },
    { arbitrary: fc.constant({ kind: 'no_view' as const }), weight: 1 },
    { arbitrary: fc.constant({ kind: 'failed' as const }), weight: 1 },
  )
}

const arbChoreRead = arbChoreReadOf(fc.oneof(fc.integer({ min: 0, max: 3_000 }), fc.integer({ min: 2_000, max: 12_000 })), 5)
const arbChoreReadCommand = fc.record({ kind: fc.constant('chore_read' as const), current: mostly(true, 5), seq: fc.nat(1000), read: arbChoreRead })
const arbKeepCommand = fc.record({ kind: fc.constant('keep_control' as const), chat: fc.nat(1), id: fc.nat(1), current: mostly(true, 3) })

const arbAt = fc.oneof(fc.integer({ min: AT - 2_000, max: AT + 20_000 }), fc.integer({ min: AT - MAX_USER_MS, max: AT + 2 * MAX_USER_MS }))

const arbCommand: fc.Arbitrary<{ readonly command: Command; readonly at: number }> = fc.record({
  command: fc.oneof(
    { arbitrary: fc.record({ kind: fc.constant('open' as const), chat: fc.nat(1), id: fc.nat(1), seed: fc.nat(ASK_SEEDS.length - 1), recovered: fc.boolean() }), weight: 3 },
    { arbitrary: fc.record({ kind: fc.constant('abort' as const), chat: fc.nat(1), id: fc.nat(1) }), weight: 1 },
    { arbitrary: fc.record({ kind: fc.constant('choose' as const), chat: fc.nat(1), id: fc.nat(1), choice: fc.nat(CHOICES.length - 1), offered: fc.boolean() }), weight: 6 },
    { arbitrary: fc.record({ kind: fc.constant('mode_changed' as const), mode: fc.nat(1) }), weight: 2 },
    { arbitrary: fc.record({ kind: fc.constant('reply' as const), reply: fc.nat(REPLIES.length - 1), current: fc.nat(3).map((n) => n > 0), seq: fc.nat(1000), late: fc.boolean() }), weight: 7 },
    {
      arbitrary: fc.record({ kind: fc.constant('snapshot' as const), chat: fc.nat(1), status: fc.nat(STATUSES.length - 1), agent: fc.nat(PHASES.length - 1), gone: fc.boolean(), start: fc.nat(3) }),
      weight: 3,
    },
    { arbitrary: fc.record({ kind: fc.constant('route' as const), chat: fc.nat(1), focus: fc.boolean() }), weight: 1 },
    { arbitrary: fc.record({ kind: fc.constant('chats' as const), active: fc.nat(2) }), weight: 1 },
    { arbitrary: fc.record({ kind: fc.constant('start' as const), chat: fc.nat(1), cancel: fc.boolean() }), weight: 2 },
    { arbitrary: fc.record({ kind: fc.constant('consent' as const), event: fc.nat(CONSENT_EVENTS.length - 1) }), weight: 2 },
    { arbitrary: fc.record({ kind: fc.constant('start_settled' as const), chat: fc.nat(1), outcome: fc.nat(START_OUTCOMES.length - 1) }), weight: 1 },
    { arbitrary: fc.record({ kind: fc.constant('cancel_settled' as const), chat: fc.nat(1), outcome: fc.nat(CANCEL_OUTCOMES.length - 1) }), weight: 1 },
    { arbitrary: fc.constant({ kind: 'free_take_over' as const }), weight: 1 },
    { arbitrary: fc.constant({ kind: 'free_resume' as const }), weight: 1 },
    { arbitrary: fc.constant({ kind: 'view_mounted' as const }), weight: 1 },
    { arbitrary: arbChoreReadCommand, weight: 4 },
    { arbitrary: fc.constant({ kind: 'clock' as const }), weight: 3 },
    { arbitrary: arbKeepCommand, weight: 1 },
    { arbitrary: fc.constant({ kind: 'dock_toggled' as const }), weight: 2 },
    { arbitrary: fc.constant({ kind: 'dock_closed' as const }), weight: 1 },
    { arbitrary: fc.constant({ kind: 'watch_tapped' as const }), weight: 2 },
    { arbitrary: fc.constant({ kind: 'page_tucked' as const }), weight: 2 },
    { arbitrary: fc.record({ kind: fc.constant('page_shown' as const), chat: fc.nat(1) }), weight: 2 },
    { arbitrary: fc.record({ kind: fc.constant('ask_minimised' as const), chat: fc.nat(1), id: fc.nat(1), current: mostly(true, 3) }), weight: 2 },
    { arbitrary: fc.record({ kind: fc.constant('ask_restored' as const), chat: fc.nat(1), id: fc.nat(1), current: mostly(true, 3) }), weight: 1 },
  ),
  at: arbAt,
})

function eventOf(command: Command, state: AgentUiState): UiAction | SystemEvent {
  switch (command.kind) {
    case 'open':
      return { type: 'ask_opened', request: inChat((ASK_SEEDS[command.seed] ?? ASK_SEEDS[0])(ASK_IDS[command.id] ?? 'toolu_a', command.recovered), chatOf(command.chat)) }
    case 'abort':
      return { type: 'ask_aborted', key: askKey(chatOf(command.chat), ASK_IDS[command.id] ?? 'toolu_a') }
    case 'choose': {
      const key = askKey(chatOf(command.chat), ASK_IDS[command.id] ?? 'toolu_a')
      const ask = state.asks.find((candidate) => candidate.key === key)
      const offered = ask === undefined ? [] : choicesOf(ask)
      const choice = command.offered && offered.length > 0 ? offered[command.choice % offered.length] : CHOICES[command.choice]
      return { type: 'choose', key, choice: choice ?? 'end' }
    }
    case 'mode_changed':
      return { type: 'mode_changed', mode: MODES[command.mode] ?? 'user', gen: knownGenOf(state) + 1 }
    case 'reply': {
      const seq = command.current && state.modeCall !== null ? state.modeCall.seq : command.seq % (state.modeSeq + 2)
      return { type: 'mode_replied', seq, reply: stamped(REPLIES[command.reply] ?? user(0), Math.max(0, knownGenOf(state) - (command.late ? 1 : 0))) }
    }
    case 'snapshot':
      return { type: 'snapshot', agent: PHASES[command.agent] ?? 'running', chats: [{ chatId: chatOf(command.chat), task: snapshotTask(command), step: null }] }
    case 'route':
      return command.focus ? { type: 'route_focused', chatId: chatOf(command.chat) } : { type: 'route_blurred', chatId: chatOf(command.chat) }
    case 'chats':
      return { type: 'chats_known', chatIds: CHATS, activeChatId: CHATS[command.active] ?? null }
    case 'start':
      return { type: command.cancel ? 'cancel_tapped' : 'start_tapped', chatId: chatOf(command.chat), toolUseId: START }
    case 'consent':
      return CONSENT_EVENTS[command.event] ?? { type: 'consent_agreed' }
    case 'start_settled':
      return { type: 'start_settled', key: startKey(chatOf(command.chat), START), chatId: chatOf(command.chat), outcome: START_OUTCOMES[command.outcome] ?? { kind: 'started' } }
    case 'cancel_settled':
      return { type: 'cancel_settled', key: startKey(chatOf(command.chat), START), outcome: CANCEL_OUTCOMES[command.outcome] ?? 'cancelled' }
    case 'free_take_over':
    case 'free_resume':
    case 'view_mounted':
    case 'clock':
    case 'dock_toggled':
    case 'dock_closed':
    case 'watch_tapped':
    case 'page_tucked':
      return { type: command.kind }
    case 'page_shown':
      return { type: 'page_shown', chatId: chatOf(command.chat) }
    case 'ask_minimised': {
      const surface = surfaceOf(state)
      return { type: 'ask_minimised', key: command.current && surface.kind === 'ask' ? surface.ask.key : askKey(chatOf(command.chat), ASK_IDS[command.id] ?? 'toolu_a') }
    }
    case 'ask_restored':
      return { type: 'ask_restored', key: command.current && state.dock.minimised !== null ? state.dock.minimised : askKey(chatOf(command.chat), ASK_IDS[command.id] ?? 'toolu_a') }
    case 'chore_read': {
      const reading = state.chore?.reading ?? null
      return { type: 'chore_read', seq: command.current && reading !== null ? reading : command.seq % (state.choreSeq + 2), read: command.read }
    }
    case 'keep_control':
      return { type: 'keep_control', key: command.current && state.chore !== null ? state.chore.key : askKey(chatOf(command.chat), ASK_IDS[command.id] ?? 'toolu_a') }
  }
}

function snapshotTask(command: Extract<Command, { readonly kind: 'snapshot' }>): TaskState | null {
  if (command.gone) return null
  if (command.start === 1) return startTask()
  if (command.start === 2) return smallProductTask()
  return cachedTask(STATUSES[command.status] ?? 'running')
}

interface Step {
  readonly event: AgentUiEvent
  readonly before: AgentUiState
  readonly after: AgentUiState
  readonly effects: readonly AgentUiEffect[]
}

function traceFrom(start: AgentUiState, commands: readonly { readonly command: Command; readonly at: number }[]): readonly Step[] {
  let state = start
  const steps: Step[] = []
  for (const { command, at } of commands) {
    const event: AgentUiEvent = { ...eventOf(command, state), at }
    const reduced = reduceAgentUi(state, event)
    steps.push({ event, before: state, after: reduced.state, effects: reduced.effects })
    state = reduced.state
  }
  return steps
}

function holderShape(state: AgentUiState): { readonly held: number; readonly freeWithHeld: boolean } {
  const held = state.asks.filter((ask) => ask.phase !== 'asking').length
  return { held: Math.min(held, 2), freeWithHeld: held > 0 && holdOf(state)?.kind === 'free' }
}

function seededStart(build: (d: Driver) => void): AgentUiState {
  const d = driver()
  d.send({ type: 'chats_known', chatIds: CHATS, activeChatId: CHAT })
  d.send({ type: 'route_focused', chatId: CHAT })
  d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('running'), step: null }, { chatId: CHAT_B, task: cachedTask('running'), step: null }] })
  build(d)
  return d.state
}

const START_STATES: readonly AgentUiState[] = [
  seededStart((d) => {
    d.send({ type: 'free_take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    d.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain, 'toolu_a') })
  }),
  seededStart((d) => {
    d.send({ type: 'free_take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('expired'), step: null }, { chatId: CHAT_B, task: cachedTask('running'), step: null }] })
  }),
  seededStart((d) => {
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    d.send({ type: 'ask_opened', request: inChat(handoff(HANDOFF_SEEDS.address, 'toolu_b'), CHAT_B) })
  }),
]

const arbStartState = fc.constantFrom(...START_STATES)

function traceOf(commands: readonly { readonly command: Command; readonly at: number }[]): readonly Step[] {
  let state = reduceAgentUi(initialState(true), { type: 'chats_known', chatIds: CHATS, activeChatId: CHAT, at: AT }).state
  const steps: Step[] = []
  for (const { command, at } of commands) {
    const event: AgentUiEvent = { ...eventOf(command, state), at }
    const reduced = reduceAgentUi(state, event)
    steps.push({ event, before: state, after: reduced.state, effects: reduced.effects })
    state = reduced.state
  }
  return steps
}

function inCloseWindow(state: AgentUiState, at: number): boolean {
  const closedAt = state.dock.closedAt
  return closedAt !== null && Math.abs(at - closedAt) < SWAP_INERT_MS
}

const MODE_EFFECTS: ReadonlySet<AgentUiEffect['type']> = new Set(['take_over', 'resume', 'read_mode'])
const USER_ACTIONS: { readonly [T in UiAction['type']]: true } = {
  choose: true,
  free_take_over: true,
  free_resume: true,
  start_tapped: true,
  cancel_tapped: true,
  consent_agreed: true,
  consent_declined: true,
  route_focused: true,
  route_blurred: true,
  keep_control: true,
  dock_toggled: true,
  dock_closed: true,
  watch_tapped: true,
  page_tucked: true,
  page_shown: true,
  ask_minimised: true,
  ask_restored: true,
}

function isUserAction(type: AgentUiEvent['type']): boolean {
  return Object.hasOwn(USER_ACTIONS, type)
}

function expectResolvedOnOwnAgentReply(steps: readonly Step[]): void {
  for (const { event, before, effects } of steps) {
    for (const effect of effects) {
      if (effect.type !== 'answer' || effect.answer.tool !== 'request_handoff' || effect.answer.outcome !== 'resolved') continue
      expect(event.type).toBe('mode_replied')
      if (event.type !== 'mode_replied') continue
      expect(before.modeCall).toMatchObject({ seq: event.seq, call: 'resume', owner: { kind: 'ask', key: effect.key, choice: 'resume' } })
      const reply = event.reply
      const touchAfter = before.modeCall?.event !== undefined && reply.kind === 'mode' && before.modeCall.event.gen > reply.gen
      expect({ reply: reply.kind === 'mode' ? reply.mode : reply.kind, touchAfter }).toEqual({ reply: 'agent', touchAfter: false })
    }
  }
}

function expectOneModeEffect(steps: readonly Step[]): void {
  for (const { event, before, after, effects } of steps) {
    const mode = effects.filter((effect) => MODE_EFFECTS.has(effect.type))
    expect(mode.length).toBeLessThanOrEqual(1)
    if (mode.length === 1) {
      const ends = event.type === 'mode_replied' && before.modeCall !== null && before.modeCall.seq === event.seq
      expect(before.modeCall === null || ends).toBe(true)
      expect(after.modeCall?.seq).toBe(after.modeSeq)
      expect(mode[0]).toMatchObject({ seq: after.modeSeq })
    }
  }
}

const arbScript = fc.array(arbCommand, { minLength: 10, maxLength: 120, size: 'max' })

describe('M2: properties over random event sequences', () => {
  test.prop([arbScript], params(300))('each ask key gets at most one answer effect, and none after its ask_aborted', (commands) => {
    const epochs = new Map<AskKey, { answers: number; aborted: boolean }>()
    for (const { event, effects } of traceOf(commands)) {
      if (event.type === 'ask_opened') epochs.set(askKey(event.request.chatId, event.request.toolUseId), { answers: 0, aborted: false })
      if (event.type === 'ask_aborted') {
        const epoch = epochs.get(event.key)
        if (epoch !== undefined) epoch.aborted = true
      }
      for (const effect of effects) {
        if (effect.type !== 'answer') continue
        const epoch = epochs.get(effect.key)
        expect(epoch).toMatchObject({ answers: 0, aborted: false })
        if (epoch !== undefined) epoch.answers += 1
      }
    }
  })

  test.prop([arbScript], params(300))('no answer effect carries approved for a commit_method_selected ask', (commands) => {
    for (const { before, effects } of traceOf(commands)) {
      for (const effect of effects) {
        if (effect.type !== 'answer' || effect.answer.tool !== 'request_handoff') continue
        const ask = before.asks.find((candidate) => candidate.key === effect.key)
        const committed = ask !== undefined && ask.family !== 'listing' && ask.family !== 'payment' && ask.input.approval === 'commit_method_selected'
        if (committed) expect(effect.answer.outcome).not.toBe('approved')
      }
    }
  })

  test.prop([arbScript], params(300))('every resolved answer ends a resume owned by that ask with its own reply of mode agent, and no touch came after the resume', (commands) => {
    expectResolvedOnOwnAgentReply(traceOf(commands))
  })

  test.prop([arbScript], params(300))('after a hand-back ends with no event and no agent reply, no hand-back opens until a mode_changed event, a user action, a view mount or the end of a Start resume', (commands) => {
    let blocked = false
    for (const { event, before, after } of traceOf(commands)) {
      const startResumeEnds = event.type === 'mode_replied' && before.modeCall?.seq === event.seq && before.modeCall.owner.kind === 'start'
      if (event.type === 'mode_changed' || event.type === 'view_mounted' || isUserAction(event.type) || startResumeEnds) blocked = false
      const opened = after.modeCall?.owner.kind === 'handback' && after.modeCall.seq !== before.modeCall?.seq
      if (opened) expect({ blocked, event: event.type }).toMatchObject({ blocked: false })
      const call = before.modeCall
      const failed =
        event.type === 'mode_replied' &&
        call !== null &&
        call.seq === event.seq &&
        call.owner.kind === 'handback' &&
        call.event === undefined &&
        !(event.reply.kind === 'mode' && event.reply.mode === 'agent')
      if (failed) blocked = true
    }
  })

  test.prop([arbScript], params(300))('a mode effect leaves only when the state before had no modeCall, or the event is the reply that ends it', (commands) => {
    expectOneModeEffect(traceOf(commands))
  })

  test.prop([arbScript], params(300))('no resume owned by a Start opens while the user holds the page, so a Start never takes the page from a holder (A2-1)', (commands) => {
    for (const { event, before, after } of traceOf(commands)) {
      const call = after.modeCall
      if (call === null || call.owner.kind !== 'start' || call.seq === before.modeCall?.seq) continue
      expect({ event: event.type, holds: holdsUser(after), mode: modeOf(after) }).toEqual({ event: event.type, holds: false, mode: 'unknown' })
    }
  })

  test.prop([arbScript], params(300))('one holder at most: no state holds two asks, and a held ask coexists only with a stopped hold (A3-2, P1, N22-R80)', (commands) => {
    for (const { event, after } of traceOf(commands)) expect({ event: event.type, ...holderShape(after) }).toEqual({ event: event.type, held: Math.min(holderShape(after).held, 1), freeWithHeld: false })
  })

  test.prop([arbStartState, arbScript], params(300))('one holder at most, from a free hold with a payment ask, a stopped hold, or a held login with a second ask (D4-3)', (start, commands) => {
    for (const { event, after } of traceFrom(start, commands)) expect({ event: event.type, ...holderShape(after) }).toEqual({ event: event.type, held: Math.min(holderShape(after).held, 1), freeWithHeld: false })
  })

  test.prop([arbScript], params(300))('a stopped hold ends only on Close, a native agent mode or a mode reply: every other event keeps the same stopped hold (N22-R53, N22-R80, D4-2)', (commands) => {
    for (const { event, before, after } of traceOf(commands)) {
      const hold = holdOf(before)
      if (hold?.kind !== 'stopped') continue
      const allowed = event.type === 'free_resume' || (event.type === 'mode_changed' && event.mode === 'agent') || event.type === 'mode_replied'
      if (!allowed) expect({ event: event.type, hold: holdOf(after) }).toEqual({ event: event.type, hold })
    }
  })

  it('a login ask of chat B that takes the page during a stopped hold of chat A gives the page back to the stopped hold when it ends, not to the agent (D4-T1, N22-R80)', () => {
    const d = driver()
    d.send({ type: 'chats_known', chatIds: CHATS, activeChatId: CHAT })
    d.send({ type: 'route_focused', chatId: CHAT })
    d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('running'), step: null }, { chatId: CHAT_B, task: cachedTask('running'), step: null }] })
    d.send({ type: 'free_take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('expired'), step: null }, { chatId: CHAT_B, task: cachedTask('running'), step: null }] })
    const loginKey = askKey(CHAT_B, 'toolu_b')
    d.send({ type: 'ask_opened', request: inChat(handoff(HANDOFF_SEEDS.login, 'toolu_b'), CHAT_B) })
    const taken = { control: d.state.control, phase: d.state.asks.map((ask) => ask.phase), presentation: presentationOf(d.state).kind }
    const cannot = d.send({ type: 'choose', key: loginKey, choice: 'cannot' }, AT + 500)
    expect({ taken, cannot, control: d.state.control, presentation: presentationOf(d.state), banner: bannerOf(d.state) }).toEqual({
      taken: { control: { mode: 'user', hold: { kind: 'stopped', chatId: CHAT } }, phase: ['taken_over'], presentation: 'take_over' },
      cannot: [{ type: 'answer', key: loginKey, answer: { tool: 'request_handoff', outcome: 'declined', user_ms: 500 } }],
      control: { mode: 'user', hold: { kind: 'stopped', chatId: CHAT } },
      presentation: { kind: 'take_over', chatId: CHAT, ask: null },
      banner: STOPPED_BANNER,
    })
  })

  it('"I will pay" on a payment ask of chat B during a stopped hold of chat A keeps the stopped hold under the paying ask, and "I paid" leaves the page with the user (D4-T2, N22-R80)', () => {
    const d = driver()
    d.send({ type: 'chats_known', chatIds: CHATS, activeChatId: CHAT })
    d.send({ type: 'route_focused', chatId: CHAT })
    d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('running'), step: null }, { chatId: CHAT_B, task: cachedTask('running'), step: null }] })
    d.send({ type: 'free_take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('expired'), step: null }, { chatId: CHAT_B, task: cachedTask('running'), step: null }] })
    const payKey = askKey(CHAT_B, 'toolu_b')
    d.send({ type: 'ask_opened', request: inChat(payment(PAYMENT_SEEDS.plain, 'toolu_b'), CHAT_B) })
    const pay = d.send({ type: 'choose', key: payKey, choice: 'pay' })
    d.send({ type: 'mode_replied', seq: 2, reply: user(1) })
    const paying = { control: d.state.control, phase: d.state.asks.map((ask) => ask.phase), presentation: presentationOf(d.state).kind }
    const paid = d.send({ type: 'choose', key: payKey, choice: 'paid' })
    expect({ pay: pay.map((effect) => effect.type), paying, paid: paid.map((effect) => effect.type), control: d.state.control, presentation: presentationOf(d.state), banner: bannerOf(d.state) }).toEqual({
      pay: ['take_over'],
      paying: { control: { mode: 'user', hold: { kind: 'stopped', chatId: CHAT } }, phase: ['paying'], presentation: 'paying' },
      paid: ['answer'],
      control: { mode: 'user', hold: { kind: 'stopped', chatId: CHAT } },
      presentation: { kind: 'take_over', chatId: CHAT, ask: null },
      banner: STOPPED_BANNER,
    })
  })

  test.prop([arbScript], params(300))('every user_ms is an integer from 0 to MAX_USER_MS', (commands) => {
    for (const { effects } of traceOf(commands)) {
      for (const effect of effects) {
        if (effect.type !== 'answer' || effect.answer.tool !== 'request_handoff') continue
        expect(Number.isInteger(effect.answer.user_ms)).toBe(true)
        expect(effect.answer.user_ms).toBeGreaterThanOrEqual(0)
        expect(effect.answer.user_ms).toBeLessThanOrEqual(MAX_USER_MS)
      }
    }
  })

  test.prop([arbScript], params(300))('after every event, Take over is on when the route chat is watched, no ask is open, no call runs, no notice shows and the mode is not user', (commands) => {
    for (const { after } of traceOf(commands)) {
      const route = after.route
      const status = route === null ? undefined : after.chats.get(route)?.task?.status
      const idle = route !== null && status !== undefined && STATUS_RULES[status].watch && after.asks.length === 0 && after.modeCall === null && after.consent.openFor === null
      if (idle && modeOf(after) !== 'user') expect({ mode: modeOf(after), canTakeOver: runViewOf(after, route).canTakeOver }).toEqual({ mode: modeOf(after), canTakeOver: true })
    }
  })

  test.prop([arbScript], params(300))('every start effect follows a stored grant, leaves with the mode agent and no mode call in flight, and carries a total limit within the task cap (A1, C2, D10)', (commands) => {
    let stored: boolean | null = null
    let saved = false
    for (const { event, after, effects } of traceOf(commands)) {
      if (event.type === 'consent_loaded' && stored === null) stored = event.granted
      if (event.type === 'consent_saved' && event.ok) saved = true
      for (const effect of effects) {
        if (effect.type !== 'start') continue
        const cap = after.chats.get(effect.request.chatId)?.task?.spec.caps.max_total_inr ?? null
        expect({
          grant: stored === true || saved,
          mode: modeOf(after),
          call: after.modeCall,
          withinCap: cap !== null && toPaise(effect.request.settings.max_total_inr) <= toPaise(cap),
        }).toEqual({ grant: true, mode: 'agent', call: null, withinCap: true })
      }
    }
  })

  test.prop([arbScript], params(300))('every button that a view shows as on acts, and every button that it shows as off does nothing (C6)', (commands) => {
    for (const { after } of traceOf(commands)) {
      const acts = (action: UiAction): boolean => reduceAgentUi(after, { ...action, at: AT }).state !== after
      for (const chatId of CHATS) {
        const card = startCardOf(after, chatId, START, null)
        if (card.kind !== 'open') continue
        expect({ chatId, start: card.canStart, cancel: card.canCancel }).toEqual({
          chatId,
          start: acts({ type: 'start_tapped', chatId, toolUseId: START }),
          cancel: acts({ type: 'cancel_tapped', chatId, toolUseId: START }),
        })
      }
      const route = after.route
      if (route !== null) expect({ button: 'take_over', on: runViewOf(after, route).canTakeOver }).toEqual({ button: 'take_over', on: acts({ type: 'free_take_over' }) && presentationOf(after).kind === 'watch' })
      const tapAt = inCloseWindow(after, AT) ? (after.dock.closedAt ?? AT) + SWAP_INERT_MS : AT
      if (route !== null) expect({ target: 'watch', on: watchTargetOf(after, route).enabled }).toEqual({ target: 'watch', on: reduceAgentUi(after, { type: 'watch_tapped', at: tapAt }).state !== after })
      const banner = bannerOf(after)
      if (banner?.kind === 'free') expect({ button: 'free_resume', on: banner.canResume }).toEqual({ button: 'free_resume', on: acts({ type: 'free_resume' }) })
      const surface = surfaceOf(after)
      const shown = surface.kind === 'ask' ? { ask: surface.ask, choices: surface.choices, enabled: surface.enabled } : banner?.kind === 'ask' ? { ask: banner.ask, choices: banner.choices, enabled: banner.enabled } : null
      for (const choice of shown?.choices ?? []) {
        if (shown === null) continue
        expect({ choice, on: shown.enabled.includes(choice) }).toEqual({ choice, on: acts({ type: 'choose', key: shown.ask.key, choice }) })
      }
    }
  }, 30_000)
})

function blocksOf(ask: OpenAsk): readonly ChoreFact[] | null {
  if (ask.family !== 'resolve') return null
  switch (ask.input.kind) {
    case 'login':
      return ['login_wall', 'otp_prompt', 'login_stage', 'modal_open']
    case 'otp':
      return ['otp_prompt', 'modal_open']
    case 'captcha':
      return ['challenge']
    case 'location':
      return ['location_prompt']
    default:
      return null
  }
}

function heldChoreKey(state: AgentUiState): AskKey | null {
  return state.asks.find((ask) => ask.phase === 'taken_over' && blocksOf(ask) !== null)?.key ?? null
}

type AutoResume = Extract<AgentUiEffect, { readonly type: 'resume' }> & { readonly quietMs: number }

function autoResumesOf(effects: readonly AgentUiEffect[]): readonly AutoResume[] {
  return effects.flatMap((effect) => (effect.type === 'resume' && effect.quietMs !== undefined ? [{ ...effect, quietMs: effect.quietMs }] : []))
}

function judgedMode(call: { readonly call: string; readonly event?: ModeStamp }, reply: ModeReply): 'agent' | 'user' | 'none' {
  const event = call.event
  const newer = event === undefined ? null : reply.kind === 'mode' ? (event.gen > reply.gen ? event : null) : event.mode === 'agent' ? null : event
  if (newer !== null) return newer.mode
  return reply.kind === 'mode' ? reply.mode : 'none'
}

interface HoldTrack {
  readonly key: AskKey | null
  witnessed: boolean
  clearSince: number | null
  stopped: boolean
  autoSeq: number | null
}

function freshTrack(key: AskKey | null, witnessed = false): HoldTrack {
  return { key, witnessed, clearSince: null, stopped: false, autoSeq: null }
}

function expectedAutoResume(track: HoldTrack, event: AgentUiEvent, before: AgentUiState): boolean {
  if (event.type !== 'chore_read' || track.key === null || before.chore?.key !== track.key || before.chore.reading !== event.seq) return false
  const ask = before.asks.find((candidate) => candidate.key === track.key)
  const blocks = ask === undefined ? null : blocksOf(ask)
  const read = event.read
  if (ask === undefined || blocks === null || track.stopped || track.autoSeq !== null) return false
  if (read.kind !== 'read') {
    track.clearSince = null
    return false
  }
  const blocked = blocks.some((fact) => read.facts[fact])
  const status = before.chats.get(ask.chatId)?.task?.status
  const guarded = read.facts.payment_stage || status === 'at_payment' || status === 'user_paying' || !read.active || read.keyboard
  const done = track.witnessed && !blocked && !read.loading
  if (blocked) track.witnessed = true
  if (!done || guarded) {
    track.clearSince = null
    return false
  }
  const since = track.clearSince ?? event.at
  track.clearSince = since
  return event.at - since >= 3_000 && read.idleMs >= 2_500 && before.modeCall === null
}

function expectHandBackRules({ start, witnessed, steps }: ChoreRun): void {
  let track = freshTrack(heldChoreKey(start), witnessed)
  for (const { event, before, after, effects } of steps) {
    const auto = autoResumesOf(effects)
    const expected = expectedAutoResume(track, event, before)
    expect({ event: event.type, at: event.at, auto: auto.length }).toEqual({ event: event.type, at: event.at, auto: expected ? 1 : 0 })
    const [opened] = auto
    if (opened !== undefined) {
      const ask = before.asks.find((candidate) => candidate.key === track.key)
      expect({ quietMs: opened.quietMs, seq: opened.seq, call: after.modeCall }).toEqual({
        quietMs: 2_500,
        seq: after.modeSeq,
        call: { seq: after.modeSeq, call: 'resume', owner: { kind: 'ask', key: track.key, chatId: ask?.chatId, choice: 'resume' } },
      })
      track.autoSeq = opened.seq
    }
    if (event.type === 'keep_control' && event.key === track.key && track.autoSeq === null) track.stopped = true
    const call = before.modeCall
    if (event.type === 'mode_replied' && call !== null && call.seq === event.seq && call.seq === track.autoSeq && heldChoreKey(after) === track.key) {
      if (judgedMode(call, event.reply) === 'user') track.clearSince = null
      else track.stopped = true
      track.autoSeq = null
    }
    const next = heldChoreKey(after)
    if (next !== track.key || next === null) track = freshTrack(next)
  }
}

const CHORE_KINDS = ['login', 'otp', 'captcha', 'location', 'identity_check', 'cart_cta'] as const

const NO_CHORE_FACTS: { readonly [F in ChoreFact]: boolean } = { login_wall: false, otp_prompt: false, challenge: false, location_prompt: false, login_stage: false, payment_stage: false, modal_open: false }

const WITNESS_FACTS: { readonly [K in (typeof CHORE_KINDS)[number]]: Partial<Record<ChoreFact, boolean>> | null } = {
  login: { login_wall: true },
  otp: { otp_prompt: true },
  captcha: { challenge: true },
  location: { location_prompt: true },
  identity_check: null,
  cart_cta: null,
}

function heldChoreStart(kind: (typeof CHORE_KINDS)[number], witness: boolean): AgentUiState {
  return seededStart((d) => {
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS[kind], 'toolu_a') })
    d.send({ type: 'choose', key: askKey(CHAT, 'toolu_a'), choice: 'take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    const seen = WITNESS_FACTS[kind]
    if (!witness || seen === null) return
    const facts = { ...NO_CHORE_FACTS, ...seen }
    d.send({ type: 'clock' }, AT + 1_000)
    d.send({ type: 'chore_read', seq: 1, read: { kind: 'read', facts, idleMs: 0, active: true, keyboard: false, loading: false } }, AT + 1_000)
  })
}

const CHORE_STARTS: readonly { readonly state: AgentUiState; readonly witnessed: boolean }[] = [false, true].flatMap((witness) =>
  CHORE_KINDS.map((kind) => ({ state: heldChoreStart(kind, witness), witnessed: witness && WITNESS_FACTS[kind] !== null })),
)

const arbChoreCommand: fc.Arbitrary<Command> = fc.oneof(
  { arbitrary: fc.record({ kind: fc.constant('chore_read' as const), current: mostly(true, 9), seq: fc.nat(1000), read: arbChoreReadOf(fc.oneof(fc.constant(6_000), fc.integer({ min: 0, max: 12_000 })), 9) }), weight: 16 },
  { arbitrary: fc.constant({ kind: 'clock' as const }), weight: 16 },
  { arbitrary: arbKeepCommand, weight: 1 },
  { arbitrary: fc.record({ kind: fc.constant('reply' as const), reply: fc.nat(REPLIES.length - 1), current: mostly(true, 5), seq: fc.nat(1000), late: fc.boolean() }), weight: 3 },
  { arbitrary: fc.record({ kind: fc.constant('mode_changed' as const), mode: fc.nat(1) }), weight: 1 },
  { arbitrary: fc.record({ kind: fc.constant('choose' as const), chat: fc.constant(0), id: fc.constant(0), choice: fc.nat(CHOICES.length - 1), offered: fc.boolean() }), weight: 1 },
  {
    arbitrary: fc.record({ kind: fc.constant('snapshot' as const), chat: fc.nat(1), status: fc.nat(STATUSES.length - 1), agent: fc.constant(0), gone: fc.constant(false), start: fc.constant(0) }),
    weight: 1,
  },
  { arbitrary: fc.record({ kind: fc.constant('open' as const), chat: fc.nat(1), id: fc.nat(1), seed: fc.nat(ASK_SEEDS.length - 1), recovered: fc.boolean() }), weight: 1 },
  { arbitrary: fc.record({ kind: fc.constant('abort' as const), chat: fc.nat(1), id: fc.nat(1) }), weight: 1 },
)

const arbChoreScript = fc
  .tuple(fc.constantFrom(...CHORE_STARTS), fc.array(fc.record({ command: arbChoreCommand, delta: fc.oneof(fc.constant(1_000), fc.integer({ min: 0, max: 3_500 })) }), { minLength: 10, maxLength: 80, size: 'max' }))
  .map(([start, steps]) => {
    let at = AT + 1_000
    return { ...start, commands: steps.map(({ command, delta }) => ({ command, at: (at += delta) })) }
  })

type ChoreRun = { readonly start: AgentUiState; readonly witnessed: boolean; readonly steps: readonly Step[] }

function choreRuns(script: { readonly state: AgentUiState; readonly witnessed: boolean; readonly commands: readonly { readonly command: Command; readonly at: number }[] }): ChoreRun {
  return { start: script.state, witnessed: script.witnessed, steps: traceFrom(script.state, script.commands) }
}

function randomRun(commands: readonly { readonly command: Command; readonly at: number }[]): ChoreRun {
  const steps = traceOf(commands)
  return { start: steps[0]?.before ?? initialState(true), witnessed: false, steps }
}

function expectReadsOneAtATime({ steps }: ChoreRun): void {
  for (const { event, before, after, effects } of steps) {
    const reads = effects.flatMap((effect) => (effect.type === 'read_chore' ? [effect.seq] : []))
    expect(reads.length).toBeLessThanOrEqual(1)
    if (reads.length === 1) {
      expect({ event: event.type, call: after.modeCall, before: before.chore?.reading, key: after.chore?.key, reading: after.chore?.reading }).toEqual({
        event: 'clock',
        call: null,
        before: null,
        key: before.chore?.key,
        reading: reads[0],
      })
    }
    if (after.chore !== null && after.chore.reading !== null) expect(after.chore.reading).toBe(after.choreSeq)
  }
}

function expectReadAtWake({ steps }: ChoreRun): void {
  for (const { after } of steps) {
    const wakeAt = choreWakeAtOf(after)
    const readsAt = (at: number): boolean => reduceAgentUi(after, { type: 'clock', at }).effects.some((effect) => effect.type === 'read_chore')
    expect({ wakeAt, early: wakeAt !== null && readsAt(wakeAt - 1), due: readsAt(wakeAt ?? Number.MAX_SAFE_INTEGER) }).toEqual({ wakeAt, early: false, due: wakeAt !== null })
  }
}

function expectNoReturnAfterKeptOrSpent({ steps }: ChoreRun): void {
  let ended: AskKey | null = null
  for (const { event, before, after, effects } of steps) {
    if (autoResumesOf(effects).length > 0) expect({ event: event.type, key: before.chore?.key }).not.toEqual({ event: event.type, key: ended })
    if (after.chore === null || after.chore.key !== ended) ended = null
    if (ended !== null) expect({ event: event.type, step: after.chore?.step.kind }).toEqual({ event: event.type, step: expect.stringMatching(/^(kept|spent)$/) })
    if (after.chore !== null && (after.chore.step.kind === 'kept' || after.chore.step.kind === 'spent')) ended = after.chore.key
  }
}

function expectWatchOfHeldChore({ steps }: ChoreRun): void {
  for (const { event, after } of steps) expect({ event: event.type, watch: after.chore?.key ?? null }).toEqual({ event: event.type, watch: heldChoreKey(after) })
}

function expectNoNoticeOnRefusal({ steps }: ChoreRun): void {
  const autos = new Set<number>()
  for (const { event, before, after, effects } of steps) {
    for (const auto of autoResumesOf(effects)) autos.add(auto.seq)
    const call = before.modeCall
    if (event.type !== 'mode_replied' || call === null || call.seq !== event.seq || !autos.has(call.seq)) continue
    const key = call.owner.kind === 'ask' ? call.owner.key : null
    const was = before.asks.find((ask) => ask.key === key)
    const now = after.asks.find((ask) => ask.key === key)
    const judged = judgedMode(call, event.reply)
    if (heldChoreKey(after) !== key) continue
    if (judged === 'user' && now !== undefined) expect({ notice: now.notice, step: after.chore?.step.kind }).toEqual({ notice: was?.notice ?? null, step: 'watching' })
    if (judged === 'none' && now !== undefined) expect({ notice: now.notice, step: after.chore?.step.kind }).toEqual({ notice: 'browser_not_ready', step: 'spent' })
  }
}

describe('H: hand-back properties over random event sequences (HB-D1 to HB-D9)', () => {
  test.prop([arbChoreScript], params(300))('1, 2: an automatic resume opens exactly when a resolve ask with a rule saw its block, read clear for 3 s, the user idled 2.5 s and no guard holds', (script) => {
    expectHandBackRules(choreRuns(script))
  })

  test.prop([arbScript], params(300))('1, 2: the same rule holds over the general event script', (commands) => {
    expectHandBackRules(randomRun(commands))
  })

  test.prop([arbChoreScript], params(300))('3: at most one read is in flight, a read leaves only on the clock, and no read leaves while a mode call runs', (script) => expectReadsOneAtATime(choreRuns(script)))

  test.prop([arbScript], params(300))('3: reads stay one at a time over the general event script', (commands) => expectReadsOneAtATime(randomRun(commands)))

  test.prop([arbChoreScript, arbScript], params(300))('3: the clock reads at choreWakeAtOf and not 1 ms before, and reads nothing when it is null, so the store timer and the reducer share one read gate', (script, commands) => {
    expectReadAtWake(choreRuns(script))
    expectReadAtWake(randomRun(commands))
  })

  test.prop([arbChoreScript], params(300))('4: after kept or spent, no automatic resume opens for that key while its watch lasts', (script) => expectNoReturnAfterKeptOrSpent(choreRuns(script)))

  test.prop([arbChoreScript, arbScript], params(300))('5: the watch exists if and only if a resolve ask with a rule is taken over', (script, commands) => {
    expectWatchOfHeldChore(choreRuns(script))
    expectWatchOfHeldChore(randomRun(commands))
  })

  test.prop([arbChoreScript], params(300))('6: a refused or overtaken automatic resume leaves the notice as it was and watches again, and a failed one spends the hold with the notice', (script) =>
    expectNoNoticeOnRefusal(choreRuns(script)),
  )

  test.prop([arbChoreScript], params(300))('7: every resolved answer of the hand-back script ends a resume owned by that ask with its own reply of mode agent, and no touch came after the resume', (script) =>
    expectResolvedOnOwnAgentReply(choreRuns(script).steps),
  )

  test.prop([arbChoreScript], params(300))('7: a mode effect of the hand-back script leaves only when the state before had no modeCall, or the event is the reply that ends it', (script) =>
    expectOneModeEffect(choreRuns(script).steps),
  )

  it('the hand-back script reaches each outcome: an automatic resume, a resolved answer, a refusal, Keep control and a spent hold', () => {
    const seen = new Set<string>()
    for (const script of fc.sample(arbChoreScript, { numRuns: 300, seed: 7 })) {
      for (const { before, after, effects } of choreRuns(script).steps) {
        if (autoResumesOf(effects).length > 0) seen.add('auto')
        const resolved = effects.some((effect) => effect.type === 'answer' && effect.answer.tool === 'request_handoff' && effect.answer.outcome === 'resolved')
        if (resolved && before.chore?.step.kind === 'returning') seen.add('resolved')
        if (before.chore?.step.kind === 'returning' && after.chore?.step.kind === 'watching') seen.add('refused')
        if (after.chore?.step.kind === 'kept') seen.add('kept')
        if (after.chore?.step.kind === 'spent') seen.add('spent')
      }
    }
    expect([...seen].sort()).toEqual(['auto', 'kept', 'refused', 'resolved', 'spent'])
  })
})

const START = 'toolu_start'
const START_KEY = startKey(CHAT, START)
const START_PENDING = { tool_use_id: START, name: 'start_purchase_task', phase: 'start', expires_at: AT + 600_000 } as const
const DEFAULT_REQUEST = { chatId: CHAT, toolUseId: START, targetId: 't1', settings: { max_total_inr: 5000, auto_pick_address: false, auto_apply_coupon: false } }

function startTask(overrides: Partial<TaskState> = {}): TaskState {
  return taskOf('created', { settings: null, pending: START_PENDING, ...overrides })
}

function startDriver(grant: boolean | null, noticeReady = true, task: TaskState = startTask()): Driver {
  const d = driver(initialState(noticeReady))
  d.send({ type: 'chats_known', chatIds: [CHAT], activeChatId: CHAT })
  if (grant !== null) d.send({ type: 'consent_loaded', granted: grant })
  d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task, step: null }] })
  return d
}

function smallProductTask(): TaskState {
  const spec = rigSpec()
  const [target] = spec.targets
  if (target === undefined) throw new Error('the rig spec has no target')
  const parsed = parseContract('TaskState', {
    ...startTask(),
    spec: { ...spec, targets: [{ ...target, expectedPriceInr: 500 }], caps: { ...spec.caps, quantity: 1, max_unit_price_inr: 650, max_total_inr: 1150 } },
  })
  if (!parsed.ok) throw new Error(`the 500 INR task fails TaskState: ${JSON.stringify(parsed.errors)}`)
  return parsed.value
}

const B_START_KEY = startKey(CHAT_B, START)
const B_REQUEST = { ...DEFAULT_REQUEST, chatId: CHAT_B }

type CapPath = 'resume' | 'consent' | 'free_hold' | 'held_ask'

type CapStep = (state: AgentUiState) => UiAction | SystemEvent

function repliedAs(state: AgentUiState, reply: ModeReply): SystemEvent {
  return { type: 'mode_replied', seq: state.modeCall?.seq ?? -1, reply: stamped(reply, knownGenOf(state) + 1) }
}

const arbCapScript = fc
  .record({ path: fc.constantFrom<CapPath>('resume', 'consent', 'free_hold', 'held_ask'), high: fc.integer({ min: 200, max: 10_000_000 }), at: fc.nat(3) })
  .chain((script) => fc.record({ lowered: fc.integer({ min: 100, max: Math.min(script.high, toPaise(5000)) - 1 }) }).map(({ lowered }) => ({ ...script, lowered })))

function cappedStart(maxTotalPaise: number): TaskState {
  const spec = startTask().spec
  return startTask({ spec: { ...spec, caps: { ...spec.caps, max_total_inr: maxTotalPaise / 100 } } })
}

function capDriver(path: CapPath, high: number): Driver {
  const d = driver()
  d.send({ type: 'chats_known', chatIds: CHATS, activeChatId: CHAT })
  d.send({ type: 'route_focused', chatId: CHAT })
  d.send({ type: 'consent_loaded', granted: path !== 'consent' })
  d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('needs_user'), step: null }, { chatId: CHAT_B, task: cappedStart(high), step: null }] })
  if (path === 'free_hold') {
    d.send({ type: 'free_take_over' })
    d.send(repliedAs(d.state, user(0)))
  }
  if (path === 'held_ask') {
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    d.send(repliedAs(d.state, user(0)))
  }
  d.send({ type: 'start_tapped', chatId: CHAT_B, toolUseId: START })
  if (path === 'consent') d.send({ type: 'consent_agreed' })
  return d
}

const CAP_TAILS: { readonly [P in CapPath]: readonly CapStep[] } = {
  resume: [],
  consent: [() => ({ type: 'consent_saved', ok: true })],
  free_hold: [() => ({ type: 'free_resume' })],
  held_ask: [() => ({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })],
}

function holdWithStart(hold: 'free' | 'stopped'): Driver {
  const d = driver()
  d.send({ type: 'chats_known', chatIds: CHATS, activeChatId: CHAT })
  d.send({ type: 'route_focused', chatId: CHAT })
  d.send({ type: 'consent_loaded', granted: true })
  d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('running'), step: null }, { chatId: CHAT_B, task: startTask(), step: null }] })
  d.send({ type: 'free_take_over' })
  d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
  if (hold === 'stopped') d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('expired'), step: null }] })
  return d
}

function heldLoginWithStart(): Driver {
  const d = driver()
  d.send({ type: 'chats_known', chatIds: CHATS, activeChatId: CHAT })
  d.send({ type: 'route_focused', chatId: CHAT })
  d.send({ type: 'consent_loaded', granted: true })
  d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('needs_user'), step: null }, { chatId: CHAT_B, task: startTask(), step: null }] })
  d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
  d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
  d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
  d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })
  d.send({ type: 'start_tapped', chatId: CHAT_B, toolUseId: START })
  return d
}

describe('M3: the Start and consent transitions', () => {
  it('start_tapped with no grant opens the notice and emits no start', () => {
    const d = startDriver(false)
    expect(d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })).toEqual([])
    expect(d.state.consent.openFor).toBe(START_KEY)
    expect(surfaceOf(d.state)).toEqual({ kind: 'consent' })
    expect(d.state.starts.get(START_KEY)).toBeUndefined()
  })

  it('consent_agreed emits only save_consent, and start leaves only after consent_saved ok (A1)', () => {
    const d = startDriver(false)
    d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })
    const agent = driver({ ...d.state, control: { mode: 'agent' } })
    expect(agent.send({ type: 'consent_agreed' })).toEqual([{ type: 'save_consent' }])
    expect({ consent: agent.state.consent, card: startCardOf(agent.state, CHAT, START, null) }).toMatchObject({
      consent: { grant: 'absent', openFor: null, noticeReady: true },
      card: { kind: 'open', busy: 'starting', canStart: false, canCancel: true },
    })
    expect(agent.send({ type: 'consent_saved', ok: true })).toEqual([{ type: 'start', key: START_KEY, request: DEFAULT_REQUEST }])
    expect(agent.state.consent.grant).toBe('granted')
  })

  it('a failed consent save sends no start, keeps the grant absent, and the card shows consent_save_failed (A1)', () => {
    const d = startDriver(false)
    d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })
    const agent = driver({ ...d.state, control: { mode: 'agent' } })
    agent.send({ type: 'consent_agreed' })
    expect(agent.send({ type: 'consent_saved', ok: false })).toEqual([])
    expect({ grant: agent.state.consent.grant, card: startCardOf(agent.state, CHAT, START, null) }).toMatchObject({
      grant: 'absent',
      card: { kind: 'open', busy: null, failure: { kind: 'consent_save_failed' }, canStart: true },
    })
    expect(agent.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })).toEqual([])
    expect(agent.state.consent.openFor).toBe(START_KEY)
  })

  it('consent_saved in mode unknown opens a resume for the Start, and start leaves only after its reply of mode agent', () => {
    const d = startDriver(false)
    d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })
    expect(modeOf(d.state)).toBe('unknown')
    expect(d.send({ type: 'consent_agreed' })).toEqual([{ type: 'save_consent' }])
    expect(d.send({ type: 'consent_saved', ok: true })).toEqual([{ type: 'resume', seq: 1 }])
    expect(d.state.modeCall).toEqual({ seq: 1, call: 'resume', owner: { kind: 'start', key: START_KEY } })
    expect(d.send({ type: 'mode_replied', seq: 1, reply: agent(0) })).toEqual([{ type: 'start', key: START_KEY, request: DEFAULT_REQUEST }])
  })

  it('after a hand-back that leaves mode unknown, start_tapped resumes, and start follows the agent reply', () => {
    const d = startDriver(true)
    expect(d.send({ type: 'mode_changed', mode: 'user', gen: 1 })).toEqual([{ type: 'resume', seq: 1 }])
    d.send({ type: 'mode_replied', seq: 1, reply: { kind: 'no_view' } })
    expect(modeOf(d.state)).toBe('unknown')
    expect(d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })).toEqual([{ type: 'resume', seq: 2 }])
    expect(d.state.modeCall).toEqual({ seq: 2, call: 'resume', owner: { kind: 'start', key: START_KEY } })
    expect(d.send({ type: 'mode_replied', seq: 2, reply: agent(2) })).toEqual([{ type: 'start', key: START_KEY, request: DEFAULT_REQUEST }])
  })

  it('consent_saved in user mode with no holder waits for the hand-back, and start follows its agent reply', () => {
    const d = startDriver(false)
    d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })
    d.send({ type: 'consent_agreed' })
    const user = driver({ ...d.state, control: { mode: 'user', hold: null } })
    expect(user.send({ type: 'consent_saved', ok: true })).toEqual([{ type: 'resume', seq: 1 }])
    expect(user.state.modeCall).toEqual({ seq: 1, call: 'resume', owner: { kind: 'handback' } })
    expect(user.send({ type: 'mode_replied', seq: 1, reply: agent(1) })).toEqual([{ type: 'start', key: START_KEY, request: DEFAULT_REQUEST }])
  })

  it('a Start during an in-flight hand-back waits for it, and after the hand-back fails the Start resumes for itself (A10, C2)', () => {
    const d = startDriver(true)
    expect(d.send({ type: 'mode_changed', mode: 'user', gen: 1 })).toEqual([{ type: 'resume', seq: 1 }])
    expect(d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })).toEqual([])
    expect(d.send({ type: 'mode_replied', seq: 1, reply: { kind: 'no_view' } })).toEqual([{ type: 'resume', seq: 2 }])
    expect(d.send({ type: 'mode_replied', seq: 2, reply: agent(2) })).toEqual([{ type: 'start', key: START_KEY, request: DEFAULT_REQUEST }])
  })

  it('a Start tapped while the user holds a login page waits, also after the resume of that ask fails, and goes out with the resolved answer (A2-1)', () => {
    const d = heldLoginWithStart()
    const failed = d.send({ type: 'mode_replied', seq: 2, reply: { kind: 'failed' } })
    expect({ failed, presentation: presentationOf(d.state), banner: bannerOf(d.state)?.kind, start: d.state.starts.get(B_START_KEY) }).toEqual({
      failed: [],
      presentation: { kind: 'take_over', chatId: CHAT, ask: HANDOFF_KEY },
      banner: 'ask',
      start: { kind: 'starting', wait: 'mode', chatId: CHAT_B, toolUseId: START },
    })
    expect(d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })).toEqual([{ type: 'resume', seq: 3 }])
    expect(d.send({ type: 'mode_replied', seq: 3, reply: agent(2) }).map((effect) => effect.type)).toEqual(['answer', 'start'])
  })

  it('a touch before a Start resume whose event arrives after the agent reply is stale, so the Start stays sent and the page stays with the agent (N22-R78)', () => {
    const d = startDriver(true)
    expect(d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })).toEqual([{ type: 'resume', seq: 1 }])
    expect(d.send({ type: 'mode_replied', seq: 1, reply: agent(2) })).toEqual([{ type: 'start', key: START_KEY, request: DEFAULT_REQUEST }])
    const sent = d.state
    expect(d.send({ type: 'mode_changed', mode: 'user', gen: 1 })).toEqual([])
    expect({ same: d.state === sent, mode: modeOf(d.state), gen: d.state.modeGen }).toEqual({ same: true, mode: 'agent', gen: 2 })
  })

  it('a Start that waits while a touch beats the resume of a held ask keeps waiting, and the page stays with the user (A2-1)', () => {
    const d = heldLoginWithStart()
    d.send({ type: 'mode_changed', mode: 'agent', gen: 2 })
    d.send({ type: 'mode_changed', mode: 'user', gen: 3 })
    const replied = d.send({ type: 'mode_replied', seq: 2, reply: agent(2) })
    expect({ replied, call: d.state.modeCall, presentation: presentationOf(d.state), start: d.state.starts.get(B_START_KEY)?.kind }).toEqual({
      replied: [],
      call: null,
      presentation: { kind: 'take_over', chatId: CHAT, ask: HANDOFF_KEY },
      start: 'starting',
    })
  })

  it('a Start tapped during a free hold opens no resume of its own while the hold exists, and goes out after Resume agent hands the page back (C3-6)', () => {
    const d = holdWithStart('free')
    const tapped = d.send({ type: 'start_tapped', chatId: CHAT_B, toolUseId: START })
    const during = [d.send({ type: 'chats_known', chatIds: CHATS, activeChatId: CHAT_B }), d.send({ type: 'route_focused', chatId: CHAT_B })]
    const waiting = { hold: holdOf(d.state), call: d.state.modeCall, phase: d.state.starts.get(B_START_KEY)?.kind }
    const close = d.send({ type: 'free_resume' })
    const owner = d.state.modeCall?.owner
    expect({ tapped, during, waiting, close, owner, sent: d.send({ type: 'mode_replied', seq: 2, reply: agent(2) }) }).toEqual({
      tapped: [],
      during: [[], []],
      waiting: { hold: { kind: 'free', chatId: CHAT }, call: null, phase: 'starting' },
      close: [{ type: 'resume', seq: 2 }],
      owner: { kind: 'free', chatId: CHAT },
      sent: [{ type: 'start', key: B_START_KEY, request: B_REQUEST }],
    })
  })

  it('a Start tapped during a stopped hold opens no resume of its own while the hold exists, and goes out after Close hands the page back (C3-6)', () => {
    const d = holdWithStart('stopped')
    const tapped = d.send({ type: 'start_tapped', chatId: CHAT_B, toolUseId: START })
    const during = [d.send({ type: 'chats_known', chatIds: CHATS, activeChatId: CHAT_B }), d.send({ type: 'route_focused', chatId: CHAT_B })]
    const waiting = { hold: holdOf(d.state), call: d.state.modeCall, phase: d.state.starts.get(B_START_KEY)?.kind }
    const close = d.send({ type: 'free_resume' })
    const owner = d.state.modeCall?.owner
    expect({ tapped, during, waiting, close, owner, sent: d.send({ type: 'mode_replied', seq: 2, reply: agent(2) }) }).toEqual({
      tapped: [],
      during: [[], []],
      waiting: { hold: { kind: 'stopped', chatId: CHAT }, call: null, phase: 'starting' },
      close: [{ type: 'resume', seq: 2 }],
      owner: { kind: 'handback' },
      sent: [{ type: 'start', key: B_START_KEY, request: B_REQUEST }],
    })
  })

  it('a Start whose open Start goes away while it waits for the mode sends no start, and its phase records no_open_start', () => {
    const d = startDriver(true)
    expect(d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })).toEqual([{ type: 'resume', seq: 1 }])
    d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: null, step: null }] })
    expect(d.send({ type: 'mode_replied', seq: 1, reply: agent(0) })).toEqual([])
    expect(d.state.starts.get(START_KEY)).toEqual({ kind: 'idle', failure: { kind: 'unavailable', reason: 'no_open_start' } })
  })

  it('a Start that waits while a later snapshot lowers the cap sends the lower cap, not the cap of the tap (invariant 10)', () => {
    const d = startDriver(true)
    expect(d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })).toEqual([{ type: 'resume', seq: 1 }])
    d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: smallProductTask(), step: null }] })
    const sent = d.send({ type: 'mode_replied', seq: 1, reply: agent(0) }).flatMap((effect) => (effect.type === 'start' ? [effect.request.settings.max_total_inr] : []))
    expect(sent).toEqual([1150])
  })

  test.prop([arbCapScript], params(300))('a waiting Start sends the cap of the latest snapshot of its open Start, wherever a lowering snapshot lands before the reply (invariant 10, C3-5)', (script) => {
    const d = capDriver(script.path, script.high)
    const lowered: CapStep = () => ({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT_B, task: cappedStart(script.lowered), step: null }] })
    const tail = CAP_TAILS[script.path]
    const at = script.at % (tail.length + 1)
    const steps: readonly CapStep[] = [...tail.slice(0, at), lowered, ...tail.slice(at), (state) => repliedAs(state, agent(0))]
    const sent = steps.flatMap((next) => d.send(next(d.state)).flatMap((effect) => (effect.type === 'start' ? [[effect.key, toPaise(effect.request.settings.max_total_inr)]] : [])))
    expect({ path: script.path, sent }).toEqual({ path: script.path, sent: [[B_START_KEY, script.lowered]] })
  })

  it('a Start whose resume does not reply mode agent sends no start, and the card shows not_ready (C2)', () => {
    const replies: readonly ModeReply[] = [{ kind: 'no_view' }, { kind: 'failed' }, user(1)]
    const seen = replies.map((reply) => {
      const d = startDriver(true)
      d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })
      const effects = d.send({ type: 'mode_replied', seq: 1, reply }).filter((effect) => effect.type === 'start')
      return { reply: reply.kind, effects, card: startCardOf(d.state, CHAT, START, null) }
    })
    for (const { reply, effects, card } of seen) {
      expect({ reply, effects, card }).toMatchObject({ reply, effects: [], card: { kind: 'open', busy: null, failure: { kind: 'unavailable', reason: 'not_ready' }, canStart: true } })
    }
  })

  it('consent_declined closes the notice and emits nothing', () => {
    const d = startDriver(false)
    d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })
    expect(d.send({ type: 'consent_declined' })).toEqual([])
    expect({ consent: d.state.consent, phase: d.state.starts.get(START_KEY), surface: surfaceOf(d.state) }).toEqual({
      consent: { grant: 'absent', openFor: null, noticeReady: true },
      phase: undefined,
      surface: { kind: 'none' },
    })
  })

  it('with noticeReady false, start_tapped sets consent_unavailable and emits no start, also with a grant', () => {
    for (const grant of [false, true]) {
      const d = startDriver(grant, false)
      expect(d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })).toEqual([])
      expect({ grant, phase: d.state.starts.get(START_KEY), openFor: d.state.consent.openFor }).toEqual({
        grant,
        phase: { kind: 'idle', failure: { kind: 'consent_unavailable' } },
        openFor: null,
      })
    }
  })

  it('start_tapped while the grant loads changes nothing', () => {
    const d = startDriver(null)
    const before = d.state
    expect(d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })).toEqual([])
    expect(d.state).toBe(before)
  })

  it('startRequestOf clamps max_total_inr to 1150 for a 500 INR product at quantity 1, and keeps 5000 for a large cap', () => {
    expect(startRequestOf(CHAT, smallProductTask())).toEqual({ ...DEFAULT_REQUEST, settings: { ...DEFAULT_REQUEST.settings, max_total_inr: 1150 } })
    expect(startRequestOf(CHAT, startTask())).toEqual(DEFAULT_REQUEST)
  })

  it('startRequestOf is null with start_grant, with another pending phase, and with no task', () => {
    const granted = startTask({ settings: RIG_SETTINGS, start_grant: { request_id: rigUuid(9), target_id: 't1', expires_at: AT + 60_000 } })
    const device = taskOf('running', { pending: { tool_use_id: 'toolu_step', name: 'browser_step', phase: 'device', expires_at: AT + 60_000 } })
    expect([startRequestOf(CHAT, granted), startRequestOf(CHAT, device), startRequestOf(CHAT, null)]).toEqual([null, null, null])
  })

  it('startCardOf gives halted, open, busy, closed by phase, closed by decoded result, waiting and gone', () => {
    const open = startDriver(true)
    const halted = driver(open.state)
    halted.send({ type: 'snapshot', agent: 'halted', chats: [] })
    expect(startCardOf(halted.state, CHAT, START, null)).toEqual({ kind: 'unavailable', reason: 'halted' })
    expect(startCardOf(open.state, CHAT, START, null)).toEqual({
      kind: 'open',
      task: startTask(),
      request: DEFAULT_REQUEST,
      busy: null,
      failure: null,
      canStart: true,
      canCancel: true,
    })
    const consent = startDriver(false)
    consent.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })
    expect(startCardOf(consent.state, CHAT, START, null)).toMatchObject({ kind: 'open', busy: 'consent' })
    const starting = startDriver(true)
    starting.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })
    expect(startCardOf(starting.state, CHAT, START, null)).toMatchObject({ kind: 'open', busy: 'starting', canStart: false, canCancel: true })
    const granted = startDriver(true, true, startTask({ settings: RIG_SETTINGS, start_grant: { request_id: rigUuid(9), target_id: 't1', expires_at: AT + 60_000 } }))
    expect(startCardOf(granted.state, CHAT, START, null)).toMatchObject({ kind: 'open', busy: 'starting', request: null, canStart: false })
    const cancelling = startDriver(true)
    cancelling.send({ type: 'cancel_tapped', chatId: CHAT, toolUseId: START })
    expect(startCardOf(cancelling.state, CHAT, START, null)).toMatchObject({ kind: 'open', busy: 'cancelling', canStart: false, canCancel: false })
    starting.send({ type: 'start_settled', key: START_KEY, chatId: CHAT, outcome: { kind: 'started' } })
    expect(startCardOf(starting.state, CHAT, START, null)).toEqual({ kind: 'closed', outcome: 'started', canWatch: false, cancelLate: false })
    starting.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('running'), step: null }] })
    expect(startCardOf(starting.state, CHAT, START, null)).toEqual({ kind: 'closed', outcome: 'started', canWatch: true, cancelLate: false })
    const reloaded = driver()
    expect(startCardOf(reloaded.state, CHAT, START, 'cancelled')).toEqual({ kind: 'closed', outcome: 'cancelled', canWatch: false, cancelLate: false })
    expect(startCardOf(reloaded.state, CHAT, START, 'started')).toEqual({ kind: 'closed', outcome: 'started', canWatch: false, cancelLate: false })
    expect(startCardOf(reloaded.state, CHAT, START, 'contract_mismatch')).toEqual({ kind: 'closed', outcome: 'gone', canWatch: false, cancelLate: false })
    expect(startCardOf(reloaded.state, CHAT, START, null)).toEqual({ kind: 'waiting' })
    expect(startCardOf(watching('ordered').state, CHAT, START, null)).toEqual({ kind: 'closed', outcome: 'gone', canWatch: false, cancelLate: false })
  })

  it('a Cancel that loses the race to the grant ends in started with open_run, in each settle order, and the card says the cancel came too late (A6)', () => {
    const seen = (['started_first', 'cancel_first'] as const).map((order) => {
      const d = driver({ ...startDriver(true).state, control: { mode: 'agent' } })
      d.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })
      d.send({ type: 'cancel_tapped', chatId: CHAT, toolUseId: START })
      const started = (): readonly AgentUiEffect[] => d.send({ type: 'start_settled', key: START_KEY, chatId: CHAT, outcome: { kind: 'started' } })
      const refused = (): readonly AgentUiEffect[] => d.send({ type: 'cancel_settled', key: START_KEY, outcome: 'already_answered' })
      const effects = order === 'started_first' ? [...started(), ...refused()] : [...refused(), ...started()]
      d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('running'), step: null }] })
      return { order, effects, card: startCardOf(d.state, CHAT, START, null) }
    })
    expect(seen).toEqual([
      { order: 'started_first', effects: [{ type: 'open_run', chatId: CHAT }], card: { kind: 'closed', outcome: 'started', canWatch: true, cancelLate: true } },
      { order: 'cancel_first', effects: [{ type: 'open_run', chatId: CHAT }], card: { kind: 'closed', outcome: 'started', canWatch: true, cancelLate: true } },
    ])
  })

  it('a started outcome emits open_run, and the cancel rows give the spec phases', () => {
    const started = driver({ ...startDriver(true).state, control: { mode: 'agent' } })
    expect(started.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })).toEqual([{ type: 'start', key: START_KEY, request: DEFAULT_REQUEST }])
    expect(started.send({ type: 'start_settled', key: START_KEY, chatId: CHAT, outcome: { kind: 'started' } })).toEqual([{ type: 'open_run', chatId: CHAT }])
    expect(started.state.starts.get(START_KEY)).toEqual({ kind: 'done', outcome: 'started' })
    expect(started.send({ type: 'start_settled', key: START_KEY, chatId: CHAT, outcome: { kind: 'started' } })).toEqual([])

    const refused = startDriver(true)
    refused.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })
    refused.send({ type: 'start_settled', key: START_KEY, chatId: CHAT, outcome: { kind: 'refused', code: 'invalid_frame' } })
    expect(refused.state.starts.get(START_KEY)).toEqual({ kind: 'idle', failure: { kind: 'refused', code: 'invalid_frame' } })

    const phaseAfter = (...outcomes: readonly ('cancelled' | 'already_answered' | 'unavailable')[]) =>
      outcomes.map((outcome) => {
        const d = startDriver(true)
        expect(d.send({ type: 'cancel_tapped', chatId: CHAT, toolUseId: START })).toEqual([{ type: 'cancel_start', key: START_KEY, chatId: CHAT, toolUseId: START }])
        expect(d.state.starts.get(START_KEY)).toEqual({ kind: 'cancelling' })
        d.send({ type: 'cancel_settled', key: START_KEY, outcome })
        return d.state.starts.get(START_KEY)
      })
    expect(phaseAfter('cancelled', 'already_answered', 'unavailable')).toEqual([
      { kind: 'done', outcome: 'cancelled' },
      { kind: 'idle', failure: null },
      { kind: 'idle', failure: { kind: 'cancel_failed' } },
    ])

    const raced = startDriver(true)
    raced.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })
    raced.send({ type: 'cancel_tapped', chatId: CHAT, toolUseId: START })
    raced.send({ type: 'start_settled', key: START_KEY, chatId: CHAT, outcome: { kind: 'cancelled' } })
    expect(raced.state.starts.get(START_KEY)).toEqual({ kind: 'done', outcome: 'cancelled' })
  })
})

const SCREEN = { width: 390, height: 844 }
const INSETS = { top: 47, bottom: 34 }
const PLACEMENTS: readonly HiddenPlacement[] = ['transparent', 'offscreen']
const PRESENTATIONS: readonly Presentation[] = [
  { kind: 'hidden' },
  { kind: 'watch', chatId: CHAT },
  { kind: 'take_over', chatId: CHAT, ask: null },
  { kind: 'take_over', chatId: CHAT, ask: HANDOFF_KEY },
  { kind: 'paying', chatId: CHAT, ask: PAYMENT_KEY },
]

function frame(presentation: Presentation, hidden: HiddenPlacement) {
  return frameOf(presentation, SCREEN, hidden)
}

type NativeOutcome = 'ok' | 'quiet_refused' | 'no_view' | 'failed'

type NativeCommand =
  | { readonly kind: 'model'; readonly command: Command; readonly at: number }
  | { readonly kind: 'touch' }
  | { readonly kind: 'run'; readonly outcome: NativeOutcome }
  | { readonly kind: 'event' }
  | { readonly kind: 'reply' }

const arbModelCommand = arbCommand.filter(({ command }) => command.kind !== 'mode_changed' && command.kind !== 'reply')

const arbNativeScript = fc.array(
  fc.oneof(
    { arbitrary: arbModelCommand.map(({ command, at }): NativeCommand => ({ kind: 'model', command, at })), weight: 6 },
    { arbitrary: fc.constant<NativeCommand>({ kind: 'touch' }), weight: 2 },
    { arbitrary: fc.record({ kind: fc.constant('run' as const), outcome: fc.constantFrom<NativeOutcome>('ok', 'ok', 'ok', 'ok', 'quiet_refused', 'no_view', 'failed') }), weight: 3 },
    { arbitrary: fc.constant<NativeCommand>({ kind: 'event' }), weight: 2 },
    { arbitrary: fc.constant<NativeCommand>({ kind: 'reply' }), weight: 2 },
  ),
  { minLength: 10, maxLength: 120, size: 'max' },
)

interface NativeStart {
  readonly state: AgentUiState
  readonly native: ModeStamp
  readonly at: number
}

const arbNativeChoreStep: fc.Arbitrary<NativeCommand> = fc.oneof(
  { arbitrary: arbChoreCommand.filter((command) => command.kind !== 'mode_changed' && command.kind !== 'reply').map((command): NativeCommand => ({ kind: 'model', command, at: AT })), weight: 8 },
  { arbitrary: fc.constant<NativeCommand>({ kind: 'touch' }), weight: 1 },
  { arbitrary: fc.record({ kind: fc.constant('run' as const), outcome: fc.constantFrom<NativeOutcome>('ok', 'quiet_refused', 'quiet_refused', 'no_view', 'failed') }), weight: 3 },
  { arbitrary: fc.constant<NativeCommand>({ kind: 'event' }), weight: 2 },
  { arbitrary: fc.constant<NativeCommand>({ kind: 'reply' }), weight: 2 },
)

const arbNativeChoreScript = fc
  .tuple(fc.constantFrom(...CHORE_STARTS), fc.array(fc.record({ step: arbNativeChoreStep, delta: fc.oneof(fc.constant(1_000), fc.integer({ min: 0, max: 3_500 })) }), { minLength: 10, maxLength: 120, size: 'max' }))
  .map(([start, steps]) => {
    let at = AT + 1_000
    const native: NativeStart = { state: start.state, native: { mode: 'user', gen: start.state.modeGen }, at }
    const commands = steps.map(({ step, delta }): NativeCommand => (step.kind === 'model' ? { ...step, at: (at += delta) } : step))
    return { start: native, commands }
  })

interface NativeStep {
  readonly event: UiAction | SystemEvent
  readonly before: AgentUiState
  readonly after: AgentUiState
  readonly native: NativeMode
  readonly pending: number
}

interface NativeRun {
  readonly steps: readonly NativeStep[]
  readonly state: AgentUiState
  readonly native: NativeMode
  readonly quiet: boolean
}

const CALL_TARGET = { take_over: 'user', resume: 'agent', read_mode: null } as const satisfies {
  readonly [C in 'take_over' | 'resume' | 'read_mode']: NativeMode | null
}
const DRAIN_ROUNDS = 200

function defaultNativeStart(): NativeStart {
  return { state: reduceAgentUi(initialState(true), { type: 'chats_known', chatIds: [CHAT], activeChatId: CHAT, at: AT }).state, native: { mode: 'agent', gen: 0 }, at: AT }
}

function nativeRunOf(commands: readonly NativeCommand[], start: NativeStart = defaultNativeStart()): NativeRun {
  let state = start.state
  let native: ModeStamp = start.native
  let now = start.at
  let fired = 0
  let delivered = 0
  const issued: { readonly seq: number; readonly call: keyof typeof CALL_TARGET; readonly quiet: boolean }[] = []
  const events: ModeStamp[] = []
  const replies: { readonly seq: number; readonly reply: ModeReply; readonly after: number }[] = []
  const steps: NativeStep[] = []
  const apply = (event: UiAction | SystemEvent, at = now) => {
    now = at
    const reduced = reduceAgentUi(state, { ...event, at })
    steps.push({ event, before: state, after: reduced.state, native: native.mode, pending: events.length })
    state = reduced.state
    for (const effect of reduced.effects) {
      if (effect.type === 'take_over' || effect.type === 'read_mode') issued.push({ seq: effect.seq, call: effect.type, quiet: false })
      if (effect.type === 'resume') issued.push({ seq: effect.seq, call: effect.type, quiet: effect.quietMs !== undefined })
    }
  }
  const fire = (mode: NativeMode) => {
    native = { mode, gen: native.gen + 1 }
    events.push(native)
    fired += 1
  }
  const run = (outcome: NativeOutcome) => {
    const call = issued.shift()
    if (call === undefined) return
    const after = fired
    const refused = outcome === 'quiet_refused' && call.quiet
    const target = (outcome === 'ok' || outcome === 'quiet_refused') && !refused ? CALL_TARGET[call.call] : null
    if (target !== null && target !== native.mode) fire(target)
    const reply: ModeReply = outcome === 'no_view' || outcome === 'failed' ? { kind: outcome } : { kind: 'mode', ...native }
    replies.push({ seq: call.seq, reply, after })
  }
  const deliverEvent = () => {
    const stamp = events.shift()
    if (stamp === undefined) return
    delivered += 1
    apply({ type: 'mode_changed', ...stamp })
  }
  const deliverReply = () => {
    const next = replies.shift()
    if (next === undefined) return
    while (delivered < next.after) deliverEvent()
    apply({ type: 'mode_replied', seq: next.seq, reply: next.reply })
  }
  const busy = () => issued.length + events.length + replies.length > 0
  for (const command of commands) {
    switch (command.kind) {
      case 'model':
        apply(eventOf(command.command, state), command.at)
        break
      case 'touch':
        if (native.mode === 'agent') fire('user')
        break
      case 'run':
        run(command.outcome)
        break
      case 'event':
        deliverEvent()
        break
      case 'reply':
        deliverReply()
        break
    }
  }
  for (let round = 0; round < DRAIN_ROUNDS && busy(); round += 1) {
    if (issued.length > 0) run('ok')
    else if (events.length > 0) deliverEvent()
    else deliverReply()
  }
  return { steps, state, native: native.mode, quiet: !busy() }
}

function expectMirroredMode(run: NativeRun): void {
  const mirror = modeOf(run.state) === 'unknown' ? 'unknown' : modeOf(run.state) === run.native ? 'same' : 'opposite'
  expect({ quiet: run.quiet, mirror }).toMatchObject({ quiet: true, mirror: expect.stringMatching(/^(same|unknown)$/) })
}

function expectFullFrameOutsideTouchWindow(steps: readonly NativeStep[]): void {
  let window = false
  for (const { event, before, after, native } of steps) {
    if (event.type === 'mode_changed') window = false
    const call = before.modeCall
    if (event.type === 'mode_replied' && call !== null && call.seq === event.seq && call.call === 'resume' && call.event?.mode === 'user') window = true
    if (window) continue
    for (const hidden of PLACEMENTS) {
      if (frame(presentationOf(after), hidden).full) expect({ event: event.type, native, modelSaysAgent: modeOf(after) === 'agent' }).toEqual({ event: event.type, native: 'user', modelSaysAgent: false })
    }
  }
}

function expectFullFrameUser(steps: readonly NativeStep[]): void {
  for (const { after, native } of steps) {
    for (const hidden of PLACEMENTS) {
      if (frame(presentationOf(after), hidden).full) expect({ native, modelSaysAgent: modeOf(after) === 'agent' }).toEqual({ native: 'user', modelSaysAgent: false })
    }
  }
}

function step(id: string, results: readonly ('ok' | 'no_effect' | 'not_run')[]): StepView {
  return {
    toolUseId: id,
    statusLine: `step ${id}`,
    results: results.map((status, index) => ({ index, type: 'click', status, ms: 10 })),
  }
}

describe('M5: the selectors and the layer frame', () => {
  test.prop([arbNativeScript], params(300))('when every native call has run and every event and reply has arrived, the model mode is never the opposite of the native mode', (commands) => {
    expectMirroredMode(nativeRunOf(commands))
  })

  test.prop([arbNativeChoreScript], params(300))('the mode mirror holds over a held chore whose automatic resume the native quiet check can refuse', ({ start, commands }) => {
    expectMirroredMode(nativeRunOf(commands, start))
  })

  it('the native hand-back script reaches an automatic resume that the native quiet check refuses, and one that it runs', () => {
    const seen = new Set<string>()
    for (const { start, commands } of fc.sample(arbNativeChoreScript, { numRuns: 300, seed: 7 })) {
      for (const { event, before, after, native } of nativeRunOf(commands, start).steps) {
        if (event.type !== 'mode_replied' || before.chore?.step.kind !== 'returning' || before.modeCall?.seq !== event.seq) continue
        if (event.reply.kind === 'mode' && event.reply.mode === 'user' && native === 'user' && after.chore?.step.kind === 'watching') seen.add('refused')
        if (event.reply.kind === 'mode' && event.reply.mode === 'agent' && after.chore === null) seen.add('resolved')
      }
    }
    expect([...seen].sort()).toEqual(['refused', 'resolved'])
  })

  it('the simulated native: a touch during the mount read leaves the model in user mode with a free take-over', () => {
    const script: readonly NativeCommand[] = [
      { kind: 'model', command: { kind: 'snapshot', chat: 0, status: STATUSES.indexOf('running'), agent: PHASES.indexOf('running'), gone: false, start: 0 }, at: AT },
      { kind: 'model', command: { kind: 'view_mounted' }, at: AT },
      { kind: 'run', outcome: 'ok' },
      { kind: 'touch' },
      { kind: 'event' },
      { kind: 'reply' },
    ]
    const run = nativeRunOf(script)
    expect({ quiet: run.quiet, mode: modeOf(run.state), free: isFree(run.state), native: run.native }).toEqual({ quiet: true, mode: 'user', free: true, native: 'user' })
  })

  test.prop([arbNativeScript], params(300))('a full frame means native user mode and a model mode other than agent, except from the reply of a resume that judged a stored touch until the next native event (N22-R71, D4-4)', (commands) => {
    expectFullFrameOutsideTouchWindow(nativeRunOf(commands).steps)
  })

  test.prop([arbNativeChoreScript], params(300))('the full frame rule with the touch window holds over a held chore whose automatic resume the native quiet check can refuse', ({ start, commands }) => {
    expectFullFrameOutsideTouchWindow(nativeRunOf(commands, start).steps)
  })

  it('a touch event that reaches the model after a Start resume started is older than the reply generation, so the Start goes out and the frame never fills (N22-R71, N22-R78)', () => {
    const script: readonly NativeCommand[] = [
      { kind: 'model', command: { kind: 'consent', event: 2 }, at: AT },
      { kind: 'model', command: { kind: 'open', chat: 0, id: 0, seed: 0, recovered: false }, at: AT },
      { kind: 'touch' },
      { kind: 'model', command: { kind: 'snapshot', chat: 0, status: STATUSES.indexOf('created'), agent: PHASES.indexOf('running'), gone: false, start: 1 }, at: AT },
      { kind: 'model', command: { kind: 'start', chat: 0, cancel: false }, at: AT },
      { kind: 'run', outcome: 'ok' },
      { kind: 'reply' },
    ]
    const run = nativeRunOf(script)
    const glitch = run.steps.filter(({ after, native }) => frame(presentationOf(after), 'transparent').full && native === 'agent')
    const starts = [...run.state.starts.values()].map((phase) => (phase.kind === 'starting' ? `${phase.kind}:${phase.wait}` : phase.kind))
    expect({ glitch: glitch.length, quiet: run.quiet, native: run.native, mode: modeOf(run.state), gen: run.state.modeGen, asks: run.state.asks.map((ask) => ask.phase), starts }).toEqual({
      glitch: 0,
      quiet: true,
      native: 'agent',
      mode: 'agent',
      gen: 2,
      asks: ['asking'],
      starts: ['starting:worker'],
    })
  })

  test.prop([arbNativeScript], params(300))('a full frame means the native mode is user and the model mode is not agent, also while events are in flight (N22-R78)', (commands) => {
    expectFullFrameUser(nativeRunOf(commands).steps)
  })

  test.prop([arbNativeChoreScript], params(300))('the full frame rule holds also while events are in flight over a held chore whose automatic resume the native quiet check can refuse', ({ start, commands }) => {
    expectFullFrameUser(nativeRunOf(commands, start).steps)
  })

  it('only a user frame is full, so only a user frame takes touches and VoiceOver (B4, B5)', () => {
    const rows = PLACEMENTS.flatMap((hidden) => PRESENTATIONS.map((presentation) => [presentation.kind, frame(presentation, hidden).full]))
    expect(rows).toEqual([
      ['hidden', false],
      ['watch', false],
      ['take_over', true],
      ['take_over', true],
      ['paying', true],
      ['hidden', false],
      ['watch', false],
      ['take_over', true],
      ['take_over', true],
      ['paying', true],
    ])
  })

  test.prop([arbScript], params(300))('while a resume runs, the frame is never full, so the page takes no touch (N22-D23)', (commands) => {
    for (const { after } of traceOf(commands)) {
      if (after.modeCall?.call === 'resume') expect({ owner: after.modeCall.owner.kind, full: frame(presentationOf(after), 'transparent').full }).toEqual({ owner: after.modeCall.owner.kind, full: false })
    }
  })

  it('transparent hidden has opacity 0, offscreen hidden has opacity 1 and clip x equal to the width, and Watch and the take-over show the clip over the whole window', () => {
    expect([frame({ kind: 'hidden' }, 'transparent'), frame({ kind: 'hidden' }, 'offscreen'), frame({ kind: 'watch', chatId: CHAT }, 'transparent'), frame({ kind: 'paying', chatId: CHAT, ask: PAYMENT_KEY }, 'transparent')]).toEqual([
      { opacity: 0, full: false, clip: { x: 0, y: 0, width: 390, height: 844 } },
      { opacity: 1, full: false, clip: { x: 390, y: 0, width: 390, height: 844 } },
      { opacity: 1, full: false, clip: { x: 0, y: 0, width: 390, height: 844 } },
      { opacity: 1, full: true, clip: { x: 0, y: 0, width: 390, height: 844 } },
    ])
  })

  it('every clip covers the full window height from the top, so the page rect inside it is the page rect on screen in every presentation (CC-D1)', () => {
    for (const screen of [SCREEN, { width: 375, height: 667 }, { width: 430, height: 932 }]) {
      for (const hidden of PLACEMENTS) {
        for (const presentation of PRESENTATIONS) {
          const { clip } = frameOf(presentation, screen, hidden)
          expect({ kind: presentation.kind, y: clip.y, width: clip.width, height: clip.height, x: clip.x === 0 || clip.x === screen.width }).toEqual({ kind: presentation.kind, y: 0, width: screen.width, height: screen.height, x: true })
        }
      }
      expect(pageRectOf(screen, INSETS)).toEqual({ x: 0, y: 47, width: screen.width, height: screen.height - 81 })
    }
  })

  it('presentation: Watch needs a focused route and a watch status, an owned ask gives take_over, a payment gives paying, a resume drops ownership', () => {
    expect(presentationOf(watching().state)).toEqual({ kind: 'watch', chatId: CHAT })
    expect(presentationOf(watching('created').state)).toEqual({ kind: 'hidden' })
    const blurred = watching()
    blurred.send({ type: 'route_blurred', chatId: CHAT })
    expect(presentationOf(blurred.state)).toEqual({ kind: 'hidden' })
    const login = watching()
    login.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    login.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    expect(presentationOf(login.state)).toEqual({ kind: 'watch', chatId: CHAT })
    login.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    expect(presentationOf(login.state)).toEqual({ kind: 'take_over', chatId: CHAT, ask: HANDOFF_KEY })
    login.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })
    expect(presentationOf(login.state)).toEqual({ kind: 'watch', chatId: CHAT })
    const pay = driver()
    pay.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    pay.send({ type: 'choose', key: PAYMENT_KEY, choice: 'pay' })
    pay.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    expect(presentationOf(pay.state)).toEqual({ kind: 'paying', chatId: CHAT, ask: PAYMENT_KEY })
    pay.send({ type: 'choose', key: PAYMENT_KEY, choice: 'give_back' })
    expect(presentationOf(pay.state)).toEqual({ kind: 'hidden' })
  })

  it('presentation: a hand-back or the Resume of a held ask drops the user frame, a Start waits for the holder, and an agent reply ends every hold', () => {
    const free = driver()
    free.send({ type: 'chats_known', chatIds: [CHAT], activeChatId: CHAT })
    expect(free.send({ type: 'mode_changed', mode: 'user', gen: 1 })).toEqual([{ type: 'resume', seq: 1 }])
    free.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('running'), step: null }] })
    expect({ control: free.state.control, owner: free.state.modeCall?.owner, presentation: presentationOf(free.state) }).toEqual({
      control: { mode: 'user', hold: null },
      owner: { kind: 'handback' },
      presentation: { kind: 'hidden' },
    })
    free.send({ type: 'mode_replied', seq: 1, reply: agent(2) })
    expect({ free: isFree(free.state), presentation: presentationOf(free.state) }).toEqual({ free: false, presentation: { kind: 'hidden' } })
    const resumed = watching()
    resumed.send({ type: 'free_take_over' })
    resumed.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    expect(resumed.send({ type: 'free_resume' })).toEqual([{ type: 'resume', seq: 2 }])
    expect({ free: isFree(resumed.state), presentation: presentationOf(resumed.state) }).toEqual({ free: true, presentation: { kind: 'watch', chatId: CHAT } })
    const login = startDriver(true)
    login.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    login.send({ type: 'mode_changed', mode: 'user', gen: 1 })
    expect(presentationOf(login.state)).toEqual({ kind: 'take_over', chatId: CHAT, ask: HANDOFF_KEY })
    expect(login.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })).toEqual([])
    expect(presentationOf(login.state)).toEqual({ kind: 'take_over', chatId: CHAT, ask: HANDOFF_KEY })
    expect(login.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })).toEqual([{ type: 'resume', seq: 1 }])
    expect(presentationOf(login.state)).toEqual({ kind: 'hidden' })
    const replied = login.send({ type: 'mode_replied', seq: 1, reply: agent(2) })
    expect({ replied, asks: login.state.asks, presentation: presentationOf(login.state) }).toEqual({
      replied: [
        { type: 'answer', key: HANDOFF_KEY, answer: { tool: 'request_handoff', outcome: 'resolved', user_ms: 0 } },
        { type: 'start', key: START_KEY, request: DEFAULT_REQUEST },
      ],
      asks: [],
      presentation: { kind: 'hidden' },
    })
  })

  it('surface: the notice comes first, an owned take-over shows no sheet, and elsewhere is true when the ask chat is not the route or active chat', () => {
    const notice = startDriver(false)
    notice.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.address) })
    notice.send({ type: 'start_tapped', chatId: CHAT, toolUseId: START })
    expect(surfaceOf(notice.state)).toEqual({ kind: 'consent' })
    const owned = watching()
    owned.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    owned.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.address, 'toolu_second') })
    owned.send({ type: 'mode_changed', mode: 'user', gen: 1 })
    expect(presentationOf(owned.state)).toEqual({ kind: 'take_over', chatId: CHAT, ask: HANDOFF_KEY })
    expect(surfaceOf(owned.state)).toEqual({ kind: 'none' })
    const here = watching()
    here.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.address) })
    expect(surfaceOf(here.state)).toMatchObject({ kind: 'ask', task: cachedTask('running'), choices: ['approve', 'decline', 'end'], elsewhere: false })
    here.send({ type: 'route_blurred', chatId: CHAT })
    expect(surfaceOf(here.state)).toMatchObject({ kind: 'ask', elsewhere: false })
    here.send({ type: 'chats_known', chatIds: [CHAT, 'chat-b'], activeChatId: 'chat-b' })
    expect(surfaceOf(here.state)).toMatchObject({ kind: 'ask', elsewhere: true })
    here.send({ type: 'route_focused', chatId: CHAT })
    expect(surfaceOf(here.state)).toMatchObject({ kind: 'ask', elsewhere: false })
  })

  it('banner: owned ask, free with canResume, or null', () => {
    const login = watching()
    expect(bannerOf(login.state)).toBeNull()
    login.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    login.send({ type: 'mode_changed', mode: 'user', gen: 1 })
    expect(bannerOf(login.state)).toEqual({ kind: 'ask', ask: onlyAsk(login), choices: ['resume', 'cannot', 'end'], pending: false, enabled: ['resume', 'cannot', 'end'], handingBack: false })
    const free = watching()
    free.send({ type: 'mode_changed', mode: 'user', gen: 1 })
    expect(bannerOf(free.state)).toEqual({ kind: 'free', canResume: true, notice: null, stopped: false })
    free.send({ type: 'view_mounted' })
    expect(bannerOf(free.state)).toEqual({ kind: 'free', canResume: false, notice: null, stopped: false })
  })

  it('banner: while the resume of a held ask runs, the banner keeps that ask with its exits on and its own button pending, and an exit still answers (B2)', () => {
    const login = watching()
    login.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    login.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    login.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    login.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })
    expect({ presentation: presentationOf(login.state).kind, surface: surfaceOf(login.state).kind, banner: bannerOf(login.state) }).toEqual({
      presentation: 'watch',
      surface: 'none',
      banner: { kind: 'ask', ask: onlyAsk(login), choices: ['resume', 'cannot', 'end'], pending: true, enabled: ['cannot', 'end'], handingBack: true },
    })
    expect(login.send({ type: 'choose', key: HANDOFF_KEY, choice: 'cannot' }, AT + 900)).toEqual([
      { type: 'answer', key: HANDOFF_KEY, answer: { tool: 'request_handoff', outcome: 'declined', user_ms: 900 } },
    ])
    const pay = driver()
    pay.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    pay.send({ type: 'choose', key: PAYMENT_KEY, choice: 'pay' })
    pay.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    pay.send({ type: 'choose', key: PAYMENT_KEY, choice: 'give_back' })
    expect(bannerOf(pay.state)).toEqual({ kind: 'ask', ask: onlyAsk(pay), choices: ['paid', 'not_paid', 'give_back'], pending: true, enabled: ['paid', 'not_paid'], handingBack: true })
    const handback = watching()
    handback.send({ type: 'mode_changed', mode: 'user', gen: 1 })
    handback.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('awaiting_confirmation'), step: null }] })
    handback.send({ type: 'free_resume' })
    expect({ owner: handback.state.modeCall?.owner, banner: bannerOf(handback.state) }).toEqual({ owner: { kind: 'handback' }, banner: null })
  })

  it('runViewOf: nowLine and canTakeOver, which needs Watch, no modeCall, mode not user and no sheet', () => {
    const d = watching()
    expect(runViewOf(d.state, CHAT)).toEqual({ agent: 'running', task: cachedTask('running'), feed: [], nowLine: 'Working in the store', canTakeOver: true })
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.address) })
    expect(runViewOf(d.state, CHAT)).toMatchObject({ nowLine: HANDOFF_SEEDS.address.status_line, canTakeOver: false })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'approve' })
    expect(runViewOf(d.state, CHAT)).toMatchObject({ nowLine: 'Working in the store', canTakeOver: true })
    d.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    expect(runViewOf(d.state, CHAT)).toMatchObject({ nowLine: PAYMENT_SEEDS.plain.summary_line, canTakeOver: false })
    const busy = watching()
    busy.send({ type: 'view_mounted' })
    expect(runViewOf(busy.state, CHAT).canTakeOver).toBe(false)
    busy.send({ type: 'mode_replied', seq: 1, reply: agent(0) })
    expect(runViewOf(busy.state, CHAT).canTakeOver).toBe(true)
    const user = watching()
    user.send({ type: 'mode_changed', mode: 'user', gen: 1 })
    expect(runViewOf(user.state, CHAT).canTakeOver).toBe(false)
    expect(runViewOf(watching('ordered').state, CHAT)).toMatchObject({ nowLine: null, canTakeOver: false })
    const blurred = watching()
    blurred.send({ type: 'route_blurred', chatId: CHAT })
    expect(runViewOf(blurred.state, CHAT).canTakeOver).toBe(false)
  })

  it('composerLockOf gives start_open, shopping or null for every status', () => {
    const locks = Object.fromEntries(STATUSES.map((status) => [status, composerLockOf(watching(status).state, CHAT)]))
    expect(locks).toEqual({
      created: 'start_open',
      running: 'shopping',
      needs_user: 'shopping',
      at_payment: 'shopping',
      user_paying: 'shopping',
      awaiting_confirmation: null,
      ordered: null,
      abandoned: null,
      aborted: null,
      expired: null,
      failed: null,
    })
    expect(composerLockOf(driver().state, CHAT)).toBeNull()
  })

  it('paymentFlagsOf gives each flag in paise, uses the clamped default limit with null settings, and gives only the sum flag with no task', () => {
    const task = cachedTask('at_payment')
    expect(paymentFlagsOf(PAYMENT_SEEDS.flagged, task)).toEqual(['total_over_limit', 'quantity_differs', 'total_differs_from_lines'])
    expect(paymentFlagsOf(PAYMENT_SEEDS.plain, task)).toEqual([])
    const line = { title: 'Whey', quantity: 1, unit_price_inr: 2873.85, line_total_inr: 2873.85 }
    expect(paymentFlagsOf({ summary_line: 'Pay', lines: [line], total_inr: 2873.85 }, task)).toEqual([])
    expect(paymentFlagsOf({ summary_line: 'Pay', lines: [{ ...line, unit_price_inr: 2873.86, line_total_inr: 2873.86 }], total_inr: 2873.86 }, task)).toEqual(['unit_over_cap'])
    expect(paymentFlagsOf({ summary_line: 'Pay', lines: [{ ...line, unit_price_inr: 1000, line_total_inr: 3000 }], total_inr: 3000 }, task)).toEqual([])
    expect(paymentFlagsOf({ summary_line: 'Pay', lines: [{ ...line, unit_price_inr: 1000, line_total_inr: 3000.01 }], total_inr: 3000.01 }, task)).toEqual(['total_over_limit'])
    const floatSum = { summary_line: 'Pay', lines: [{ ...line, unit_price_inr: 1000.1, line_total_inr: 1000.1 }, { ...line, unit_price_inr: 1000.2, line_total_inr: 1000.2 }], total_inr: 1999.3 }
    expect(paymentFlagsOf(floatSum, task)).toEqual(['extra_lines'])
    expect(paymentFlagsOf({ ...floatSum, total_inr: 1999.29 }, task)).toEqual(['extra_lines', 'total_differs_from_lines'])
    expect(paymentFlagsOf({ ...floatSum, fees_inr: 10, discount_inr: 10.5, total_inr: 1999.8 }, task)).toEqual(['extra_lines'])
    const unset = startTask()
    expect(paymentFlagsOf({ ...PAYMENT_SEEDS.flagged, total_inr: 90_000 }, unset)).toEqual(['total_over_limit', 'quantity_differs', 'total_differs_from_lines'])
    expect(paymentFlagsOf(PAYMENT_SEEDS.flagged, null)).toEqual(['total_differs_from_lines'])
  })

  it('paymentFlagsOf names a second cart line as an extra item, not as a quantity (2026-10-20 simulator run)', () => {
    const task = cachedTask('at_payment')
    const creatine = { title: 'MuscleBlaze Creatine 100 g', quantity: 1, unit_price_inr: 549, line_total_inr: 549 }
    const extra = { title: 'Organic India Ashwagandha 60 pcs', quantity: 1, unit_price_inr: 270, line_total_inr: 270 }
    expect(paymentFlagsOf({ summary_line: 'Pay', lines: [creatine, extra], fees_inr: 2, total_inr: 821 }, task)).toEqual(['extra_lines'])
    expect(paymentFlagsOf({ summary_line: 'Pay', lines: [creatine], fees_inr: 2, total_inr: 551 }, task)).toEqual([])
    expect(paymentFlagsOf({ summary_line: 'Pay', lines: [{ ...creatine, quantity: 2, line_total_inr: 1098 }], total_inr: 1098 }, task)).toEqual(['quantity_differs'])
    expect(paymentFlagsOf(PAYMENT_SEEDS.plain, null)).toEqual([])
  })

  it('totalLimitOf gives the one limit that the Start request, the card and the flags use: the settings, else the clamped default (C12)', () => {
    const limits = [startTask(), smallProductTask(), cachedTask('running')].map((task) => ({
      limit: totalLimitOf(task),
      request: startRequestOf(CHAT, task)?.settings.max_total_inr ?? null,
      flagged: paymentFlagsOf({ ...PAYMENT_SEEDS.plain, total_inr: totalLimitOf(task) + 0.01, lines: [{ ...PAYMENT_SEEDS.plain.lines[0], line_total_inr: totalLimitOf(task) + 0.01 }] }, task).includes('total_over_limit'),
    }))
    expect(limits).toEqual([
      { limit: 5000, request: 5000, flagged: true },
      { limit: 1150, request: 1150, flagged: true },
      { limit: 3000, request: null, flagged: true },
    ])
  })

  it('agentTargetOf gives the target of the grant once the Start is granted, else the first agent target (C12)', () => {
    const spec = rigSpec()
    const [first] = spec.targets
    if (first === undefined) throw new Error('the rig spec has no target')
    const second = { ...first, targetId: 't2', merchantName: 'Second store' }
    const twoTargets = { ...spec, targets: [first, second] }
    const open = parseContract('TaskState', { ...startTask(), spec: twoTargets })
    const granted = parseContract('TaskState', { ...startTask(), spec: twoTargets, settings: RIG_SETTINGS, start_grant: { request_id: rigUuid(9), target_id: 't2', expires_at: AT + 60_000 } })
    if (!open.ok || !granted.ok) throw new Error('the two-target task fails TaskState')
    expect([agentTargetOf(open.value)?.targetId, startRequestOf(CHAT, open.value)?.targetId, agentTargetOf(granted.value)?.targetId]).toEqual(['t1', 't1', 't2'])
  })

  it('the feed ticks only when every result is ok, resets on a new task ID, skips a step of an older task, and keeps 50 lines', () => {
    const d = watching()
    const read = (task: TaskState, view: StepView | null) => d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task, step: view }] })
    const running = cachedTask('running')
    read(running, step('s1', ['ok', 'ok']))
    read(running, step('s1', ['ok', 'ok']))
    read(running, step('s2', ['ok', 'no_effect', 'not_run']))
    read(running, step('s3', []))
    expect(runViewOf(d.state, CHAT).feed).toEqual([
      { toolUseId: 's1', statusLine: 'step s1', outcome: 'ok' },
      { toolUseId: 's2', statusLine: 'step s2', outcome: 'no_effect' },
      { toolUseId: 's3', statusLine: 'step s3', outcome: 'ok' },
    ])
    const next = taskOf('running', { task_id: 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E3G', spec: { ...running.spec, task_id: 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E3G' } })
    read(next, step('s3', ['ok']))
    expect(runViewOf(d.state, CHAT).feed).toEqual([])
    read(next, step('n1', ['ok']))
    expect(runViewOf(d.state, CHAT).feed).toEqual([{ toolUseId: 'n1', statusLine: 'step n1', outcome: 'ok' }])
    for (let i = 0; i < FEED_LIMIT + 5; i += 1) read(next, step(`m${i}`, ['ok']))
    const feed = runViewOf(d.state, CHAT).feed
    expect({ length: feed.length, first: feed[0]?.toolUseId, last: feed[feed.length - 1]?.toolUseId }).toEqual({ length: FEED_LIMIT, first: 'm5', last: `m${FEED_LIMIT + 4}` })
  })

  it('chatsToRead joins the known chats, the ask chats and the route chat', () => {
    const d = driver()
    d.send({ type: 'chats_known', chatIds: ['chat-b', CHAT], activeChatId: 'chat-b' })
    d.send({ type: 'ask_opened', request: { tool: 'request_handoff', chatId: 'chat-c', toolUseId: 'toolu_c', recovered: false, input: HANDOFF_SEEDS.address } })
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.address) })
    d.send({ type: 'route_focused', chatId: 'chat-d' })
    expect(chatsToRead(d.state)).toEqual(['chat-b', CHAT, 'chat-c', 'chat-d'])
  })
})

describe('CC: the dock state (CC-D4, CC-D7, CC-D8)', () => {
  const WATCH_KEY = `watch:${CHAT}:none`

  it('dock_toggled opens the panel on the current dock key at its time, and a second dock_toggled closes it, with no effect', () => {
    const d = watching()
    const key = dockKeyOf(d.state)
    const opened = d.send({ type: 'dock_toggled' }, AT + 5)
    const open = { dock: d.state.dock, panelOpen: panelOpenOf(d.state) }
    const closed = d.send({ type: 'dock_toggled' }, AT + 900)
    expect({ key, opened, open, closed, after: d.state.dock, panelOpen: panelOpenOf(d.state) }).toEqual({
      key: WATCH_KEY,
      opened: [],
      open: { dock: { panel: { key: WATCH_KEY, openedAt: AT + 5 }, closedAt: null, tucked: null, minimised: null, shownAt: null }, panelOpen: true },
      closed: [],
      after: { panel: null, closedAt: null, tucked: null, minimised: null, shownAt: null },
      panelOpen: false,
    })
  })

  it('dock_toggled with no dock and dock_closed with no panel give back the same state object', () => {
    const d = driver()
    d.send({ type: 'chats_known', chatIds: [CHAT], activeChatId: CHAT })
    d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('running'), step: null }] })
    const before = d.state
    d.send({ type: 'dock_toggled' })
    const toggled = d.state
    d.send({ type: 'dock_closed' })
    expect({ key: dockKeyOf(before), toggled: toggled === before, closed: d.state === before }).toEqual({ key: null, toggled: true, closed: true })
  })

  it('dock_closed closes an open panel and emits nothing', () => {
    const d = watching()
    d.send({ type: 'dock_toggled' })
    expect({ effects: d.send({ type: 'dock_closed' }), dock: d.state.dock }).toEqual({ effects: [], dock: { panel: null, closedAt: null, tucked: null, minimised: null, shownAt: null } })
  })

  it('watch_tapped with the panel open only closes the panel: no effect and no other change, so a tap meant to close the panel never pauses the agent (CC-D4)', () => {
    const d = watching()
    d.send({ type: 'dock_toggled' })
    const before = d.state
    const effects = d.send({ type: 'watch_tapped' })
    expect({ effects, state: d.state }).toEqual({ effects: [], state: { ...before, dock: { ...before.dock, panel: null, closedAt: AT } } })
  })

  it('a double tap on the page that closes the panel never takes over: a second tap 120 ms later does nothing, and a tap 300 ms after the close takes over (M2)', () => {
    const d = watching()
    d.send({ type: 'dock_toggled' }, AT + 100)
    const close = d.send({ type: 'watch_tapped' }, AT + 2_000)
    const closed = d.state
    const second = d.send({ type: 'watch_tapped' }, AT + 2_120)
    const same = d.state === closed
    const edge = d.send({ type: 'watch_tapped' }, AT + 2_299)
    expect({ close, second, same, edge, late: d.send({ type: 'watch_tapped' }, AT + 2_300) }).toEqual({ close: [], second: [], same: true, edge: [], late: [{ type: 'take_over', seq: 1 }] })
  })

  it('watch_tapped with the panel closed starts the free take-over, as free_take_over does (CC-D8)', () => {
    const tapped = watching()
    const pressed = watching()
    const effects = tapped.send({ type: 'watch_tapped' })
    expect({ effects, same: pressed.send({ type: 'free_take_over' }), state: tapped.state }).toEqual({ effects: [{ type: 'take_over', seq: 1 }], same: effects, state: pressed.state })
  })

  it('a free take-over closes an open panel, and the panel stays closed after the resume', () => {
    const d = watching()
    d.send({ type: 'dock_toggled' })
    d.send({ type: 'free_take_over' })
    const during = d.state.dock
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    const held = { dock: d.state.dock, key: dockKeyOf(d.state) }
    d.send({ type: 'free_resume' })
    d.send({ type: 'mode_replied', seq: 2, reply: agent(2) })
    expect({ during, held, after: d.state.dock, key: dockKeyOf(d.state) }).toEqual({
      during: { panel: { key: WATCH_KEY, openedAt: AT }, closedAt: null, tucked: null, minimised: null, shownAt: null },
      held: { dock: { panel: null, closedAt: null, tucked: null, minimised: null, shownAt: null }, key: `take_over:${CHAT}:free` },
      after: { panel: null, closedAt: null, tucked: null, minimised: null, shownAt: null },
      key: WATCH_KEY,
    })
  })

  it('watchTargetOf shows the target for a watched status, and turns it on for a free take-over or an open panel', () => {
    const d = watching()
    const idle = watchTargetOf(d.state, CHAT)
    d.send({ type: 'ask_opened', request: listing(LISTING_SEEDS.unsure) })
    const sheet = watchTargetOf(d.state, CHAT)
    d.send({ type: 'dock_toggled' })
    expect({ idle, sheet, panel: watchTargetOf(d.state, CHAT), ended: watchTargetOf(watching('ordered').state, CHAT) }).toEqual({
      idle: { shown: true, enabled: true },
      sheet: { shown: true, enabled: false },
      panel: { shown: true, enabled: true },
      ended: { shown: false, enabled: false },
    })
  })

  function chatScreen(statusA: TaskStatus, statusB: TaskStatus): Driver {
    const d = driver()
    d.send({ type: 'chats_known', chatIds: CHATS, activeChatId: CHAT })
    for (const id of ['s0', 's1']) d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask(statusA), step: null }, { chatId: CHAT_B, task: cachedTask(statusB), step: step(id, ['ok']) }] })
    return d
  }

  it('returnOf points the bar at a live task in another chat, with its newest step (CC-D7)', () => {
    expect(returnOf(chatScreen('ordered', 'running').state, CHAT)).toEqual({ chatId: CHAT_B, wait: { kind: 'agent' }, status: 'running', step: 'step s1', elsewhere: true })
  })

  it('returnOf prefers the chat of an open ask over the first live chat, and marks that an answer waits', () => {
    const d = chatScreen('running', 'needs_user')
    const before = returnOf(d.state, CHAT)
    d.send({ type: 'ask_opened', request: inChat(handoff(HANDOFF_SEEDS.address, 'toolu_b'), CHAT_B) })
    expect({ before, asking: returnOf(d.state, CHAT_B) }).toEqual({
      before: { chatId: CHAT, wait: { kind: 'agent' }, status: 'running', step: null, elsewhere: false },
      asking: { chatId: CHAT_B, wait: { kind: 'asking' }, status: 'needs_user', step: 'step s1', elsewhere: false },
    })
  })

  it('returnOf is null on the run route, after the end of every task, and while the dock shows, so the app never shows two page controls', () => {
    const routed = chatScreen('running', 'running')
    routed.send({ type: 'route_focused', chatId: CHAT })
    const held = chatScreen('running', 'ordered')
    held.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    held.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    held.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    const taken = { key: dockKeyOf(held.state), bar: returnOf(held.state, CHAT) }
    held.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })
    expect({ routed: returnOf(routed.state, CHAT), ended: returnOf(chatScreen('ordered', 'expired').state, CHAT), taken, resuming: { key: dockKeyOf(held.state), bar: returnOf(held.state, CHAT) } }).toEqual({
      routed: null,
      ended: null,
      taken: { key: `take_over:${CHAT}:${HANDOFF_KEY}`, bar: null },
      resuming: { key: `hidden:${CHAT}:${HANDOFF_KEY}`, bar: null },
    })
  })

  it('while a held ask resumes on the chat route, the dock shows that ask with End task on (N22-R35)', () => {
    const d = chatScreen('running', 'ordered')
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })
    const dock = dockOf(d.state)
    expect(dock.kind === 'dock' ? { presentation: dock.presentation, key: dock.key, banner: dock.banner?.kind === 'ask' ? { key: dock.banner.ask.key, handingBack: dock.banner.handingBack, enabled: dock.banner.enabled } : dock.banner } : dock).toEqual({
      presentation: 'hidden',
      key: `hidden:${CHAT}:${HANDOFF_KEY}`,
      banner: { key: HANDOFF_KEY, handingBack: true, enabled: ['cannot', 'end'] },
    })
  })

  test.prop([arbScript], params(300))('an open panel always has the current dock key, so a panel never opens again by itself after a take-over and a resume (CC-D4)', (commands) => {
    for (const { event, after } of traceOf(commands)) {
      const panel = after.dock.panel
      if (panel !== null) expect({ event: event.type, key: panel.key }).toEqual({ event: event.type, key: dockKeyOf(after) })
    }
  })

  test.prop([arbScript], params(300))('dock_toggled and dock_closed emit nothing, and watch_tapped only closes the panel, does nothing within 300 ms of a page tap that closed it, or acts as free_take_over', (commands) => {
    for (const { event, before, after, effects } of traceOf(commands)) {
      if (event.type === 'dock_toggled' || event.type === 'dock_closed') expect({ event: event.type, effects }).toEqual({ event: event.type, effects: [] })
      if (event.type !== 'watch_tapped') continue
      if (panelOpenOf(before)) expect({ effects, after }).toEqual({ effects: [], after: { ...before, dock: { ...before.dock, panel: null, closedAt: event.at } } })
      else if (inCloseWindow(before, event.at)) expect({ effects, same: after === before }).toEqual({ effects: [], same: true })
      else expect({ effects, after }).toEqual(((reduced) => ({ effects: reduced.effects, after: reduced.state }))(reduceAgentUi(before, { type: 'free_take_over', at: event.at })))
    }
  })

  const PAY_CHOICE: ReadonlySet<Choice> = new Set(['pay'])
  const HERE: CirclePlace = 'right:310:down:59:798'

  function settledView(dock: DockShown): DockView {
    const keys = dockKeysOf(dock, HERE)
    return dockViewOf(dock, { label: { key: keys.label, settleAt: null }, panel: { key: keys.panel, settleAt: null } }, HERE, AT + 10_000)
  }

  function openView(dock: DockShown): DockView {
    return settledView({ ...dock, panel: { openedAt: AT } })
  }

  function buttonsOf(dock: DockShown): readonly DockButton[] {
    const label = settledView({ ...dock, panel: null }).label?.button
    return [...(label === null || label === undefined ? [] : [label]), ...(openView(dock).panel?.buttons ?? [])]
  }

  test.prop([arbScript], params(300))('no dock button answers an asking ask or carries pay, so "I will pay" stays on the review card (CC-D5, N22-R25)', (commands) => {
    for (const { after } of traceOf(commands)) {
      const dock = dockOf(after)
      if (dock.kind !== 'dock') continue
      for (const button of buttonsOf(dock)) {
        if (button.action.kind !== 'choose') continue
        const { key, choice } = button.action
        expect({ pay: PAY_CHOICE.has(choice) || button.label === CHOICE_LABEL.pay, phase: after.asks.find((ask) => ask.key === key)?.phase }).toEqual({ pay: false, phase: expect.stringMatching(/^(taken_over|paying)$/) })
      }
    }
  })

  test.prop([arbScript], params(300))('every dock button that shows on acts, and every dock button that shows off does nothing (C6 for the dock)', (commands) => {
    for (const { after } of traceOf(commands)) {
      const dock = dockOf(after)
      if (dock.kind !== 'dock') continue
      for (const button of buttonsOf(dock)) {
        const action = uiActionOf(button.action)
        if (action === null) continue
        expect({ button: button.label, on: !button.disabled }).toEqual({ button: button.label, on: reduceAgentUi(after, { ...action, at: AT }).state !== after })
      }
    }
  }, 30_000)

  test.prop([arbScript], params(300))('the dock gets a scrim with the panel open in every presentation but Watch, so Watch never takes the back swipe (N22-R54, N7)', (commands) => {
    for (const { after } of traceOf(commands)) {
      const dock = dockOf(after)
      if (dock.kind !== 'dock') continue
      expect({ presentation: dock.presentation, scrim: openView(dock).scrim }).toEqual({ presentation: dock.presentation, scrim: dock.presentation !== 'watch' })
    }
  })
})

describe('PS: the page switch state (PS-D3 to PS-D12)', () => {
  const SWITCH_EVENTS: ReadonlySet<AgentUiEvent['type']> = new Set(['page_tucked', 'page_shown', 'ask_minimised', 'ask_restored'])
  const ROUTE_EFFECTS: ReadonlySet<AgentUiEffect['type']> = new Set(['open_run', 'back_to_chat'])
  const LOGIN_HOLD = `take_over:${CHAT}:${HANDOFF_KEY}`
  const LISTING_KEY = askKey(CHAT, 'toolu_listing')
  const SWITCH_STARTS: readonly AgentUiState[] = [
    initialState(true),
    seededStart(() => undefined),
    seededStart((d) => {
      d.send({ type: 'free_take_over' })
      d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    }),
    seededStart((d) => {
      d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login, 'toolu_a') })
      d.send({ type: 'choose', key: askKey(CHAT, 'toolu_a'), choice: 'take_over' })
      d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    }),
    seededStart((d) => {
      d.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain, 'toolu_a') })
      d.send({ type: 'choose', key: askKey(CHAT, 'toolu_a'), choice: 'pay' })
      d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    }),
  ]
  const arbSwitchStart = fc.constantFrom(...SWITCH_STARTS)

  function freeHold(): Driver {
    const d = watching()
    d.send({ type: 'free_take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    return d
  }

  function heldLogin(): Driver {
    const d = watching()
    d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'take_over' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    return d
  }

  function paying(): Driver {
    const d = watching()
    d.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    d.send({ type: 'choose', key: PAYMENT_KEY, choice: 'pay' })
    d.send({ type: 'mode_replied', seq: 1, reply: user(1) })
    return d
  }

  function tuckedInChat(d: Driver): Driver {
    d.send({ type: 'page_tucked' })
    d.send({ type: 'route_blurred', chatId: CHAT })
    return d
  }

  function sameAfter(d: Driver, event: UiAction | SystemEvent): { readonly same: boolean; readonly effects: readonly AgentUiEffect[] } {
    const before = d.state
    const effects = d.send(event)
    return { same: d.state === before, effects }
  }

  it('page_tucked in a free hold, a held login and paying tucks the hold key, closes the panel, keeps the native mode user and every ask, and on the run route sends only back_to_chat (PS-D3)', () => {
    const rows = (
      [
        ['free', freeHold()],
        ['login', heldLogin()],
        ['paying', paying()],
      ] as const
    ).map(([name, d]) => {
      d.send({ type: 'dock_toggled' })
      const key = dockKeyOf(d.state)
      const before = d.state
      const effects = d.send({ type: 'page_tucked' }, AT + 500)
      return {
        name,
        effects,
        tucked: key !== null && d.state.dock.tucked === key,
        panel: d.state.dock.panel,
        control: d.state.control === before.control && modeOf(d.state) === 'user',
        asks: d.state.asks === before.asks,
        modeCall: d.state.modeCall,
        presentation: presentationOf(d.state).kind,
        dock: dockOf(d.state).kind,
        modal: frameOf(presentationOf(d.state), SCREEN).full,
      }
    })
    expect(rows).toEqual(
      (['free', 'login', 'paying'] as const).map((name) => ({ name, effects: [{ type: 'back_to_chat' }], tucked: true, panel: null, control: true, asks: true, modeCall: null, presentation: 'hidden', dock: 'none', modal: false })),
    )
  })

  it('page_tucked on the chat route tucks the hold and sends no effect, because the chat already shows', () => {
    const d = heldLogin()
    d.send({ type: 'route_blurred', chatId: CHAT })
    const shownBefore = presentationOf(d.state).kind
    expect({ shownBefore, effects: d.send({ type: 'page_tucked' }), tucked: d.state.dock.tucked, presentation: presentationOf(d.state).kind }).toEqual({ shownBefore: 'take_over', effects: [], tucked: LOGIN_HOLD, presentation: 'hidden' })
  })

  it('page_tucked gives back the same state in Watch, on a hidden page and in a stopped hold whose task ended, so a tuck never hides a page that has no way back', () => {
    const stopped = freeHold()
    stopped.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('expired'), step: null }] })
    expect({ watch: sameAfter(watching(), { type: 'page_tucked' }), hidden: sameAfter(driver(), { type: 'page_tucked' }), stopped: sameAfter(stopped, { type: 'page_tucked' }), hold: holdOf(stopped.state)?.kind }).toEqual({
      watch: { same: true, effects: [] },
      hidden: { same: true, effects: [] },
      stopped: { same: true, effects: [] },
      hold: 'stopped',
    })
  })

  it('page_shown clears the tuck and opens the run route from the chat route, opens no second run route on the run route, and does nothing for a chat with no live task (PS-D5)', () => {
    const tucked = tuckedInChat(heldLogin())
    const shown = tucked.send({ type: 'page_shown', chatId: CHAT })
    const running = watching()
    running.send({ type: 'route_blurred', chatId: CHAT })
    const ended = watching('ordered')
    ended.send({ type: 'route_blurred', chatId: CHAT })
    expect({
      shown,
      after: { tucked: tucked.state.dock.tucked, presentation: presentationOf(tucked.state).kind },
      running: running.send({ type: 'page_shown', chatId: CHAT }),
      routed: sameAfter(watching(), { type: 'page_shown', chatId: CHAT }),
      ended: sameAfter(ended, { type: 'page_shown', chatId: CHAT }),
    }).toEqual({
      shown: [{ type: 'open_run', chatId: CHAT }],
      after: { tucked: null, presentation: 'take_over' },
      running: [{ type: 'open_run', chatId: CHAT }],
      routed: { same: true, effects: [] },
      ended: { same: true, effects: [] },
    })
  })

  it('a run route that comes into focus clears the tuck, and the run route that sent Back to chat keeps it until its blur', () => {
    const leaving = heldLogin()
    leaving.send({ type: 'page_tucked' })
    leaving.send({ type: 'route_focused', chatId: CHAT })
    const back = tuckedInChat(heldLogin())
    back.send({ type: 'route_focused', chatId: CHAT })
    expect({ leaving: leaving.state.dock.tucked, back: back.state.dock.tucked, presentation: presentationOf(back.state).kind }).toEqual({ leaving: LOGIN_HOLD, back: null, presentation: 'take_over' })
  })

  it('ask_minimised on the sheet in Watch hides the sheet, keeps the ask and answers nothing, and from the chat route also opens the run route of the ask chat (PS-D6)', () => {
    const watch = watching()
    watch.send({ type: 'ask_opened', request: listing(LISTING_SEEDS.unsure) })
    const asks = watch.state.asks
    const inWatch = watch.send({ type: 'ask_minimised', key: LISTING_KEY })
    const chat = watching()
    chat.send({ type: 'route_blurred', chatId: CHAT })
    chat.send({ type: 'ask_opened', request: listing(LISTING_SEEDS.unsure) })
    const inChat = chat.send({ type: 'ask_minimised', key: LISTING_KEY })
    expect({ inWatch, minimised: watch.state.dock.minimised, surface: surfaceOf(watch.state).kind, asks: watch.state.asks === asks, inChat, chatSurface: surfaceOf(chat.state).kind }).toEqual({
      inWatch: [],
      minimised: LISTING_KEY,
      surface: 'none',
      asks: true,
      inChat: [{ type: 'open_run', chatId: CHAT }],
      chatSurface: 'none',
    })
  })

  it('ask_minimised over a tucked hold shows the held page again with no navigation, because the page is the place of the ask', () => {
    const d = tuckedInChat(freeHold())
    d.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    const before = { presentation: presentationOf(d.state).kind, surface: surfaceOf(d.state).kind }
    const effects = d.send({ type: 'ask_minimised', key: PAYMENT_KEY })
    expect({ before, effects, tucked: d.state.dock.tucked, minimised: d.state.dock.minimised, presentation: presentationOf(d.state).kind, surface: surfaceOf(d.state).kind }).toEqual({
      before: { presentation: 'hidden', surface: 'ask' },
      effects: [],
      tucked: null,
      minimised: PAYMENT_KEY,
      presentation: 'take_over',
      surface: 'none',
    })
  })

  it('ask_minimised does nothing for an ask that waits behind the sheet, for an ask with no live task, and on a run route where the page does not show', () => {
    const behind = watching()
    behind.send({ type: 'ask_opened', request: listing(LISTING_SEEDS.unsure) })
    behind.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.address) })
    const ended = watching()
    ended.send({ type: 'route_blurred', chatId: CHAT })
    ended.send({ type: 'ask_opened', request: inChat(listing(LISTING_SEEDS.unsure, 'toolu_b'), CHAT_B) })
    const end = driver()
    end.send({ type: 'chats_known', chatIds: CHATS, activeChatId: CHAT })
    end.send({ type: 'route_focused', chatId: CHAT })
    end.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('ordered'), step: null }, { chatId: CHAT_B, task: cachedTask('running'), step: null }] })
    end.send({ type: 'ask_opened', request: inChat(listing(LISTING_SEEDS.unsure, 'toolu_b'), CHAT_B) })
    expect({
      behind: sameAfter(behind, { type: 'ask_minimised', key: HANDOFF_KEY }),
      ended: sameAfter(ended, { type: 'ask_minimised', key: askKey(CHAT_B, 'toolu_b') }),
      end: sameAfter(end, { type: 'ask_minimised', key: askKey(CHAT_B, 'toolu_b') }),
    }).toEqual({ behind: { same: true, effects: [] }, ended: { same: true, effects: [] }, end: { same: true, effects: [] } })
  })

  it('ask_restored clears the minimise of its own key only, and the sheet shows the ask again (PS-D7)', () => {
    const d = watching()
    d.send({ type: 'ask_opened', request: listing(LISTING_SEEDS.unsure) })
    d.send({ type: 'ask_minimised', key: LISTING_KEY })
    const other = sameAfter(d, { type: 'ask_restored', key: HANDOFF_KEY })
    const effects = d.send({ type: 'ask_restored', key: LISTING_KEY })
    const surface = surfaceOf(d.state)
    expect({ other, effects, minimised: d.state.dock.minimised, surface: surface.kind === 'ask' ? surface.ask.key : surface.kind }).toEqual({ other: { same: true, effects: [] }, effects: [], minimised: null, surface: LISTING_KEY })
  })

  it('a minimised ask turns off the free take-over and the Watch target, because an ask still waits (N22-D52)', () => {
    const d = watching()
    d.send({ type: 'ask_opened', request: listing(LISTING_SEEDS.unsure) })
    d.send({ type: 'ask_minimised', key: LISTING_KEY })
    expect({ target: watchTargetOf(d.state, CHAT), canTakeOver: runViewOf(d.state, CHAT).canTakeOver, tap: sameAfter(d, { type: 'watch_tapped' }), button: sameAfter(d, { type: 'free_take_over' }) }).toEqual({
      target: { shown: true, enabled: false },
      canTakeOver: false,
      tap: { same: true, effects: [] },
      button: { same: true, effects: [] },
    })
  })

  it('the tuck goes when the hold ends, when the hold passes to a new ask, when the held ask is aborted and when the task ends, so a stale tuck never hides the next hold (PS-D4, PS-D12)', () => {
    const resumed = tuckedInChat(freeHold())
    resumed.send({ type: 'free_resume' })
    const during = resumed.state.dock.tucked
    resumed.send({ type: 'mode_replied', seq: 2, reply: agent(2) })
    const passed = tuckedInChat(freeHold())
    passed.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
    const aborted = tuckedInChat(heldLogin())
    aborted.send({ type: 'ask_aborted', key: HANDOFF_KEY })
    const ended = tuckedInChat(freeHold())
    ended.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('expired'), step: null }] })
    const shownAs = (d: Driver) => ({ tucked: d.state.dock.tucked, presentation: presentationOf(d.state).kind })
    expect({ during, resumed: shownAs(resumed), passed: shownAs(passed), aborted: shownAs(aborted), ended: shownAs(ended) }).toEqual({
      during: `take_over:${CHAT}:free`,
      resumed: { tucked: null, presentation: 'hidden' },
      passed: { tucked: null, presentation: 'take_over' },
      aborted: { tucked: null, presentation: 'take_over' },
      ended: { tucked: null, presentation: 'take_over' },
    })
  })

  it('a tucked login stays tucked while its resume runs and after a refused resume, so a refusal never shows the page over the chat, and an agent reply ends the tuck with the answer (PS-D10)', () => {
    const d = tuckedInChat(heldLogin())
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })
    const running = { tucked: d.state.dock.tucked, presentation: presentationOf(d.state).kind, dock: dockOf(d.state).kind }
    d.send({ type: 'mode_replied', seq: 2, reply: user(1) })
    const refused = { tucked: d.state.dock.tucked, presentation: presentationOf(d.state).kind, phase: onlyAsk(d).phase }
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })
    const answer = d.send({ type: 'mode_replied', seq: 3, reply: agent(2) })
    expect({ running, refused, answer: answer.map((effect) => effect.type), tucked: d.state.dock.tucked }).toEqual({
      running: { tucked: LOGIN_HOLD, presentation: 'hidden', dock: 'none' },
      refused: { tucked: LOGIN_HOLD, presentation: 'hidden', phase: 'taken_over' },
      answer: ['answer'],
      tucked: null,
    })
  })

  it('the minimise goes when the ask is answered, aborted or taken over, and when its task ends, and then the sheet shows any ask that still waits (PS-D12)', () => {
    const minimised = (): Driver => {
      const d = watching()
      d.send({ type: 'ask_opened', request: handoff(HANDOFF_SEEDS.login) })
      d.send({ type: 'ask_minimised', key: HANDOFF_KEY })
      return d
    }
    const answered = minimised()
    answered.send({ type: 'choose', key: HANDOFF_KEY, choice: 'cannot' })
    const aborted = minimised()
    aborted.send({ type: 'ask_aborted', key: HANDOFF_KEY })
    const taken = minimised()
    taken.send({ type: 'mode_changed', mode: 'user', gen: 1 })
    const ended = minimised()
    ended.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('expired'), step: null }] })
    const before = minimised().state.dock.minimised
    expect({ before, answered: answered.state.dock.minimised, aborted: aborted.state.dock.minimised, taken: [taken.state.dock.minimised, onlyAsk(taken).phase], ended: [ended.state.dock.minimised, surfaceOf(ended.state).kind] }).toEqual({
      before: HANDOFF_KEY,
      answered: null,
      aborted: null,
      taken: [null, 'taken_over'],
      ended: [null, 'ask'],
    })
  })

  it('returnOf leads back to a tucked hold, a minimised ask over a tucked hold, and a minimised ask in another chat over a running task (PS-D5, PS-D8)', () => {
    const tucked = tuckedInChat(heldLogin())
    const held = returnOf(tucked.state, CHAT)
    const over = tuckedInChat(freeHold())
    over.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    over.send({ type: 'ask_minimised', key: PAYMENT_KEY })
    over.send({ type: 'page_tucked' })
    const other = driver()
    other.send({ type: 'chats_known', chatIds: CHATS, activeChatId: CHAT })
    other.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: cachedTask('running'), step: null }, { chatId: CHAT_B, task: cachedTask('needs_user'), step: null }] })
    other.send({ type: 'ask_opened', request: inChat(listing(LISTING_SEEDS.unsure, 'toolu_b'), CHAT_B) })
    other.send({ type: 'ask_minimised', key: askKey(CHAT_B, 'toolu_b') })
    other.send({ type: 'route_blurred', chatId: CHAT_B })
    expect({ held, over: returnOf(over.state, CHAT), other: returnOf(other.state, CHAT) }).toEqual({
      held: { chatId: CHAT, wait: { kind: 'held' }, status: 'running', step: null, elsewhere: false },
      over: { chatId: CHAT, wait: { kind: 'minimised', key: PAYMENT_KEY }, status: 'running', step: null, elsewhere: false },
      other: { chatId: CHAT_B, wait: { kind: 'minimised', key: askKey(CHAT_B, 'toolu_b') }, status: 'needs_user', step: null, elsewhere: true },
    })
  })

  test.prop([arbSwitchStart, arbScript], params(300))('every ask in front of the queue stays visible: as the sheet, as the dock on the page, or as the return bar in chat, also right after Back to chat while the run route still waits for its blur, and a tucked hold on the chat route always has the return bar (safety invariant 7, PS-D5)', (start, commands) => {
    for (const { event, after } of traceFrom(start, commands)) {
      const queued = (after.modeCall?.call !== 'resume' && after.asks.some((ask) => ask.phase !== 'asking')) || after.consent.openFor !== null
      const first = after.asks.find((ask) => ask.phase === 'asking')
      if (first !== undefined && !queued) {
        const surface = surfaceOf(after)
        const route = after.route
        const leaving = after.dock.tucked !== null && route !== null
        const bar = returnOf(leaving ? reduceAgentUi(after, { type: 'route_blurred', chatId: route, at: event.at }).state : after, CHAT)
        const dock = dockOf(after)
        const docked = dock.kind === 'dock' && dock.waiting?.ask.key === first.key
        const place = surface.kind === 'ask' && surface.ask.key === first.key ? 'sheet' : after.dock.minimised !== first.key ? 'lost' : docked ? 'dock' : bar?.wait.kind === 'minimised' && bar.wait.key === first.key ? 'bar' : 'lost'
        expect({ event: event.type, lost: place === 'lost' }).toEqual({ event: event.type, lost: false })
      }
      if (after.dock.tucked !== null && after.route === null) expect({ event: event.type, bar: returnOf(after, CHAT) !== null }).toEqual({ event: event.type, bar: true })
    }
  })

  it('a tucked held login and a tucked payment keep the ask queue: a new ask waits behind the hold and no sheet shows over the chat, and the bar says that you hold the page (review F1, N22-D34)', () => {
    const rows = (
      [
        ['login', heldLogin()],
        ['paying', paying()],
      ] as const
    ).map(([name, d]) => {
      tuckedInChat(d)
      d.send({ type: 'ask_opened', request: listing(LISTING_SEEDS.unsure) })
      return { name, surface: surfaceOf(d.state).kind, wait: returnOf(d.state, CHAT)?.wait, minimise: sameAfter(d, { type: 'ask_minimised', key: LISTING_KEY }).same }
    })
    expect(rows).toEqual([
      { name: 'login', surface: 'none', wait: { kind: 'held' }, minimise: true },
      { name: 'paying', surface: 'none', wait: { kind: 'held' }, minimise: true },
    ])
  })

  it('a refused resume of a held login drops the minimise of the ask that waited during the resume, so the login keeps its label and the ask waits in the queue (review F2, F3)', () => {
    const d = heldLogin()
    d.send({ type: 'choose', key: HANDOFF_KEY, choice: 'resume' })
    d.send({ type: 'ask_opened', request: listing(LISTING_SEEDS.unsure) })
    d.send({ type: 'ask_minimised', key: LISTING_KEY })
    const during = d.state.dock.minimised
    d.send({ type: 'mode_replied', seq: 2, reply: user(1) })
    const dock = dockOf(d.state)
    expect({ during, minimised: d.state.dock.minimised, surface: surfaceOf(d.state).kind, waiting: dock.kind === 'dock' ? dock.waiting : 'none', presentation: presentationOf(d.state).kind }).toEqual({
      during: LISTING_KEY,
      minimised: null,
      surface: 'none',
      waiting: null,
      presentation: 'take_over',
    })
  })

  it('a minimised ask over a free hold stays off the sheet between Back to chat and the blur of the run route, so the sheet does not flash over the closing run screen (review F4)', () => {
    const d = freeHold()
    d.send({ type: 'ask_opened', request: payment(PAYMENT_SEEDS.plain) })
    d.send({ type: 'ask_minimised', key: PAYMENT_KEY })
    d.send({ type: 'page_tucked' })
    const between = surfaceOf(d.state).kind
    d.send({ type: 'route_blurred', chatId: CHAT })
    expect({ between, after: surfaceOf(d.state).kind, wait: returnOf(d.state, CHAT)?.wait }).toEqual({ between: 'none', after: 'none', wait: { kind: 'minimised', key: PAYMENT_KEY } })
  })

  it('a second Show the page within 300 ms of one that opened the run route opens nothing, and a tap 300 ms later opens it again (review F5, PS-D11)', () => {
    const d = watching()
    d.send({ type: 'route_blurred', chatId: CHAT })
    const first = d.send({ type: 'page_shown', chatId: CHAT }, AT + 1_000)
    const second = d.send({ type: 'page_shown', chatId: CHAT }, AT + 1_299)
    const later = d.send({ type: 'page_shown', chatId: CHAT }, AT + 1_300)
    expect({ first, second, later }).toEqual({ first: [{ type: 'open_run', chatId: CHAT }], second: [], later: [{ type: 'open_run', chatId: CHAT }] })
  })

  test.prop([arbSwitchStart, arbScript], params(300))('while an ask is held or paying and no resume runs, no other ask is on the sheet, tucked or not (review F6, N22-D34)', (start, commands) => {
    for (const { event, after } of traceFrom(start, commands)) {
      const held = after.modeCall?.call !== 'resume' && after.asks.some((ask) => ask.phase !== 'asking')
      if (held) expect({ event: event.type, surface: surfaceOf(after).kind === 'ask' }).toEqual({ event: event.type, surface: false })
    }
  })

  it('the general script reaches each switch state, so the switch properties are not empty: a tuck of each hold kind, a minimise, a restore, a tuck that a hold change ends and a minimise that an answer ends', () => {
    const seen = new Set<string>()
    for (const [start, commands] of fc.sample(fc.tuple(arbSwitchStart, arbScript), { numRuns: 300, seed: 7 })) {
      for (const { event, before, after } of traceFrom(start, commands)) {
        const tucked = after.dock.tucked
        if (tucked !== null && before.dock.tucked === null) seen.add(`tuck:${tucked.slice(0, tucked.indexOf(':'))}:${tucked.endsWith(':free') ? 'free' : 'ask'}`)
        if (after.dock.minimised !== null && before.dock.minimised === null) seen.add('minimise')
        if (event.type === 'ask_restored' && before.dock.minimised !== null && after.dock.minimised === null) seen.add('restore')
        if (before.dock.tucked !== null && after.dock.tucked === null && event.type !== 'page_shown' && event.type !== 'route_focused' && event.type !== 'ask_minimised') seen.add('tuck_ended')
        if (before.dock.minimised !== null && after.dock.minimised === null && event.type !== 'ask_restored') seen.add('minimise_ended')
      }
    }
    expect([...seen].sort()).toEqual(['minimise', 'minimise_ended', 'restore', 'tuck:paying:ask', 'tuck:take_over:ask', 'tuck:take_over:free', 'tuck_ended'])
  })

  test.prop([arbSwitchStart, arbScript], params(300))('no switch event answers, removes or moves an ask, opens a mode call or changes the control, and its only effects are open_run and back_to_chat (safety invariant 7, invariant 18)', (start, commands) => {
    for (const { event, before, after, effects } of traceFrom(start, commands)) {
      if (!SWITCH_EVENTS.has(event.type)) continue
      const asks = (state: AgentUiState) => state.asks.map((ask) => [ask.key, ask.phase])
      expect({ event: event.type, effects: effects.filter((effect) => !ROUTE_EFFECTS.has(effect.type)), asks: asks(after), control: after.control, modeCall: after.modeCall }).toEqual({
        event: event.type,
        effects: [],
        asks: asks(before),
        control: before.control,
        modeCall: before.modeCall,
      })
    }
  })

  test.prop([arbSwitchStart, arbScript], params(300))('after every event a tuck names the current live hold and hides its frame and its dock, and a minimise names an asking ask of a live task (PS-D4)', (start, commands) => {
    for (const { event, after } of traceFrom(start, commands)) {
      const { tucked, minimised } = after.dock
      if (tucked !== null) {
        expect({ event: event.type, holds: tuckHolds(after, tucked), presentation: presentationOf(after).kind, dock: dockOf(after).kind, mode: modeOf(after) }).toEqual({ event: event.type, holds: true, presentation: 'hidden', dock: 'none', mode: 'user' })
      }
      if (minimised !== null) {
        const ask = after.asks.find((candidate) => candidate.key === minimised)
        const status = ask === undefined ? undefined : after.chats.get(ask.chatId)?.task?.status
        expect({ event: event.type, phase: ask?.phase, live: status !== undefined && STATUS_RULES[status].watch }).toEqual({ event: event.type, phase: 'asking', live: true })
      }
    }
  })
})
