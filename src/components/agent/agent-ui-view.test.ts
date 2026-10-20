import { describe, expect, it } from 'vitest'
import { parseContract, type StopAtPaymentInput, type TaskState } from '../../agent/agent-contracts'
import type { ControlRequest } from '../../agent/client'
import { rigSpec, rigTask, rigUuid } from '../../agent/client/testing/client-rig'
import { APPROVAL_SEEDS, HANDOFF_SEEDS, LISTING_SEEDS, PAYMENT_SEEDS, TALL_SEEDS } from '../../agent/client/testing/control-seeds'
import { UPI_FALLBACK } from './agent-ui-copy'
import { askKey, bannerOf, choicesOf, initialState, askOrAnswerOf, presentationOf, reduceAgentUi, startKey, startRequestOf, surfaceOf, type AgentUiState, type Banner, type OpenAsk, type UiAction, type SystemEvent } from './agent-ui-model'
import {
  CLOSED_SHEET,
  askCopyOf,
  bannerTextOf,
  busyLineOf,
  choiceButtonsOf,
  choiceTone,
  clockTime,
  closedLineOf,
  freeActionOf,
  inrDigits,
  listingRowsOf,
  reviewOf,
  rupees,
  NO_BANNER,
  SWAP_INERT_MS,
  agentUiCovers,
  askCardOf,
  bannerSwapOf,
  bannerViewOf,
  bannerWakeIn,
  sheetBoundsOf,
  sheetCardOf,
  sheetLive,
  sheetOf,
  sheetWakeIn,
  startCardFor,
  startDeadlineOf,
  startFactsOf,
  watchTapOf,
  type AskSurface,
  type BannerSwap,
  type CardBlock,
  type SheetState,
  type WatchTapBuilder,
} from './agent-ui-view'

const CHAT = 'chat-a'
const START = 'toolu_start'

function runningTask(): TaskState {
  return rigTask({ executorId: rigUuid(1), connectionId: rigUuid(2), status: 'running' })
}

interface StartTaskShape {
  readonly identity?: Partial<TaskState['spec']['identity']>
  readonly caps?: Partial<TaskState['spec']['caps']>
  readonly settings?: TaskState['settings']
  readonly grantTarget?: string
}

function seedStartTask(shape: StartTaskShape = {}): TaskState {
  const spec = rigSpec()
  const [target] = spec.targets
  if (target === undefined) throw new Error('the rig spec has no target')
  const second = { ...target, targetId: 't2', merchantName: 'Second store', expectedPriceInr: 600, priceSource: 'live' }
  const grant = shape.grantTarget === undefined ? {} : { start_grant: { request_id: rigUuid(7), target_id: shape.grantTarget, expires_at: 1 } }
  const parsed = parseContract('TaskState', {
    ...rigTask({ executorId: rigUuid(1), connectionId: rigUuid(2), status: 'created', settings: shape.settings ?? null, active_run_id: null }),
    pending: { tool_use_id: START, name: 'start_purchase_task', phase: 'start', expires_at: new Date(2026, 9, 16, 15, 5).getTime() },
    spec: {
      ...spec,
      identity: { ...spec.identity, ...shape.identity },
      targets: [{ ...target, expectedPriceInr: 500, priceSource: 'seed' }, second],
      caps: { ...spec.caps, quantity: 1, max_unit_price_inr: 650, max_total_inr: 1150, ...shape.caps },
    },
    ...grant,
  })
  if (!parsed.ok) throw new Error(`the seed task fails TaskState: ${JSON.stringify(parsed.errors)}`)
  return parsed.value
}

function productOf(brand: string, name: string): string | undefined {
  return listingRowsOf(LISTING_SEEDS.unsure, seedStartTask({ identity: { brand, name } })).chose[0]
}

type Seeded = DistributiveOmit<ControlRequest, 'chatId' | 'toolUseId' | 'recovered'>

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

function askOf(seeded: Seeded, recovered = false): OpenAsk {
  const ask = askOrAnswerOf({ ...seeded, chatId: CHAT, toolUseId: 'toolu_ask', recovered }, 0)
  if ('tool' in ask) throw new Error('the seed opened no ask')
  return ask
}

function heldAsk(ask: OpenAsk): OpenAsk {
  switch (ask.family) {
    case 'resolve':
    case 'commit':
      return { ...ask, phase: 'taken_over' }
    case 'payment':
      return { ...ask, phase: 'paying' }
    case 'listing':
    case 'approve':
      throw new Error(`the ${ask.family} family has no held phase`)
  }
}

function everyAsk(): readonly OpenAsk[] {
  return [
    ...Object.values(HANDOFF_SEEDS).map((input) => askOf({ tool: 'request_handoff', input })),
    ...Object.values(APPROVAL_SEEDS).map((input) => askOf({ tool: 'request_handoff', input })),
    ...Object.values(LISTING_SEEDS)
      .filter((input) => input.verdict !== 'exact')
      .map((input) => askOf({ tool: 'confirm_listing', input })),
    askOf({ tool: 'stop_at_payment', input: PAYMENT_SEEDS.plain }),
    askOf({ tool: 'stop_at_payment', input: PAYMENT_SEEDS.flagged }, true),
  ]
}

describe('money and time', () => {
  it('inrDigits groups digits the Indian way, so a lakh does not read as a hundred thousand', () => {
    expect([0, 999, 1150, 123456, 10000000].map(inrDigits)).toEqual(['0', '999', '1,150', '1,23,456', '1,00,00,000'])
  })

  it('inrDigits shows paise only when they are not zero, with no float noise', () => {
    expect([2873.85, 0.1 + 0.2, 1700.5, 3000.0].map(inrDigits)).toEqual(['2,873.85', '0.30', '1,700.50', '3,000'])
  })

  it('rupees puts the rupee sign before the grouped digits', () => {
    expect(rupees(123456.5)).toBe('₹1,23,456.50')
  })

  it('clockTime gives a 12 hour local time with am or pm', () => {
    const at = (hour: number, minute: number) => new Date(2026, 9, 16, hour, minute).getTime()
    expect([at(15, 5), at(0, 0), at(12, 30), at(9, 45)].map(clockTime)).toEqual(['3:05 pm', '12:00 am', '12:30 pm', '9:45 am'])
  })
})

describe('the product line', () => {
  it('does not repeat the brand when the name starts with it, in any case', () => {
    expect([productOf('Lab', 'Lab item'), productOf('lab', 'LAB item'), productOf('Lab', 'Lab')]).toEqual(['Lab item', 'LAB item', 'Lab'])
  })

  it('keeps the brand when the name only starts with the same letters, or does not start with the brand', () => {
    expect([productOf('Lab', 'Laboratory item'), productOf('MuscleBlaze', 'Biozyme Whey')]).toEqual(['Lab Laboratory item', 'MuscleBlaze Biozyme Whey'])
  })
})

describe('the Start card facts', () => {
  it('show the clamped total limit, the store host and an estimate label on a seed price', () => {
    expect(startFactsOf(seedStartTask())).toEqual([
      { label: 'Product', value: 'Lab item', strong: false },
      { label: 'Pack', value: '907 g · 24 g powder', strong: false },
      { label: 'Store', value: 'blinkit.com', strong: false },
      { label: 'Price', value: '₹500 (estimate)', strong: false },
      { label: 'Quantity', value: '1', strong: false },
      { label: 'Unit price limit', value: '₹650', strong: false },
      { label: 'Total limit', value: '₹1,150', strong: true },
    ])
  })

  it('with no settings, the total limit is the default limit clamped to the cap, the same limit that the Start request sends', () => {
    const task = seedStartTask({ caps: { max_total_inr: 20000 } })
    const total = startFactsOf(task).find((fact) => fact.label === 'Total limit')
    expect({ shown: total?.value, sent: startRequestOf(CHAT, task)?.settings.max_total_inr }).toEqual({ shown: '₹5,000', sent: 5000 })
  })

  it('after the grant, the store, the price and the total limit come from the granted target and the stored settings', () => {
    const facts = startFactsOf(seedStartTask({ grantTarget: 't2', settings: { max_total_inr: 900, auto_pick_address: false, auto_apply_coupon: false } }))
    expect(facts.filter((fact) => ['Store', 'Price', 'Total limit'].includes(fact.label)).map((fact) => fact.value)).toEqual(['Second store', '₹600', '₹900'])
  })

  it('the deadline names the local close time of the open Start', () => {
    expect(startDeadlineOf(seedStartTask())).toBe('This request closes at 3:05 pm.')
  })
})

describe('the Start card state and lines', () => {
  const halted: AgentUiState = { ...initialState(true), agent: 'halted' }

  it('a card in history shows the decoded result when no agent store exists or the agent halted', () => {
    const cards = [startCardFor(null, CHAT, START, 'started'), startCardFor(halted, CHAT, START, 'cancelled'), startCardFor(null, CHAT, START, 'contract_mismatch')]
    expect(cards.map((card) => (card.kind === 'open' ? null : closedLineOf(card)))).toEqual([
      'The agent works in the store.',
      'You cancelled this order.',
      'This order request is closed.',
    ])
  })

  it('with no decoded result, a card says that the agent is not available or stopped', () => {
    const cards = [startCardFor(null, CHAT, START, null), startCardFor(halted, CHAT, START, null)]
    expect(cards.map((card) => (card.kind === 'open' ? null : closedLineOf(card)))).toEqual([
      'The buying agent is not available on this connection.',
      'The agent stopped. Restart the app to continue.',
    ])
  })

  it('a Start that the cancel did not stop says that the cancel came too late', () => {
    expect(closedLineOf({ kind: 'closed', outcome: 'started', canWatch: true, cancelLate: true })).toBe('The cancel came too late. The agent works in the store.')
  })

  it('each busy phase has its own line', () => {
    expect([busyLineOf('starting'), busyLineOf('cancelling'), busyLineOf('consent')]).toEqual(['Starting', 'Cancelling', 'Read the notice to continue.'])
  })
})

describe('the ask card copy', () => {
  it('no title, body, fact or note of any seed holds a raw template field', () => {
    const task = runningTask()
    const texts = everyAsk().flatMap((ask) => {
      const copy = askCopyOf(ask, task)
      return [copy.title, copy.body ?? '', ...copy.facts, ...copy.notes]
    })
    expect(texts.filter((text) => /[{}]/.test(text))).toEqual([])
  })

  it('a price approval fills the unit cap and shows both verified limits, with the reason as secondary text', () => {
    const copy = askCopyOf(askOf({ tool: 'request_handoff', input: APPROVAL_SEEDS.unit_price_over_cap }), runningTask())
    expect(copy).toEqual({
      title: 'The price is above your limit',
      body: 'The unit price is above ₹2,873.85.',
      facts: ['Unit price limit: ₹2,873.85', 'Total limit: ₹3,000'],
      agentSays: 'The unit price is above your cap.',
      notes: [],
    })
  })

  it('commit_method_selected shows its own copy, not the generic approval copy', () => {
    const copy = askCopyOf(askOf({ tool: 'request_handoff', input: APPROVAL_SEEDS.commit_method_selected }), runningTask())
    expect(copy.title).toBe('A payment method is already selected')
  })

  it('outside_host fills the host into the body and the website fact', () => {
    const copy = askCopyOf(askOf({ tool: 'request_handoff', input: HANDOFF_SEEDS.outside_host }), runningTask())
    expect({ body: copy.body, facts: copy.facts }).toEqual({
      body: 'The page leads to secure.payu.in. Allow the agent to work on secure.payu.in for this task?',
      facts: ['Website: secure.payu.in'],
    })
  })

  it('with no task, a template that needs a limit shows no body and no limit fact', () => {
    const copy = askCopyOf(askOf({ tool: 'request_handoff', input: APPROVAL_SEEDS.total_over_cap }), null)
    expect({ title: copy.title, body: copy.body, facts: copy.facts }).toEqual({ title: 'The total is above your limit', body: null, facts: [] })
  })

  it('a resolve card and a commit card show no limit facts, also for a commit approval', () => {
    const facts = [HANDOFF_SEEDS.login, APPROVAL_SEEDS.commit_method_selected].map((input) => askCopyOf(askOf({ tool: 'request_handoff', input }), runningTask()).facts)
    expect(facts).toEqual([[], []])
  })

  it('a recovered ask and a browser notice add their fixed lines', () => {
    const ask = askOf({ tool: 'stop_at_payment', input: PAYMENT_SEEDS.plain }, true)
    const copy = askCopyOf({ ...ask, notice: 'browser_not_ready' }, runningTask())
    expect(copy.notes).toEqual(['The app restarted during payment. Did you pay?', 'The browser is not ready. Try again.'])
  })

  it('a listing card shows the chosen product from the task and the page facts from the agent', () => {
    expect(listingRowsOf(LISTING_SEEDS.different_pack, runningTask())).toEqual({ chose: ['Lab item', '907 g · 24 g powder'], onPage: ['Whey Protein 2 kg', '2 kg'] })
  })
})

describe('the review card', () => {
  it('shows each line, the bold total, and every phone flag as fixed copy with rupee values', () => {
    expect(reviewOf(PAYMENT_SEEDS.flagged, runningTask())).toEqual({
      lines: [{ title: 'Whey Protein 1 kg', detail: '1 kg · 2 × ₹1,700', amount: '₹3,400' }],
      before: [{ label: 'Fees', value: '₹40', strong: false }],
      total: { label: 'Total', value: '₹3,500', strong: true },
      after: [
        { label: 'Address', value: 'Home', strong: false },
        { label: 'Delivery slot', value: 'Today, 10 minutes', strong: false },
      ],
      flags: ['The total is above your limit of ₹3,000.', 'The quantity is not 1.', 'The total does not match the lines, fees and discount. Check the total on the page.'],
    })
  })

  it('with no settings, the total flag fills the default limit clamped to the cap', () => {
    const view = reviewOf({ ...PAYMENT_SEEDS.plain, lines: [{ title: 'Whey Protein 1 kg', quantity: 1, unit_price_inr: 2499, line_total_inr: 6000 }], total_inr: 6000 }, seedStartTask({ caps: { max_total_inr: 20000 } }))
    expect(view.flags).toContain('The total is above your limit of ₹5,000.')
  })

  it('shows a discount as a minus amount and a coupon by its code', () => {
    const view = reviewOf({ ...PAYMENT_SEEDS.plain, discount_inr: 100, coupon: 'SAVE100', total_inr: 2399 }, runningTask())
    expect(view.before).toEqual([
      { label: 'Discount', value: '−₹100', strong: false },
      { label: 'Coupon', value: 'SAVE100', strong: false },
    ])
  })
})

describe('the take-over banner', () => {
  it('a paying banner shows Tap Pay and the UPI fallback text on every payment take-over', () => {
    const ask = heldAsk(askOf({ tool: 'stop_at_payment', input: PAYMENT_SEEDS.plain }))
    const text = bannerTextOf({ kind: 'ask', ask, choices: ['paid', 'not_paid', 'give_back'], pending: false, enabled: ['paid', 'not_paid', 'give_back'], handingBack: false }, runningTask())
    expect(text.lines).toEqual(['You are in control. Pay on the page.', 'Tap Pay on the page. Kyaloon never pays for you.', UPI_FALLBACK])
  })

  it('a login banner names the card and tells the user to tap Resume', () => {
    const ask = heldAsk(askOf({ tool: 'request_handoff', input: HANDOFF_SEEDS.login }))
    expect(bannerTextOf({ kind: 'ask', ask, choices: ['resume', 'cannot', 'end'], pending: false, enabled: ['resume', 'cannot', 'end'], handingBack: false }, runningTask())).toEqual({
      title: 'Log in to the store',
      lines: ['You are in control. The agent cannot see the page. Tap Resume when you finish.'],
      notice: null,
    })
  })

  it('while the page goes back to the agent, the ask banner shows one fixed line with the exits on, not the take-over lines (B2-2)', () => {
    const login = askKey(CHAT, 'toolu_login')
    const pay = askKey(CHAT, 'toolu_pay')
    const user = { kind: 'mode', mode: 'user', gen: 1 } as const
    const resuming = stateAfter([
      { type: 'ask_opened', request: { tool: 'request_handoff', chatId: CHAT, toolUseId: 'toolu_login', recovered: false, input: HANDOFF_SEEDS.login } },
      { type: 'choose', key: login, choice: 'take_over' },
      { type: 'mode_replied', seq: 1, reply: user },
      { type: 'choose', key: login, choice: 'resume' },
    ])
    const givingBack = stateAfter([
      { type: 'ask_opened', request: { tool: 'stop_at_payment', chatId: CHAT, toolUseId: 'toolu_pay', recovered: false, input: PAYMENT_SEEDS.plain } },
      { type: 'choose', key: pay, choice: 'pay' },
      { type: 'mode_replied', seq: 1, reply: user },
      { type: 'choose', key: pay, choice: 'give_back' },
    ])
    const shown = (state: AgentUiState) => {
      const banner = bannerOf(state)
      return banner?.kind === 'ask' ? { text: bannerTextOf(banner, runningTask()), enabled: banner.enabled } : banner
    }
    expect({ login: shown(resuming), pay: shown(givingBack) }).toEqual({
      login: { text: { title: 'Log in to the store', lines: ['The page goes back to the agent.'], notice: null }, enabled: ['cannot', 'end'] },
      pay: { text: { title: null, lines: ['The page goes back to the agent.'], notice: null }, enabled: ['paid', 'not_paid'] },
    })
  })

  it('a free take-over banner shows the free line and the browser notice', () => {
    expect(bannerTextOf({ kind: 'free', canResume: true, notice: 'browser_not_ready', stopped: false }, null)).toEqual({
      title: null,
      lines: ['You are in control. The agent waits.'],
      notice: 'The browser is not ready. Try again.',
    })
  })
})

describe('the free banner', () => {
  it('a free take-over waits for the user and offers Resume agent', () => {
    const banner: Extract<Banner, { readonly kind: 'free' }> = { kind: 'free', canResume: true, notice: null, stopped: false }
    expect({ lines: bannerTextOf(banner, null).lines, action: freeActionOf(banner) }).toEqual({ lines: ['You are in control. The agent waits.'], action: 'Resume agent' })
  })

  it('a stopped hold says that the agent stopped and offers Close, not Resume agent', () => {
    const banner: Extract<Banner, { readonly kind: 'free' }> = { kind: 'free', canResume: true, notice: null, stopped: true }
    expect({ lines: bannerTextOf(banner, null).lines, action: freeActionOf(banner) }).toEqual({
      lines: ['The agent stopped. The page stays open. Tap Close when you finish.'],
      action: 'Close',
    })
  })
})

function stateAfter(events: readonly (UiAction | SystemEvent)[]): AgentUiState {
  return events.reduce((state, event) => reduceAgentUi(state, { ...event, at: 0 }).state, initialState(true))
}

describe('the choice button rows', () => {
  const opened: SystemEvent = { type: 'ask_opened', request: { tool: 'stop_at_payment', chatId: CHAT, toolUseId: 'toolu_pay', recovered: false, input: PAYMENT_SEEDS.plain } }
  const tapPay: UiAction = { type: 'choose', key: askKey(CHAT, 'toolu_pay'), choice: 'pay' }

  function rowOf(state: AgentUiState, live: boolean) {
    const surface = surfaceOf(state)
    if (surface.kind !== 'ask') throw new Error(`expected an ask surface, got ${surface.kind}`)
    return choiceButtonsOf(surface.choices, surface.enabled, live).map((button) => [button.label, button.disabled])
  }

  it('during the I will pay call, every button keeps its slot and only I will pay is off, so Do not buy never moves under the finger', () => {
    expect({ before: rowOf(stateAfter([opened]), true), during: rowOf(stateAfter([opened, tapPay]), true) }).toEqual({
      before: [
        ['I will pay', false],
        ['Do not buy', false],
      ],
      during: [
        ['I will pay', true],
        ['Do not buy', false],
      ],
    })
  })

  it('during the I will pay call, the card footer keeps every choice with its disabled flag, so no button vanishes and the footer keeps its height (N7)', () => {
    const surface = surfaceOf(stateAfter([opened, tapPay]))
    if (surface.kind !== 'ask') throw new Error(`expected an ask surface, got ${surface.kind}`)
    expect({ pending: surface.pending, footer: askCardOf(surface, true).footer.map((button) => [button.label, button.disabled]) }).toEqual({
      pending: true,
      footer: [
        ['I will pay', true],
        ['Do not buy', false],
      ],
    })
  })

  it('a closing card turns every button off, so a late tap answers nothing', () => {
    expect(rowOf(stateAfter([opened]), false)).toEqual([
      ['I will pay', true],
      ['Do not buy', true],
    ])
  })

  it('each button keeps the tone of its choice in the full list', () => {
    expect(choiceButtonsOf(['pay', 'do_not_buy'], ['do_not_buy'], true).map((button) => button.tone)).toEqual(['primary', 'danger-soft'])
  })
})

describe('the choice buttons', () => {
  it('End task and Do not buy are never primary, and no choice list has two primary buttons', () => {
    const phased = everyAsk().flatMap((ask) => (ask.family === 'listing' || ask.family === 'approve' ? [ask] : [ask, heldAsk(ask)]))
    const lists = phased.map((ask) => choicesOf(ask))
    const tones = lists.map((choices) => choices.map((choice) => [choice, choiceTone(choices, choice)] as const))
    expect(tones.flat().filter(([choice, tone]) => (choice === 'end' || choice === 'do_not_buy') && tone === 'primary')).toEqual([])
    expect(tones.filter((list) => list.filter(([, tone]) => tone === 'primary').length > 1)).toEqual([])
  })

  it('the forward choice leads each card: Take over, Use this listing, Approve, I will pay, and I paid after a restart', () => {
    const leads = [
      askOf({ tool: 'request_handoff', input: HANDOFF_SEEDS.login }),
      askOf({ tool: 'confirm_listing', input: LISTING_SEEDS.unsure }),
      askOf({ tool: 'request_handoff', input: HANDOFF_SEEDS.address }),
      askOf({ tool: 'stop_at_payment', input: PAYMENT_SEEDS.plain }),
      askOf({ tool: 'stop_at_payment', input: PAYMENT_SEEDS.plain }, true),
    ].map((ask) => {
      const choices = choicesOf(ask)
      return choices.find((choice) => choiceTone(choices, choice) === 'primary') ?? null
    })
    expect(leads).toEqual(['take_over', 'accept', 'approve', 'pay', 'paid'])
  })
})

describe('the ask sheet between two asks (B2-5, C3-4)', () => {
  const B = 'chat-b'
  const T = 1_760_000_000_000
  const known: SystemEvent = { type: 'chats_known', chatIds: [CHAT, B], activeChatId: CHAT }
  const address: SystemEvent = { type: 'ask_opened', request: { tool: 'request_handoff', chatId: CHAT, toolUseId: 'toolu_address', recovered: false, input: HANDOFF_SEEDS.address } }
  const host: SystemEvent = { type: 'ask_opened', request: { tool: 'request_handoff', chatId: B, toolUseId: 'toolu_host', recovered: false, input: HANDOFF_SEEDS.outside_host } }
  const location: SystemEvent = { type: 'ask_opened', request: { tool: 'request_handoff', chatId: CHAT, toolUseId: 'toolu_location', recovered: false, input: HANDOFF_SEEDS.location } }
  const approveAddress: UiAction = { type: 'choose', key: askKey(CHAT, 'toolu_address'), choice: 'approve' }
  const approveHost: UiAction = { type: 'choose', key: askKey(B, 'toolu_host'), choice: 'approve' }

  function after(state: AgentUiState, action: UiAction): AgentUiState {
    return reduceAgentUi(state, { ...action, at: 0 }).state
  }

  function buttonsAt(sheet: SheetState, now: number): readonly { readonly choice: string; readonly disabled: boolean }[] {
    const card = sheet.card
    if (card === null) return []
    return choiceButtonsOf(card.choices, card.enabled, sheetLive(sheet, now)).map(({ choice, disabled }) => ({ choice, disabled }))
  }

  it('a card that replaces another card in the open sheet takes no tap until it settles, so a second tap on the same slot never answers the next ask', () => {
    const both = stateAfter([known, address, host])
    const first = sheetOf(CLOSED_SHEET, surfaceOf(both), T)
    const swapped = sheetOf(first, surfaceOf(after(both, approveAddress)), T + 40)
    expect({ first: buttonsAt(first, T), swapped: { key: swapped.card?.ask.key, buttons: buttonsAt(swapped, T + 40) }, settled: buttonsAt(swapped, T + 40 + SWAP_INERT_MS) }).toEqual({
      first: [
        { choice: 'approve', disabled: false },
        { choice: 'decline', disabled: false },
        { choice: 'end', disabled: false },
      ],
      swapped: {
        key: askKey(B, 'toolu_host'),
        buttons: [
          { choice: 'approve', disabled: true },
          { choice: 'decline', disabled: true },
          { choice: 'end', disabled: true },
        ],
      },
      settled: [
        { choice: 'approve', disabled: false },
        { choice: 'decline', disabled: false },
        { choice: 'end', disabled: false },
      ],
    })
  })

  it('a swapped card is not live 299 ms after the swap and is live 300 ms after it, with a wake time that ends at the settle time', () => {
    const both = stateAfter([known, address, host])
    const swapped = sheetOf(sheetOf(CLOSED_SHEET, surfaceOf(both), T), surfaceOf(after(both, approveAddress)), T + 40)
    expect({
      settleAt: swapped.settleAt,
      live: [sheetLive(swapped, T + 40), sheetLive(swapped, T + 339), sheetLive(swapped, T + 340), sheetLive(swapped, T + 5000)],
      wake: [sheetWakeIn(swapped, T + 40), sheetWakeIn(swapped, T + 339), sheetWakeIn(swapped, T + 340)],
    }).toEqual({ settleAt: T + 340, live: [false, false, true, true], wake: [300, 1, null] })
  })

  it('a second swap inside the window moves the settle time to 300 ms after the second swap', () => {
    const three = stateAfter([known, address, host, location])
    const answered = after(three, approveAddress)
    const first = sheetOf(sheetOf(CLOSED_SHEET, surfaceOf(three), T), surfaceOf(answered), T + 100)
    const second = sheetOf(first, surfaceOf(after(answered, approveHost)), T + 200)
    expect({ key: second.card?.ask.key, settleAt: second.settleAt, live: [sheetLive(second, T + 400), sheetLive(second, T + 499), sheetLive(second, T + 500)] }).toEqual({
      key: askKey(CHAT, 'toolu_location'),
      settleAt: T + 500,
      live: [false, false, true],
    })
  })

  it('a sheet that opens from closed takes a tap at once, a new surface of the same ask keeps its settle time, and a close clears it', () => {
    const one = stateAfter([known, address])
    const opened = sheetOf(sheetOf(CLOSED_SHEET, { kind: 'none' }, T), surfaceOf(one), T)
    const both = stateAfter([known, address, host])
    const swapped = sheetOf(sheetOf(CLOSED_SHEET, surfaceOf(both), T), surfaceOf(after(both, approveAddress)), T + 10)
    const surface = surfaceOf(stateAfter([known, host]))
    const refreshed = surface.kind === 'ask' ? sheetOf(swapped, { ...surface, pending: true }, T + 20) : swapped
    const closed = sheetOf(swapped, { kind: 'none' }, T + 30)
    expect({
      opened: [opened.settleAt, sheetLive(opened, T), sheetWakeIn(opened, T)],
      refreshed: [refreshed.card?.pending, refreshed.settleAt],
      closed: { sheet: closed, live: sheetLive(closed, T + 5000), wake: sheetWakeIn(closed, T + 30) },
    }).toEqual({
      opened: [null, true, null],
      refreshed: [true, T + 310],
      closed: { sheet: { card: swapped.card, open: false, settleAt: null, closedAt: T + 30 }, live: false, wake: null },
    })
  })

  it('a card that opens 60 ms after the sheet closes is not live at 60 ms and is live at 360 ms, so a second tap during the close animation cannot answer it (N4)', () => {
    const open = sheetOf(CLOSED_SHEET, surfaceOf(stateAfter([known, address])), T)
    const closed = sheetOf(open, { kind: 'none' }, T + 10)
    const reopened = sheetOf(closed, surfaceOf(stateAfter([known, host])), T + 70)
    expect({
      closedAt: closed.closedAt,
      settleAt: reopened.settleAt,
      live: [sheetLive(reopened, T + 70), sheetLive(reopened, T + 369), sheetLive(reopened, T + 370)],
      wake: sheetWakeIn(reopened, T + 70),
      buttons: buttonsAt(reopened, T + 70).map(({ disabled }) => disabled),
    }).toEqual({ closedAt: T + 10, settleAt: T + 370, live: [false, false, true], wake: 300, buttons: [true, true, true] })
  })

  it('a card that opens 1500 ms after the close is live at once, and the reopen window ends 1000 ms after the close (N4)', () => {
    const closed = sheetOf(sheetOf(CLOSED_SHEET, surfaceOf(stateAfter([known, address])), T), { kind: 'none' }, T + 10)
    const reopenAt = (now: number) => {
      const reopened = sheetOf(closed, surfaceOf(stateAfter([known, host])), now)
      return { settleAt: reopened.settleAt, live: sheetLive(reopened, now) }
    }
    expect({ late: reopenAt(T + 1510), edge: [reopenAt(T + 1009), reopenAt(T + 1010)] }).toEqual({
      late: { settleAt: null, live: true },
      edge: [
        { settleAt: T + 1309, live: false },
        { settleAt: null, live: true },
      ],
    })
  })

  it('the same surface at a later time returns the same sheet object, so the render-phase update cannot loop', () => {
    const both = stateAfter([known, address, host])
    const swapped = sheetOf(sheetOf(CLOSED_SHEET, surfaceOf(both), T), surfaceOf(after(both, approveAddress)), T + 10)
    const card = swapped.card
    expect(card === null ? null : sheetOf(swapped, card, T + 900)).toBe(swapped)
  })
})

describe('the take-over banner between a free hold and an ask (B3-2)', () => {
  const T = 1_760_000_000_000
  const user = { kind: 'mode', mode: 'user', gen: 1 } as const
  const holding: readonly (UiAction | SystemEvent)[] = [
    { type: 'chats_known', chatIds: [CHAT], activeChatId: CHAT },
    { type: 'route_focused', chatId: CHAT },
    { type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: runningTask(), step: null }] },
    { type: 'free_take_over' },
    { type: 'mode_replied', seq: 1, reply: user },
  ]
  const login: SystemEvent = { type: 'ask_opened', request: { tool: 'request_handoff', chatId: CHAT, toolUseId: 'toolu_login', recovered: false, input: HANDOFF_SEEDS.login } }
  const otp: SystemEvent = { type: 'ask_opened', request: { tool: 'request_handoff', chatId: CHAT, toolUseId: 'toolu_otp', recovered: false, input: HANDOFF_SEEDS.otp } }

  function slotZero(banner: Banner | null, swap: BannerSwap, now: number) {
    if (banner === null) return null
    const view = bannerViewOf(banner, null, swap, now)
    if (view.kind === 'free') return { label: view.label, disabled: view.disabled }
    const [first] = view.buttons
    return { label: first?.label, disabled: first?.disabled }
  }

  it('the swap from Resume agent to the Resume of a login ask keeps the ask buttons off for 300 ms, so one tap cannot answer an ask that the user did not read', () => {
    const free = bannerOf(stateAfter(holding))
    const shown = bannerSwapOf(NO_BANNER, free, T)
    const ask = bannerOf(stateAfter([...holding, login]))
    const swapped = bannerSwapOf(shown, ask, T + 40)
    expect({
      free: slotZero(free, shown, T),
      swapped: [slotZero(ask, swapped, T + 40), slotZero(ask, swapped, T + 339), slotZero(ask, swapped, T + 340)],
      wake: [bannerWakeIn(swapped, T + 40), bannerWakeIn(swapped, T + 340)],
    }).toEqual({
      free: { label: 'Resume agent', disabled: false },
      swapped: [
        { label: 'Resume', disabled: true },
        { label: 'Resume', disabled: true },
        { label: 'Resume', disabled: false },
      ],
      wake: [300, null],
    })
  })

  it('a swap from one ask to another ask restarts the window, and a banner that comes back after none is live at once', () => {
    const first = bannerOf(stateAfter([...holding, login, otp]))
    const shown = bannerSwapOf(NO_BANNER, first, T)
    const second: Banner | null = first?.kind === 'ask' ? { ...first, ask: { ...first.ask, key: askKey(CHAT, 'toolu_otp') } } : null
    const swapped = bannerSwapOf(shown, second, T + 100)
    const gone = bannerSwapOf(swapped, null, T + 150)
    expect({
      shown: [shown.key, shown.settleAt],
      swapped: [swapped.key, swapped.settleAt],
      gone,
      back: bannerSwapOf(gone, first, T + 160).settleAt,
    }).toEqual({
      shown: [askKey(CHAT, 'toolu_login'), null],
      swapped: [askKey(CHAT, 'toolu_otp'), T + 400],
      gone: NO_BANNER,
      back: null,
    })
  })

  it('a swap from an ask banner to the free banner keeps Close off for 300 ms too, so a second tap on an ask button cannot close the page', () => {
    const ask = bannerOf(stateAfter([...holding, login]))
    const shown = bannerSwapOf(NO_BANNER, ask, T)
    const stopped: Banner = { kind: 'free', canResume: true, notice: null, stopped: true }
    const swapped = bannerSwapOf(shown, stopped, T + 40)
    expect([slotZero(stopped, swapped, T + 40), slotZero(stopped, swapped, T + 339), slotZero(stopped, swapped, T + 340)]).toEqual([
      { label: 'Close', disabled: true },
      { label: 'Close', disabled: true },
      { label: 'Close', disabled: false },
    ])
  })

  it('a banner view gives the trace its key and its live flag: free for the free banner, the ask key for an ask banner, and not live inside the window (N3)', () => {
    const free = bannerOf(stateAfter(holding))
    const shown = bannerSwapOf(NO_BANNER, free, T)
    const ask = bannerOf(stateAfter([...holding, login]))
    const swapped = bannerSwapOf(shown, ask, T + 40)
    const traced = (banner: Banner | null, swap: BannerSwap, now: number) => {
      if (banner === null) return null
      const view = bannerViewOf(banner, null, swap, now)
      return { key: view.key, live: view.live }
    }
    expect([traced(free, shown, T), traced(ask, swapped, T + 339), traced(ask, swapped, T + 340)]).toEqual([
      { key: 'free', live: true },
      { key: askKey(CHAT, 'toolu_login'), live: false },
      { key: askKey(CHAT, 'toolu_login'), live: true },
    ])
  })

  it('a new banner object for the same key keeps the same swap state, so the render-phase update cannot loop', () => {
    const ask = bannerOf(stateAfter([...holding, login]))
    const shown = bannerSwapOf(bannerSwapOf(NO_BANNER, bannerOf(stateAfter(holding)), T), ask, T + 10)
    const again = ask?.kind === 'ask' ? bannerSwapOf(shown, { ...ask, pending: true }, T + 900) : null
    expect(again).toBe(shown)
  })
})

describe('a tall ask card scrolls its body and keeps its buttons in a fixed footer (B3-1)', () => {
  const B = 'chat-b'
  const known: SystemEvent = { type: 'chats_known', chatIds: [CHAT, B], activeChatId: CHAT }
  const running: SystemEvent = {
    type: 'snapshot',
    agent: 'running',
    chats: [
      { chatId: CHAT, task: runningTask(), step: null },
      { chatId: B, task: runningTask(), step: null },
    ],
  }

  function surfaceFor(event: SystemEvent): AskSurface {
    const surface = surfaceOf(stateAfter([known, running, event]))
    if (surface.kind !== 'ask') throw new Error(`expected an ask surface, got ${surface.kind}`)
    return surface
  }

  function shapeOf(block: CardBlock): string {
    switch (block.kind) {
      case 'review':
        return `review ${block.lines.length} lines ${block.rows.length} rows`
      case 'listing':
        return `listing ${block.rows.chose.length} chose ${block.rows.onPage.length} on page`
      default:
        return block.kind
    }
  }

  const tallPay: SystemEvent = { type: 'ask_opened', request: { tool: 'stop_at_payment', chatId: CHAT, toolUseId: 'toolu_pay', recovered: false, input: TALL_SEEDS.payment } }
  const tallListing: SystemEvent = { type: 'ask_opened', request: { tool: 'confirm_listing', chatId: B, toolUseId: 'toolu_listing', recovered: false, input: TALL_SEEDS.listing } }

  it('the tall seeds sit at the contract maximum and pass their schemas', () => {
    const pay = TALL_SEEDS.payment
    const observed = TALL_SEEDS.listing.observed
    expect({
      pay: parseContract('StopAtPaymentInput', pay).ok,
      listing: parseContract('ConfirmListingInput', TALL_SEEDS.listing).ok,
      lines: pay.lines.length,
      sizes: [...new Set(pay.lines.map((line) => [line.title.length, line.pack?.length, line.seller?.length].join(' ')))],
      fields: [pay.fees_inr, pay.discount_inr, pay.coupon?.length, pay.address_label?.length, pay.delivery_slot?.length],
      evidence: TALL_SEEDS.listing.evidence.length,
      observed: [observed?.title?.length, observed?.pack?.length, observed?.strength?.length, observed?.seller?.length],
    }).toEqual({ pay: true, listing: true, lines: 10, sizes: ['120 60 80'], fields: [49, 150, 40, 40, 60], evidence: 300, observed: [200, 60, 60, 80] })
  })

  it('the payment card at the contract maximum puts every choice button in the footer, every line and fact row in the body, and the total and every flag in the pinned part', () => {
    const shape = (event: SystemEvent) => {
      const card = askCardOf(surfaceFor(event), true)
      return { body: card.body.map(shapeOf), pinned: card.pinned.map((block) => block.kind), footer: card.footer.map((button) => [button.label, button.disabled]) }
    }
    const recovered: SystemEvent = { type: 'ask_opened', request: { tool: 'stop_at_payment', chatId: CHAT, toolUseId: 'toolu_pay', recovered: true, input: TALL_SEEDS.payment } }
    expect({ fresh: shape(tallPay), recovered: shape(recovered) }).toEqual({
      fresh: {
        body: ['heading', 'review 10 lines 5 rows'],
        pinned: ['total', 'flag', 'flag', 'flag', 'flag'],
        footer: [
          ['I will pay', false],
          ['Do not buy', false],
        ],
      },
      recovered: {
        body: ['heading', 'note', 'review 10 lines 5 rows'],
        pinned: ['total', 'flag', 'flag', 'flag', 'flag'],
        footer: [
          ['I paid', false],
          ['I did not pay', false],
          ['I will pay', false],
        ],
      },
    })
  })

  it('the listing card at the contract maximum from another chat puts the evidence and the Open chat block in the body, and only the choices in the footer', () => {
    const card = askCardOf(surfaceFor(tallListing), true)
    expect({ body: card.body.map(shapeOf), footer: card.footer.map((button) => button.label), says: card.body.find((block) => block.kind === 'agent_says') }).toEqual({
      body: ['heading', 'listing 2 chose 4 on page', 'agent_says', 'elsewhere'],
      footer: ['Use this listing', 'Find another listing', 'End task'],
      says: { kind: 'agent_says', text: TALL_SEEDS.listing.evidence },
    })
  })

  function payEvent(input: StopAtPaymentInput): SystemEvent {
    return { type: 'ask_opened', request: { tool: 'stop_at_payment', chatId: CHAT, toolUseId: 'toolu_pay', recovered: false, input } }
  }

  function pinnedOf(input: StopAtPaymentInput) {
    const card = askCardOf(surfaceFor(payEvent(input)), true)
    const review = reviewOf(input, runningTask())
    const body = JSON.stringify(card.body)
    return { pinned: card.pinned, inBody: [review.total.label, review.total.value, ...review.flags].filter((text) => body.includes(JSON.stringify(text))) }
  }

  it('the payment card pins the total and every flag between the body and the footer, and the body holds neither, so they stay in view while the body scrolls (W1)', () => {
    expect({ flagged: pinnedOf(PAYMENT_SEEDS.flagged), tall: pinnedOf(TALL_SEEDS.payment) }).toEqual({
      flagged: {
        pinned: [
          { kind: 'total', row: { label: 'Total', value: '₹3,500', strong: true } },
          { kind: 'flag', text: 'The total is above your limit of ₹3,000.' },
          { kind: 'flag', text: 'The quantity is not 1.' },
          { kind: 'flag', text: 'The total does not match the lines, fees and discount. Check the total on the page.' },
        ],
        inBody: [],
      },
      tall: {
        pinned: [
          { kind: 'total', row: { label: 'Total', value: '₹60,000', strong: true } },
          { kind: 'flag', text: 'The total is above your limit of ₹3,000.' },
          { kind: 'flag', text: 'A unit price is above ₹2,873.85.' },
          { kind: 'flag', text: 'The quantity is not 1.' },
          { kind: 'flag', text: 'The total does not match the lines, fees and discount. Check the total on the page.' },
        ],
        inBody: [],
      },
    })
  })

  it('a listing card and a handoff card have an empty pinned part (W1)', () => {
    const login: SystemEvent = { type: 'ask_opened', request: { tool: 'request_handoff', chatId: CHAT, toolUseId: 'toolu_login', recovered: false, input: HANDOFF_SEEDS.login } }
    expect([askCardOf(surfaceFor(tallListing), true).pinned, askCardOf(surfaceFor(login), true).pinned]).toEqual([[], []])
  })

  it('the card of a sheet follows the settle rule, so a swapped tall card has every footer button off until it settles', () => {
    const T = 1_760_000_000_000
    const both = stateAfter([known, running, tallListing, tallPay])
    const swapped = sheetOf(sheetOf(CLOSED_SHEET, surfaceOf(both), T), surfaceOf(reduceAgentUi(both, { type: 'choose', key: askKey(B, 'toolu_listing'), choice: 'accept', at: 0 }).state), T + 10)
    const at = (now: number) => {
      const card = sheetCardOf(swapped, now)
      return card === null ? null : { key: card.key, live: card.live, off: card.footer.map((button) => button.disabled) }
    }
    expect({ inert: at(T + 10), settled: at(T + 310), closed: sheetCardOf(CLOSED_SHEET, T) }).toEqual({
      inert: { key: askKey(CHAT, 'toolu_pay'), live: false, off: [true, true] },
      settled: { key: askKey(CHAT, 'toolu_pay'), live: true, off: [false, false] },
      closed: null,
    })
  })

  it('the sheet bounds keep the sheet top below the status bar and leave room for the handle above the content', () => {
    expect([sheetBoundsOf({ height: 667 }, { top: 20 }), sheetBoundsOf({ height: 874 }, { top: 62 })]).toEqual([
      { sheet: 635, content: 611 },
      { sheet: 800, content: 776 },
    ])
  })
})

describe('the chat product sheet yields to the agent UI (B3-5)', () => {
  const known: SystemEvent = { type: 'chats_known', chatIds: [CHAT], activeChatId: CHAT }
  const running: SystemEvent = { type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: runningTask(), step: null }] }
  const listing: SystemEvent = { type: 'ask_opened', request: { tool: 'confirm_listing', chatId: CHAT, toolUseId: 'toolu_listing', recovered: false, input: LISTING_SEEDS.unsure } }

  it('an ask sheet on the chat screen covers the chat while the page stays hidden, so the product sheet closes', () => {
    const asking = stateAfter([known, running, listing])
    expect({ page: presentationOf(asking).kind, surface: surfaceOf(asking).kind, covers: agentUiCovers(asking) }).toEqual({ page: 'hidden', surface: 'ask', covers: true })
  })

  it('the consent notice and a shown page cover the chat, and a quiet agent does not', () => {
    const quiet = stateAfter([known, running])
    const watching = stateAfter([known, running, { type: 'route_focused', chatId: CHAT }])
    const consent: AgentUiState = { ...quiet, consent: { ...quiet.consent, openFor: startKey(CHAT, START) } }
    expect({ quiet: agentUiCovers(quiet), watching: agentUiCovers(watching), consent: [surfaceOf(consent).kind, agentUiCovers(consent)] }).toEqual({ quiet: false, watching: true, consent: ['consent', true] })
  })
})

interface RecordingTap extends WatchTapBuilder<RecordingTap> {
  readonly config: Map<string, unknown>
  readonly ends: ((event: unknown, success: boolean) => void)[]
}

function recordingTap(): RecordingTap {
  const config = new Map<string, unknown>()
  const ends: ((event: unknown, success: boolean) => void)[] = []
  const setting = (name: string) => (value: unknown) => {
    config.set(name, value)
    return tap
  }
  const tap: RecordingTap = {
    config,
    ends,
    runOnJS: setting('runOnJS'),
    enabled: setting('enabled'),
    maxDistance: setting('maxDistance'),
    maxDuration: setting('maxDuration'),
    onEnd: (callback) => {
      ends.push(callback)
      return tap
    },
  }
  return tap
}

describe('the Watch tap (B3-3, N6)', () => {
  it('the Watch tap runs on JS, follows canTakeOver, fails after 10 pt of travel, and keeps a slow press as a tap for up to 60 s', () => {
    const tap = recordingTap()
    watchTapOf(tap, true, () => undefined)
    expect(Object.fromEntries(tap.config)).toEqual({ runOnJS: true, enabled: true, maxDistance: 10, maxDuration: 60_000 })
  })

  it('the Watch tap takes over only at the end of a tap that succeeds, and a tap with no take-over is off', () => {
    const taken: string[] = []
    const tap = recordingTap()
    watchTapOf(tap, false, () => taken.push('take_over'))
    for (const end of tap.ends) {
      end(null, false)
      end(null, true)
    }
    expect({ enabled: tap.config.get('enabled'), ends: tap.ends.length, taken }).toEqual({ enabled: false, ends: 1, taken: ['take_over'] })
  })
})
