import { fc, test } from '@fast-check/vitest'
import { describe, expect, it } from 'vitest'
import type { TaskState } from '../../agent/agent-contracts'
import { rigTask, rigUuid } from '../../agent/client/testing/client-rig'
import { HANDOFF_SEEDS, LISTING_SEEDS, PAYMENT_SEEDS } from '../../agent/client/testing/control-seeds'
import { TAP_PAY, UPI_FALLBACK } from './agent-ui-copy'
import {
  DEFAULT_SPOT,
  DOCK,
  NO_SLOT,
  NO_SWAPS,
  bandOf,
  circleAt,
  circlePlaceOf,
  dockKeysOf,
  dockLayoutOf,
  dockPanOf,
  dockSwapsOf,
  dockTapOf,
  dockViewOf,
  dockWakeIn,
  panelFloorOf,
  NO_RETURN_SWAP,
  returnActionOf,
  returnSlotOf,
  returnSwapOf,
  returnViewOf,
  returnWakeIn,
  spotOf,
  uiActionOf,
  type CirclePlace,
  type DockGeometry,
  type DockPanBuilder,
  type DockPanEvent,
  type DockShown,
  type DockSpot,
  type DockSwaps,
  type DockView,
  type ReturnSwap,
  type ReturnView,
  type SlotSwap,
} from './agent-ui-dock'
import { askKey, dockOf, initialState, reduceAgentUi, type AgentUiState, type HandBackView, type ReturnTarget, type SystemEvent, type UiAction } from './agent-ui-model'
import type { WatchTapBuilder } from './agent-ui-view'

const CHAT = 'chat-a'
const T = 1_760_000_000_000
const HERE: CirclePlace = 'right:310:down:59:798'
const LOGIN = askKey(CHAT, 'toolu_login')
const PAY = askKey(CHAT, 'toolu_pay')
const USER = { kind: 'mode', mode: 'user', gen: 1 } as const

function task(status: TaskState['status']): TaskState {
  return rigTask({ executorId: rigUuid(1), connectionId: rigUuid(2), status })
}

function stateAfter(events: readonly (UiAction | SystemEvent)[], at = T): AgentUiState {
  return events.reduce((state, event) => reduceAgentUi(state, { ...event, at }).state, initialState(true))
}

const WATCHING: readonly (UiAction | SystemEvent)[] = [
  { type: 'chats_known', chatIds: [CHAT], activeChatId: CHAT },
  { type: 'route_focused', chatId: CHAT },
  { type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: task('running'), step: null }] },
]

const FREE_HOLD: readonly (UiAction | SystemEvent)[] = [...WATCHING, { type: 'free_take_over' }, { type: 'mode_replied', seq: 1, reply: USER }]

const LOGIN_OPENED: SystemEvent = { type: 'ask_opened', request: { tool: 'request_handoff', chatId: CHAT, toolUseId: 'toolu_login', recovered: false, input: HANDOFF_SEEDS.login } }

const LOGIN_HELD: readonly (UiAction | SystemEvent)[] = [...WATCHING, LOGIN_OPENED, { type: 'choose', key: LOGIN, choice: 'take_over' }, { type: 'mode_replied', seq: 1, reply: USER }]

const PAYING: readonly (UiAction | SystemEvent)[] = [
  ...WATCHING,
  { type: 'ask_opened', request: { tool: 'stop_at_payment', chatId: CHAT, toolUseId: 'toolu_pay', recovered: false, input: PAYMENT_SEEDS.plain } },
  { type: 'choose', key: PAY, choice: 'pay' },
  { type: 'mode_replied', seq: 1, reply: USER },
]

function shown(state: AgentUiState): DockShown {
  const dock = dockOf(state)
  if (dock.kind !== 'dock') throw new Error('expected a dock')
  return dock
}

function settled(dock: DockShown): DockSwaps {
  const keys = dockKeysOf(dock, HERE)
  return { label: { key: keys.label, settleAt: null }, panel: { key: keys.panel, settleAt: null } }
}

function viewOf(events: readonly (UiAction | SystemEvent)[], now = T + 1_000): DockView {
  const dock = shown(stateAfter(events))
  return dockViewOf(dock, settled(dock), HERE, now)
}

function labelOf(view: DockView) {
  const label = view.label
  return label === null ? null : { lines: label.lines, button: label.button === null ? null : { label: label.button.label, kind: label.button.action.kind, disabled: label.button.disabled } }
}

function panelButtonsOf(view: DockView) {
  return view.panel?.buttons.map((button) => [button.label, button.disabled]) ?? null
}

describe('the dock label (CC label table)', () => {
  it('Watch with nothing waiting shows the circle alone, with the agent mark and no label', () => {
    const view = viewOf(WATCHING)
    expect({ mark: view.mark, label: view.label, panel: view.panel, expanded: view.expanded, scrim: view.scrim }).toEqual({ mark: 'agent', label: null, panel: null, expanded: false, scrim: false })
  })

  it('Watch with a failed free take-over shows the notice with no button', () => {
    expect(labelOf(viewOf([...WATCHING, { type: 'free_take_over' }, { type: 'mode_replied', seq: 1, reply: { kind: 'no_view' } }]))).toEqual({ lines: ['The browser is not ready. Try again.'], button: null })
  })

  it('a free hold says that the user is in control and offers Resume agent, and a failed resume adds the notice', () => {
    const failed = [...FREE_HOLD, { type: 'free_resume' } as const, { type: 'mode_replied', seq: 2, reply: { kind: 'failed' } } as const]
    expect({ hold: labelOf(viewOf(FREE_HOLD)), mark: viewOf(FREE_HOLD).mark, failed: labelOf(viewOf(failed)) }).toEqual({
      hold: { lines: ['You are in control.'], button: { label: 'Resume agent', kind: 'free_resume', disabled: false } },
      mark: 'you',
      failed: { lines: ['You are in control.', 'The browser is not ready. Try again.'], button: { label: 'Resume agent', kind: 'free_resume', disabled: false } },
    })
  })

  it('a stopped hold says that the agent stopped and offers Close', () => {
    expect(labelOf(viewOf([...FREE_HOLD, { type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: task('expired'), step: null }] }]))).toEqual({
      lines: ['The agent stopped.'],
      button: { label: 'Close', kind: 'free_resume', disabled: false },
    })
  })

  it('a held login shows the card title and Resume', () => {
    expect(labelOf(viewOf(LOGIN_HELD))).toEqual({ lines: ['Log in to the store'], button: { label: 'Resume', kind: 'choose', disabled: false } })
  })

  it('a countdown shows the seconds with Keep control, and a kept hold shows You keep control with Resume', () => {
    const dock = shown(stateAfter(LOGIN_HELD))
    const countdown: DockShown = { ...dock, handBack: { kind: 'countdown', endsAt: T + 2_500 } }
    const kept: DockShown = { ...dock, handBack: { kind: 'kept' } }
    expect({ countdown: labelOf(dockViewOf(countdown, settled(countdown), HERE, T)), kept: labelOf(dockViewOf(kept, settled(kept), HERE, T)) }).toEqual({
      countdown: { lines: ['The agent continues in 3 s.'], button: { label: 'Keep control', kind: 'keep_control', disabled: false } },
      kept: { lines: ['You keep control.'], button: { label: 'Resume', kind: 'choose', disabled: false } },
    })
  })

  it('a resume that failed shows the card title, the notice and Resume', () => {
    expect(labelOf(viewOf([...LOGIN_HELD, { type: 'choose', key: LOGIN, choice: 'resume' }, { type: 'mode_replied', seq: 2, reply: { kind: 'no_view' } }]))).toEqual({
      lines: ['Log in to the store', 'The browser is not ready. Try again.'],
      button: { label: 'Resume', kind: 'choose', disabled: false },
    })
  })

  it('while the page goes back to the agent, the label has one line and no button, and the mark is the agent', () => {
    const view = viewOf([...LOGIN_HELD, { type: 'choose', key: LOGIN, choice: 'resume' }])
    expect({ label: labelOf(view), mark: view.mark }).toEqual({ label: { lines: ['The page goes back to the agent.'], button: null }, mark: 'agent' })
  })

  it('the paying label holds Pay on the page and UPI_FALLBACK with I paid, and while the panel is open the label hides and the panel pins the UPI fallback below its body (N22-D9, D1, m1)', () => {
    const closed = viewOf(PAYING)
    const open = viewOf([...PAYING, { type: 'dock_toggled' }])
    expect({ closed: labelOf(closed), open: labelOf(open), panelLines: open.panel?.lines, panelFallback: open.panel?.fallback }).toEqual({
      closed: { lines: ['Pay on the page.', UPI_FALLBACK], button: { label: 'I paid', kind: 'choose', disabled: false } },
      open: null,
      panelLines: ['You are in control. Pay on the page.', TAP_PAY],
      panelFallback: UPI_FALLBACK,
    })
  })

  it('every label hides while the panel is open, so no line or button shows twice (D1, N1)', () => {
    const scripts = [FREE_HOLD, LOGIN_HELD, PAYING, [...WATCHING, { type: 'free_take_over' }, { type: 'mode_replied', seq: 1, reply: { kind: 'no_view' } }]] as const
    expect(scripts.map((events) => ({ closed: labelOf(viewOf(events)) === null, open: labelOf(viewOf([...events, { type: 'dock_toggled' }])) }))).toEqual(scripts.map(() => ({ closed: false, open: null })))
  })

  it('a label that comes back when the panel closes is off for 300 ms, so a tap on the scrim cannot land on its button', () => {
    const open = shown(stateAfter([...LOGIN_HELD, { type: 'dock_toggled' }]))
    const closed = shown(stateAfter(LOGIN_HELD))
    const before = dockSwapsOf(settled(closed), open, HERE, T)
    const after = dockSwapsOf(before, closed, HERE, T + 1_000)
    const button = (now: number) => dockViewOf(closed, after, HERE, now).label?.button?.disabled
    expect({ hidden: before.label, off: button(T + 1_299), on: button(T + 1_300) }).toEqual({ hidden: NO_SLOT, off: true, on: false })
  })

  it('an asking ask gives the needs-you mark, and the dock offers no answer to it', () => {
    const view = viewOf([...WATCHING, { type: 'ask_opened', request: { tool: 'confirm_listing', chatId: CHAT, toolUseId: 'toolu_listing', recovered: false, input: LISTING_SEEDS.unsure } }, { type: 'dock_toggled' }])
    expect({ mark: view.mark, label: view.label, buttons: panelButtonsOf(view) }).toEqual({
      mark: 'needs_you',
      label: null,
      buttons: [
        ['Take over', true],
        ['Back to chat', false],
      ],
    })
  })
})

describe('a minimised ask in the dock (PS-D7, PS-D9)', () => {
  const LISTING = askKey(CHAT, 'toolu_listing')
  const LISTING_OPENED: SystemEvent = { type: 'ask_opened', request: { tool: 'confirm_listing', chatId: CHAT, toolUseId: 'toolu_listing', recovered: false, input: LISTING_SEEDS.unsure } }
  const PAY_OPENED: SystemEvent = { type: 'ask_opened', request: { tool: 'stop_at_payment', chatId: CHAT, toolUseId: 'toolu_pay', recovered: false, input: PAYMENT_SEEDS.plain } }

  it('a minimised ask gives the needs-you mark, and the label shows the ask title with Show the question and no answer', () => {
    const view = viewOf([...WATCHING, LISTING_OPENED, { type: 'ask_minimised', key: LISTING }])
    expect({ mark: view.mark, label: labelOf(view), action: view.label?.button?.action }).toEqual({
      mark: 'needs_you',
      label: { lines: ['The agent is not sure'], button: { label: 'Show the question', kind: 'restore', disabled: false } },
      action: { kind: 'restore', key: LISTING },
    })
  })

  it('a minimised payment review shows Ready to pay. with Show the question, and no label or panel button says I will pay (N22-R25)', () => {
    const events = [...WATCHING, PAY_OPENED, { type: 'ask_minimised', key: PAY } as const]
    const closed = viewOf(events)
    const open = viewOf([...events, { type: 'dock_toggled' }])
    const labels = [...(closed.label?.button === null || closed.label === null ? [] : [closed.label.button.label]), ...(open.panel?.buttons.map((button) => button.label) ?? [])]
    expect({ label: labelOf(closed), panel: panelButtonsOf(open), pay: labels.includes('I will pay') }).toEqual({
      label: { lines: ['Ready to pay.'], button: { label: 'Show the question', kind: 'restore', disabled: false } },
      panel: [
        ['Show the question', false],
        ['Take over', true],
        ['Back to chat', false],
      ],
      pay: false,
    })
  })

  it('a minimised ask over a free hold takes the label, and the panel keeps Resume agent and Back to chat', () => {
    const events = [...FREE_HOLD, PAY_OPENED, { type: 'ask_minimised', key: PAY } as const]
    expect({ label: labelOf(viewOf(events)), panel: panelButtonsOf(viewOf([...events, { type: 'dock_toggled' }])) }).toEqual({
      label: { lines: ['Ready to pay.'], button: { label: 'Show the question', kind: 'restore', disabled: false } },
      panel: [
        ['Show the question', false],
        ['Resume agent', false],
        ['Back to chat', false],
      ],
    })
  })

  it('Show the question sends ask_restored for its ask, and Back to chat in a hold sends page_tucked', () => {
    expect([uiActionOf({ kind: 'restore', key: LISTING }), uiActionOf({ kind: 'tuck' })]).toEqual([{ type: 'ask_restored', key: LISTING }, { type: 'page_tucked' }])
  })

  it('the label of a new minimise is off at 299 ms and on at 300 ms, so a double tap on See the page cannot restore at once (PS-D11)', () => {
    const watch = shown(stateAfter([...WATCHING, LISTING_OPENED]))
    const minimised = shown(stateAfter([...WATCHING, LISTING_OPENED, { type: 'ask_minimised', key: LISTING }]))
    const before = dockSwapsOf(NO_SWAPS, watch, HERE, T)
    const after = dockSwapsOf(before, minimised, HERE, T + 1_000)
    const off = (now: number) => dockViewOf(minimised, after, HERE, now).label?.button?.disabled
    expect([off(T + 1_299), off(T + 1_300)]).toEqual([true, false])
  })
})

describe('the dock panel', () => {
  it('in Watch the panel holds the status, the now line, the last three steps, Take over and Back to chat', () => {
    const steps = ['s0', 's1', 's2', 's3', 's4'].map((id): SystemEvent => ({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: task('running'), step: { toolUseId: id, statusLine: `step ${id}`, results: [{ index: 0, type: 'click', status: 'ok', ms: 10 }] } }] }))
    const view = viewOf([...WATCHING, ...steps, { type: 'dock_toggled' }])
    expect({ title: view.panel?.title, lines: view.panel?.lines, steps: view.panel?.steps.map((line) => line.statusLine), buttons: panelButtonsOf(view), expanded: view.expanded, scrim: view.scrim }).toEqual({
      title: 'The agent works in the store.',
      lines: ['Working in the store'],
      steps: ['step s2', 'step s3', 'step s4'],
      buttons: [
        ['Take over', false],
        ['Back to chat', false],
      ],
      expanded: true,
      scrim: false,
    })
  })

  it('only the Watch panel shows the last steps, and a take-over or paying panel shows the ask lines and the buttons only (D2)', () => {
    const step: SystemEvent = { type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: task('running'), step: { toolUseId: 's0', statusLine: 'step s0', results: [{ index: 0, type: 'click', status: 'ok', ms: 10 }] } }] }
    const steps = (events: readonly (UiAction | SystemEvent)[]) => viewOf([...events, step, { type: 'dock_toggled' }]).panel?.steps.map((line) => line.statusLine)
    expect({ watch: steps(WATCHING), held: steps(LOGIN_HELD), free: steps(FREE_HOLD), paying: steps(PAYING) }).toEqual({ watch: ['step s0'], held: [], free: [], paying: [] })
  })

  it('every panel button is off for 300 ms after the panel opens, so a double tap on the circle cannot hit Take over', () => {
    const state = stateAfter([...WATCHING, { type: 'dock_toggled' }])
    const dock = shown(state)
    expect([T, T + 299, T + 300].map((now) => panelButtonsOf(dockViewOf(dock, settled(dock), HERE, now)))).toEqual([
      [
        ['Take over', true],
        ['Back to chat', true],
      ],
      [
        ['Take over', true],
        ['Back to chat', true],
      ],
      [
        ['Take over', false],
        ['Back to chat', false],
      ],
    ])
  })

  it('a held login panel holds every choice, Keep control and Back to chat last (PS-D2)', () => {
    const view = viewOf([...LOGIN_HELD, { type: 'dock_toggled' }])
    expect({ title: view.panel?.title, lines: view.panel?.lines, buttons: panelButtonsOf(view), scrim: view.scrim }).toEqual({
      title: 'Log in to the store',
      lines: ['You are in control. The agent cannot see the page. Tap Resume when you finish.'],
      buttons: [
        ['Resume', false],
        ['I cannot do this', false],
        ['End task', false],
        ['Keep control', false],
        ['Back to chat', false],
      ],
      scrim: true,
    })
  })

  it('the paying panel holds I paid, I did not pay, Give control back and Back to chat, and never I will pay (N22-R25, PS-D2)', () => {
    expect(panelButtonsOf(viewOf([...PAYING, { type: 'dock_toggled' }]))).toEqual([
      ['I paid', false],
      ['I did not pay', false],
      ['Give control back', false],
      ['Back to chat', false],
    ])
  })

  it('the panel has Back to chat in Watch, a free hold, a held ask and paying: Watch leaves by the route, and a hold tucks the page, and a stopped hold of an ended task offers only Close (PS-D2, PS-D3)', () => {
    const backOf = (events: readonly (UiAction | SystemEvent)[]) => viewOf([...events, { type: 'dock_toggled' }]).panel?.buttons.flatMap((button) => (button.label === 'Back to chat' ? [button.action.kind] : [])) ?? null
    const ended = [...FREE_HOLD, { type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: task('expired'), step: null }] }] as const
    expect({ watch: backOf(WATCHING), free: backOf(FREE_HOLD), login: backOf(LOGIN_HELD), paying: backOf(PAYING), stopped: panelButtonsOf(viewOf([...ended, { type: 'dock_toggled' }])) }).toEqual({
      watch: ['back'],
      free: ['tuck'],
      login: ['tuck'],
      paying: ['tuck'],
      stopped: [['Close', false]],
    })
  })

  it('inside one panel slot the button kinds and the body line count stay the same across watching, countdown and kept, and Keep control turns off in its place (B1, N22-R26)', () => {
    const open = shown(stateAfter([...LOGIN_HELD, { type: 'dock_toggled' }]))
    const shapes = (['watching', 'countdown', 'kept'] as const).map((kind) => {
      const dock: DockShown = { ...open, handBack: kind === 'countdown' ? { kind, endsAt: T + 2_500 } : { kind } }
      const panel = dockViewOf(dock, settled(dock), HERE, T + 1_000).panel
      return { slot: panel?.slot, buttons: panel?.buttons.map((button) => [button.label, button.disabled]), lines: panel === null ? null : panel.lines.length + (panel.handBack === null ? 0 : 1) + panel.steps.length }
    })
    const slot = `take_over:${CHAT}:${LOGIN}|panel`
    const buttons = (keep: boolean) => [
      ['Resume', false],
      ['I cannot do this', false],
      ['End task', false],
      ['Keep control', !keep],
      ['Back to chat', false],
    ]
    expect(shapes).toEqual([
      { slot, buttons: buttons(true), lines: 2 },
      { slot, buttons: buttons(true), lines: 2 },
      { slot, buttons: buttons(false), lines: 2 },
    ])
  })

  it('a double tap on Keep control in an open panel: the second tap lands on Keep control, which is off and does nothing, so it never ends the task (B1)', () => {
    const open = stateAfter([...LOGIN_HELD, { type: 'dock_toggled' }])
    const kept = reduceAgentUi(open, { type: 'keep_control', key: LOGIN, at: T + 2_000 }).state
    const place = (state: AgentUiState, now: number) => {
      const dock = shown(state)
      return dockViewOf(dock, settled(dock), HERE, now).panel?.buttons.map((button) => [button.label, button.disabled]) ?? []
    }
    const second = reduceAgentUi(kept, { type: 'keep_control', key: LOGIN, at: T + 2_120 })
    expect({ before: place(open, T + 2_000)[3], after: place(kept, T + 2_120)[3], end: place(kept, T + 2_120)[2], second: { same: second.state === kept, effects: second.effects } }).toEqual({
      before: ['Keep control', false],
      after: ['Keep control', true],
      end: ['End task', false],
      second: { same: true, effects: [] },
    })
  })

  it('while a held ask resumes on the chat route, the panel keeps the exits on and Resume off (N22-R35)', () => {
    const resuming = [...LOGIN_HELD, { type: 'route_blurred', chatId: CHAT }, { type: 'choose', key: LOGIN, choice: 'resume' }] as const
    expect({ label: labelOf(viewOf(resuming)), buttons: panelButtonsOf(viewOf([...resuming, { type: 'dock_toggled' }])) }).toEqual({
      label: { lines: ['The page goes back to the agent.'], button: null },
      buttons: [
        ['Resume', true],
        ['I cannot do this', false],
        ['End task', false],
      ],
    })
  })
})

describe('the label slot', () => {
  it('a new label slot is off at 299 ms and on at 300 ms, also when it appears after none, and the same key keeps the same object', () => {
    const free = shown(stateAfter(FREE_HOLD))
    const appeared = dockSwapsOf(NO_SWAPS, free, HERE, T)
    const login = shown(stateAfter([...FREE_HOLD, LOGIN_OPENED]))
    const swapped = dockSwapsOf(appeared, login, HERE, T + 1_000)
    const button = (dock: DockShown, swaps: DockSwaps, now: number) => {
      const label = dockViewOf(dock, swaps, HERE, now).label
      return label?.button === null || label === null ? null : [label.button.label, label.button.disabled]
    }
    expect({
      appeared: [button(free, appeared, T + 299), button(free, appeared, T + 300)],
      swapped: [button(login, swapped, T + 1_299), button(login, swapped, T + 1_300)],
      same: dockSwapsOf(swapped, login, HERE, T + 5_000) === swapped,
      gone: dockSwapsOf(swapped, null, HERE, T + 6_000),
    }).toEqual({
      appeared: [
        ['Resume agent', true],
        ['Resume agent', false],
      ],
      swapped: [
        ['Resume', true],
        ['Resume', false],
      ],
      same: true,
      gone: NO_SWAPS,
    })
  })

  it('the swap from Resume to Keep control changes the slot, so a Resume tap cannot land on Keep control', () => {
    const dock = shown(stateAfter(LOGIN_HELD))
    const countdown: DockShown = { ...dock, handBack: { kind: 'countdown', endsAt: T + 2_500 } }
    expect({ resume: dockKeysOf(dock, HERE).label, keep: dockKeysOf(countdown, HERE).label }).toEqual({ resume: `take_over:${CHAT}:${LOGIN}|choose@${HERE}`, keep: `take_over:${CHAT}:${LOGIN}|keep_control@${HERE}` })
  })

  it('a swap from the label of an ask to the label of a stopped hold keeps Close off for 300 ms, so a second tap on Resume cannot close the page (N6)', () => {
    const login = shown(stateAfter(LOGIN_HELD))
    const stopped = shown(stateAfter([...FREE_HOLD, { type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: task('expired'), step: null }] }]))
    const swapped = dockSwapsOf(settled(login), stopped, HERE, T + 40)
    const close = (now: number) => labelOf(dockViewOf(stopped, swapped, HERE, now))?.button
    expect([close(T + 40), close(T + 339), close(T + 340)]).toEqual([
      { label: 'Close', kind: 'free_resume', disabled: true },
      { label: 'Close', kind: 'free_resume', disabled: true },
      { label: 'Close', kind: 'free_resume', disabled: false },
    ])
  })

  it('the label and the panel give the Debug trace the live flag of their slot, so a button that the model turns off still traces live after the window (N4)', () => {
    const reading = shown(stateAfter([...FREE_HOLD, { type: 'view_mounted' }]))
    const open = shown(stateAfter([...LOGIN_HELD, { type: 'view_mounted' }, { type: 'dock_toggled' }]))
    const fresh = dockSwapsOf(NO_SWAPS, reading, HERE, T)
    const label = (now: number) => {
      const view = dockViewOf(reading, fresh, HERE, now).label
      return [view?.live, view?.button?.disabled]
    }
    const panel = (now: number) => {
      const view = dockViewOf(open, settled(open), HERE, now).panel
      return [view?.live, view?.buttons.map((button) => button.disabled)]
    }
    expect({ label: [label(T + 299), label(T + 300)], panel: [panel(T + 299), panel(T + 300)] }).toEqual({
      label: [
        [false, true],
        [true, true],
      ],
      panel: [
        [false, [true, true, true, true, true]],
        [true, [true, false, false, false, false]],
      ],
    })
  })

  it('a label with a stale swap keeps its button off', () => {
    const dock = shown(stateAfter(LOGIN_HELD))
    expect(dockViewOf(dock, { label: { key: `take_over:${CHAT}:free|free_resume@${HERE}`, settleAt: null }, panel: NO_SLOT }, HERE, T + 10_000).label?.button?.disabled).toBe(true)
  })

  it('dockWakeIn gives the earliest of the label settle, the panel settles and the next countdown second', () => {
    const open = shown(stateAfter([...LOGIN_HELD, { type: 'dock_toggled' }]))
    const counting: DockShown = { ...open, handBack: { kind: 'countdown', endsAt: T + 2_500 } }
    const settle = (swap: SlotSwap, settleAt: number): SlotSwap => ({ ...swap, settleAt })
    expect({
      label: dockWakeIn(open, { ...settled(open), label: settle(settled(open).label, T + 120) }, T),
      panelSwap: dockWakeIn(open, { ...settled(open), panel: settle(settled(open).panel, T + 150) }, T + 100),
      opened: dockWakeIn(open, settled(open), T + 100),
      countdown: dockWakeIn(counting, settled(counting), T + 400),
      none: dockWakeIn(open, settled(open), T + 400),
    }).toEqual({ label: 120, panelSwap: 50, opened: 200, countdown: 100, none: null })
  })
})

describe('the circle place (M1, M3, M5)', () => {
  const g = PHONES[0]!
  const paying = shown(stateAfter(PAYING))
  const right = circlePlaceOf(DEFAULT_SPOT, g)
  const button = (swaps: DockSwaps, place: CirclePlace | null, now: number) => dockViewOf(paying, swaps, place, now).label?.button?.disabled

  it('a drop on the other edge and a keyboard that moves the band each give a new label key, so the label button is off for 300 ms at its new place (M1)', () => {
    const left = circlePlaceOf({ side: 'left', at: 0.3 }, g)
    const keyboard = circlePlaceOf(DEFAULT_SPOT, PHONES[1]!)
    const before = dockSwapsOf(NO_SWAPS, paying, right, T)
    const dropped = dockSwapsOf(dockSwapsOf(before, paying, null, T + 1_000), paying, left, T + 2_000)
    const moved = dockSwapsOf(before, paying, keyboard, T + 3_000)
    expect({
      places: [right, left, keyboard],
      keys: new Set([right, left, keyboard].map((place) => dockKeysOf(paying, place).label)).size,
      settled: button(before, right, T + 999),
      drop: [button(dropped, left, T + 2_299), button(dropped, left, T + 2_300)],
      keyboard: [button(moved, keyboard, T + 3_299), button(moved, keyboard, T + 3_300)],
    }).toEqual({ places: ['right:310:down:59:798', 'left:310:down:59:798', 'right:245:down:59:496'], keys: 3, settled: false, drop: [true, false], keyboard: [true, false] })
  })

  it('during a drag the paying label stays with the UPI fallback and its button stays off for the whole drag, and a drag that ends in place gives a fresh 300 ms (M3, M1)', () => {
    const moving = dockSwapsOf(dockSwapsOf(NO_SWAPS, paying, right, T), paying, null, T + 1_000)
    const finished = dockSwapsOf(moving, paying, right, T + 5_000)
    expect({
      lines: dockViewOf(paying, moving, null, T + 1_000).label?.lines,
      off: [T + 1_000, T + 4_999].map((now) => button(moving, null, now)),
      finish: [button(finished, right, T + 5_299), button(finished, right, T + 5_300)],
    }).toEqual({ lines: ['Pay on the page.', UPI_FALLBACK], off: [true, true], finish: [true, false] })
  })

  it('with the panel closed the label grows toward the side with more room, so the paying label at the band top grows down and at the band bottom grows up (M5)', () => {
    const label = (at: number) => dockLayoutOf(viewOf(PAYING), { side: 'right', at }, g).label
    expect({ top: label(0), bottom: label(1), places: [circlePlaceOf({ side: 'right', at: 0 }, g), circlePlaceOf({ side: 'right', at: 1 }, g)] }).toEqual({
      top: { position: 'absolute', right: 80, maxWidth: 290, top: 159, maxHeight: 639 },
      bottom: { position: 'absolute', right: 80, maxWidth: 290, bottom: 130, maxHeight: 655 },
      places: ['right:159:down:59:798', 'right:662:up:59:798'],
    })
  })
})

describe('the panel swap (B1)', () => {
  it('a change of the panel buttons or of its body line count in one panel slot keeps every panel button off at 299 ms and on at 300 ms', () => {
    const quiet = shown(stateAfter([...WATCHING, { type: 'dock_toggled' }]))
    const stepped = shown(stateAfter([...WATCHING, { type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: task('running'), step: { toolUseId: 's0', statusLine: 'step s0', results: [{ index: 0, type: 'click', status: 'ok', ms: 10 }] } }] }, { type: 'dock_toggled' }]))
    const held = shown(stateAfter([...LOGIN_HELD, { type: 'dock_toggled' }]))
    const spent: DockShown = { ...held, banner: held.banner?.kind === 'ask' ? { ...held.banner, choices: held.banner.choices.filter((choice) => choice !== 'cannot') } : held.banner }
    const shown0 = dockSwapsOf(NO_SWAPS, quiet, HERE, T)
    const lines = dockSwapsOf(shown0, stepped, HERE, T + 1_000)
    const heldShown = dockSwapsOf(NO_SWAPS, held, HERE, T)
    const buttons = dockSwapsOf(heldShown, spent, HERE, T + 1_000)
    const offs = (dock: DockShown, swaps: DockSwaps) => [T + 1_299, T + 1_300].map((now) => dockViewOf(dock, swaps, HERE, now).panel?.buttons.every((button) => button.disabled))
    expect({
      sameSlot: [dockViewOf(quiet, shown0, HERE, T).panel?.slot === dockViewOf(stepped, lines, HERE, T).panel?.slot, dockViewOf(held, heldShown, HERE, T).panel?.slot === dockViewOf(spent, buttons, HERE, T).panel?.slot],
      keys: [dockKeysOf(quiet, HERE).panel !== dockKeysOf(stepped, HERE).panel, dockKeysOf(held, HERE).panel !== dockKeysOf(spent, HERE).panel],
      lines: offs(stepped, lines),
      buttons: offs(spent, buttons),
    }).toEqual({ sameSlot: [true, true], keys: [true, true], lines: [true, false], buttons: [true, false] })
  })

  it('a new step that replaces a shown step, or a shown step whose outcome changes in place, changes the panel key, so Take over and Back to chat are off at 100 ms and on at 300 ms (m2)', () => {
    const stepped = (id: string): SystemEvent => ({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: task('running'), step: { toolUseId: id, statusLine: `step ${id}`, results: [{ index: 0, type: 'click', status: 'ok', ms: 10 }] } }] })
    const three = shown(stateAfter([...WATCHING, ...['s0', 's1', 's2'].map(stepped), { type: 'dock_toggled' }]))
    const four = shown(stateAfter([...WATCHING, ...['s0', 's1', 's2', 's3'].map(stepped), { type: 'dock_toggled' }]))
    const timedOut: DockShown = { ...three, run: { ...three.run, feed: three.run.feed.map((line) => (line.toolUseId === 's2' ? { ...line, outcome: 'timeout' } : line)) } }
    const before = settled(three)
    const shownSteps = (dock: DockShown) => dockViewOf(dock, before, HERE, T + 2_000).panel?.steps.map((line) => `${line.toolUseId}:${line.outcome}`)
    const after = (dock: DockShown) => {
      const swaps = dockSwapsOf(before, dock, HERE, T + 2_000)
      return [T + 2_100, T + 2_300].map((now) => panelButtonsOf(dockViewOf(dock, swaps, HERE, now)))
    }
    const off = [
      ['Take over', true],
      ['Back to chat', true],
    ]
    const on = [
      ['Take over', false],
      ['Back to chat', false],
    ]
    expect({
      steps: [shownSteps(three), shownSteps(four), shownSteps(timedOut)],
      newKey: [dockKeysOf(four, HERE).panel !== dockKeysOf(three, HERE).panel, dockKeysOf(timedOut, HERE).panel !== dockKeysOf(three, HERE).panel],
      replaced: after(four),
      outcome: after(timedOut),
    }).toEqual({
      steps: [
        ['s0:ok', 's1:ok', 's2:ok'],
        ['s1:ok', 's2:ok', 's3:ok'],
        ['s0:ok', 's1:ok', 's2:timeout'],
      ],
      newKey: [true, true],
      replaced: [off, on],
      outcome: [off, on],
    })
  })

  it('a keyboard change that moves an open panel gives a new panel key, so its buttons are off at 100 ms and on at 300 ms, also at the band top, where the circle stays and the panel jumps (n1)', () => {
    const open = shown(stateAfter([...LOGIN_HELD, { type: 'dock_toggled' }]))
    const moved = (spot: DockSpot, from: DockGeometry, to: DockGeometry) => {
      const before = circlePlaceOf(spot, from)
      const after = circlePlaceOf(spot, to)
      const settledThere = dockSwapsOf(NO_SWAPS, open, before, T)
      const swaps = dockSwapsOf(settledThere, open, after, T + 2_000)
      return {
        box: [extentOf(dockLayoutOf(dockViewOf(open, settledThere, before, T + 1_000), spot, from).panel, from), extentOf(dockLayoutOf(dockViewOf(open, swaps, after, T + 2_000), spot, to).panel, to)],
        off: [T + 2_100, T + 2_300].map((now) => dockViewOf(open, swaps, after, now).panel?.buttons.every((button) => button.disabled)),
      }
    }
    expect({ dropped: moved(DEFAULT_SPOT, PHONES[1]!, PHONES[0]!), bandTop: moved({ side: 'right', at: 0 }, PHONES[3]!, PHONES[2]!) }).toEqual({
      dropped: {
        box: [
          [59, 496],
          [370, 798],
        ],
        off: [true, false],
      },
      bandTop: {
        box: [
          [32, 395],
          [192, 655],
        ],
        off: [true, false],
      },
    })
  })

  it('the countdown seconds change the text of the reserved line but not the panel key, so the panel stays live while it counts', () => {
    const open = shown(stateAfter([...LOGIN_HELD, { type: 'dock_toggled' }]))
    const steps: readonly HandBackView[] = [{ kind: 'watching' }, { kind: 'countdown', endsAt: T + 2_500 }, { kind: 'countdown', endsAt: T + 9_000 }, { kind: 'kept' }]
    expect(steps.map((handBack) => dockKeysOf({ ...open, handBack }, HERE).panel)).toEqual(
      Array.from({ length: 4 }, () => `take_over:${CHAT}:${LOGIN}|panel@resume,cannot,end,keep_control,tuck#2@${HERE}`),
    )
  })
})

const PHONES: readonly DockGeometry[] = [
  { width: 390, height: 844, top: 47, bottom: 34, keyboard: 0, fontScale: 1 },
  { width: 390, height: 844, top: 47, bottom: 34, keyboard: 336, fontScale: 1 },
  { width: 375, height: 667, top: 20, bottom: 0, keyboard: 0, fontScale: 1 },
  { width: 375, height: 667, top: 20, bottom: 0, keyboard: 260, fontScale: 1 },
  { width: 430, height: 932, top: 59, bottom: 34, keyboard: 0, fontScale: 1 },
]

const arbGeometry = fc.record({
  width: fc.integer({ min: 320, max: 1024 }),
  height: fc.integer({ min: 568, max: 1366 }),
  top: fc.integer({ min: 0, max: 62 }),
  bottom: fc.integer({ min: 0, max: 40 }),
  keyboard: fc.oneof(fc.constant(0), fc.integer({ min: 200, max: 420 })),
  fontScale: fc.constantFrom(0.82, 1, 1.12, 1.35, 1.65, 2.35),
})

const arbSpot: fc.Arbitrary<DockSpot> = fc.record({ side: fc.constantFrom<'left' | 'right'>('left', 'right'), at: fc.double({ min: -1, max: 2, noNaN: true }) })

function circleRules(spot: DockSpot, g: DockGeometry) {
  const circle = circleAt(spot, g)
  const floor = g.height - Math.max(g.bottom + DOCK.footBand, g.keyboard + DOCK.keyGap)
  const room = floor - DOCK.size >= g.top + DOCK.headBand
  return {
    size: [circle.width, circle.height],
    edges: circle.x >= DOCK.edge && circle.x + circle.width <= g.width - DOCK.edge,
    head: circle.y >= g.top + DOCK.headBand,
    foot: !room || circle.y + circle.height <= floor,
  }
}

describe('the dock geometry (CC-D6)', () => {
  it('the band clears the store header, the store bar and the keyboard', () => {
    expect(PHONES.map(bandOf)).toEqual([
      { top: 159, bottom: 662 },
      { top: 159, bottom: 444 },
      { top: 132, bottom: 519 },
      { top: 132, bottom: 343 },
      { top: 171, bottom: 750 },
    ])
  })

  it('the circle stays out of the edge strips, both bands and the keyboard, also at 375 by 667', () => {
    for (const g of PHONES) {
      for (const spot of [DEFAULT_SPOT, { side: 'left', at: 0 }, { side: 'right', at: 1 }] as const) expect(circleRules(spot, g)).toEqual({ size: [52, 52], edges: true, head: true, foot: true })
    }
  })

  test.prop([arbSpot, arbGeometry])('the circle stays out of the edge strips, both bands and the keyboard for any spot and phone', (spot, g) => {
    expect(circleRules(spot, g)).toEqual({ size: [52, 52], edges: true, head: true, foot: true })
  })

  it('the default spot is the right edge at 30 percent of the band', () => {
    expect(circleAt(DEFAULT_SPOT, PHONES[0] ?? PHONES[1]!)).toEqual({ x: 318, y: 310, width: 52, height: 52 })
  })

  it('spotOf snaps to the nearer edge after the 0.1 s fling, and keeps the place along the band', () => {
    const g = PHONES[0]!
    expect([
      spotOf({ x: 100, y: 159, vx: 0 }, g),
      spotOf({ x: 200, y: 662, vx: 0 }, g),
      spotOf({ x: 100, y: 410, vx: 1_500 }, g),
      spotOf({ x: 300, y: 0, vx: -2_000 }, g),
      spotOf({ x: 300, y: 2_000, vx: 0 }, g),
    ]).toEqual([
      { side: 'left', at: 0 },
      { side: 'right', at: 1 },
      { side: 'right', at: (410 - 159) / 503 },
      { side: 'left', at: 0 },
      { side: 'right', at: 1 },
    ])
  })

  test.prop([fc.record({ x: fc.integer({ min: -100, max: 500 }), y: fc.integer({ min: -100, max: 1_000 }), vx: fc.integer({ min: -3_000, max: 3_000 }) }), arbGeometry])('a dropped circle always lands on an edge inside the band', (drop, g) => {
    const spot = spotOf(drop, g)
    expect({ at: spot.at >= 0 && spot.at <= 1, rules: circleRules(spot, g) }).toEqual({ at: true, rules: { size: [52, 52], edges: true, head: true, foot: true } })
  })
})

function extentOf(style: unknown, g: DockGeometry): readonly [number, number] {
  if (typeof style !== 'object' || style === null) throw new Error('expected a style object')
  const box = new Map(Object.entries(style))
  const maxHeight = Number(box.get('maxHeight'))
  const top = box.get('top')
  const bottom = box.get('bottom')
  if (typeof top === 'number') return [top, top + maxHeight]
  if (typeof bottom === 'number') return [g.height - bottom - maxHeight, g.height - bottom]
  throw new Error('expected top or bottom')
}

describe('the dock layout', () => {
  const panelOpen = viewOf([...LOGIN_HELD, { type: 'dock_toggled' }])
  const labelShown = viewOf(LOGIN_HELD)

  const arbRoomy = arbGeometry.filter((g) => bandOf(g).bottom > bandOf(g).top)

  function limitsOf(g: DockGeometry): readonly [number, number] {
    return [g.top + DOCK.keyGap, g.height - Math.max(g.bottom, g.keyboard) - DOCK.keyGap]
  }

  function withButtons(count: number, fallback: string | null): DockView {
    const panel = panelOpen.panel
    const first = panel?.buttons[0]
    if (panel === null || first === undefined) throw new Error('expected a panel button')
    return { ...panelOpen, panel: { ...panel, fallback, buttons: Array.from({ length: count }, () => first) } }
  }

  function floorOf(view: DockView, fontScale = 1): number {
    if (view.panel === null) throw new Error('expected a panel')
    return panelFloorOf(view.panel, fontScale)
  }

  test.prop([arbSpot, arbRoomy])('the label stays inside the limits', (spot, g) => {
    const label = dockLayoutOf(labelShown, spot, g).label
    if (label === null) throw new Error('expected a label')
    const [from, to] = extentOf(label, g)
    const [top, bottom] = limitsOf(g)
    expect(from >= top && to <= bottom).toBe(true)
  })

  it('with the keyboard up on 390 by 844, a held login panel holds its five buttons, its chrome and its title inside the limits (M4, PS-D2)', () => {
    const g = PHONES[1]!
    const panel = dockLayoutOf(panelOpen, DEFAULT_SPOT, g).panel
    const [from, to] = extentOf(panel, g)
    expect({ buttons: panelOpen.panel?.buttons.length, floor: floorOf(panelOpen), limits: limitsOf(g), box: [from, to], holds: to - from >= floorOf(panelOpen) }).toEqual({ buttons: 5, floor: 308, limits: [59, 496], box: [59, 496], holds: true })
  })

  it('while paying, the panel box holds the chrome, the title, the two pinned lines of the UPI fallback and the three payment buttons at every spot, with the keyboard at 0, 291 and 336 pt, on 390 by 844 and 375 by 667, and Back to chat comes last, so only a 336 pt keyboard on 375 by 667 can push it out of the box (m1, N22-D9, PS-D2)', () => {
    const paying = viewOf([...PAYING, { type: 'dock_toggled' }])
    const answers = 2 * 2 + 2 * 16 + 12 + 28 + (12 + 2 * 24) + (3 * 40 + 2 * 8)
    const full = answers + 40 + 8
    const spots = (['left', 'right'] as const).flatMap((side) => Array.from({ length: 11 }, (_, step): DockSpot => ({ side, at: step / 10 })))
    const missesOf = (room: number) =>
      [PHONES[0]!, PHONES[2]!].flatMap((phone) =>
        [0, 291, 336].flatMap((keyboard) =>
          spots.flatMap((spot) => {
            const g = { ...phone, keyboard }
            const [from, to] = extentOf(dockLayoutOf(paying, spot, g).panel, g)
            const [top, bottom] = limitsOf(g)
            return from >= top && to <= bottom && to - from >= room ? [] : [`${g.width}x${g.height} keyboard ${keyboard}`]
          }),
        ),
      )
    expect({ fallback: paying.panel?.fallback, floor: floorOf(paying), last: paying.panel?.buttons.at(-1)?.action.kind, answers: missesOf(answers), full: [...new Set(missesOf(full))] }).toEqual({
      fallback: UPI_FALLBACK,
      floor: full,
      last: 'tuck',
      answers: [],
      full: ['375x667 keyboard 336'],
    })
  })

  it('with larger text the paying panel floor grows with the font scale, so near the side threshold on 375 by 667 the panel takes the side or the span that holds the scaled fallback and footer (m3)', () => {
    const paying = viewOf([...PAYING, { type: 'dock_toggled' }])
    const phone = PHONES[2]!
    const spots = (['left', 'right'] as const).flatMap((side) => Array.from({ length: 21 }, (_, step): DockSpot => ({ side, at: step / 20 })))
    const misses = [1.35, 1.65].flatMap((fontScale) =>
      spots.flatMap((spot) => {
        const g = { ...phone, fontScale }
        const floor = floorOf(paying, fontScale)
        const [top, bottom] = limitsOf(g)
        if (bottom - top < floor) return []
        const [from, to] = extentOf(dockLayoutOf(paying, spot, g).panel, g)
        return from >= top && to <= bottom && to - from >= floor ? [] : [`${fontScale} ${spot.side} ${spot.at}: ${to - from} < ${floor}`]
      }),
    )
    expect({ grows: floorOf(paying, 1.35) > floorOf(paying, 1) && floorOf(paying, 1.65) > floorOf(paying, 1.35), misses }).toEqual({ grows: true, misses: [] })
  })

  test.prop([arbSpot, arbGeometry, fc.integer({ min: 1, max: 6 }), fc.constantFrom(null, UPI_FALLBACK)])(
    'the panel box holds the footer, the chrome, the title and a pinned fallback inside the limits whenever the limits can (M4, m1)',
    (spot, g, buttons, fallback) => {
      const view = withButtons(buttons, fallback)
      const [top, bottom] = limitsOf(g)
      fc.pre(bottom - top >= floorOf(view, g.fontScale))
      const [from, to] = extentOf(dockLayoutOf(view, spot, g).panel, g)
      expect({ inside: from >= top && to <= bottom, holds: to - from >= floorOf(view, g.fontScale) }).toEqual({ inside: true, holds: true })
    },
  )

  it('the scrim shows only with the panel open outside Watch: in a take-over, while paying and on the chat route while a held ask resumes, so Watch never takes the iOS 26 back swipe (N22-R54, N7)', () => {
    const docks = {
      watch: shown(stateAfter(WATCHING)),
      take_over: shown(stateAfter(LOGIN_HELD)),
      paying: shown(stateAfter(PAYING)),
      chat: shown(stateAfter([...LOGIN_HELD, { type: 'route_blurred', chatId: CHAT }, { type: 'choose', key: LOGIN, choice: 'resume' }])),
    }
    const scrims = (dock: DockShown) => [dock.presentation, ...[null, { openedAt: T }].map((panel) => dockViewOf({ ...dock, panel }, NO_SWAPS, HERE, T + 1_000).scrim)]
    expect(Object.fromEntries(Object.entries(docks).map(([name, dock]) => [name, scrims(dock)]))).toEqual({
      watch: ['watch', false, false],
      take_over: ['take_over', false, true],
      paying: ['paying', false, true],
      chat: ['hidden', false, true],
    })
  })

  it('the label sits beside the circle toward the middle and grows toward the larger room, and the panel aligns with the circle side', () => {
    const g = PHONES[0]!
    const at = (spot: DockSpot) => [dockLayoutOf(labelShown, spot, g).label, dockLayoutOf(panelOpen, spot, g).panel]
    expect({ right: at(DEFAULT_SPOT), left: at({ side: 'left', at: 0.3 }) }).toEqual({
      right: [
        { position: 'absolute', right: 80, maxWidth: 290, top: 310, maxHeight: 488 },
        { position: 'absolute', right: 20, width: 350, top: 370, maxHeight: 428 },
      ],
      left: [
        { position: 'absolute', left: 80, maxWidth: 290, top: 310, maxHeight: 488 },
        { position: 'absolute', left: 20, width: 350, top: 370, maxHeight: 428 },
      ],
    })
  })
})

interface RecordingPan extends DockPanBuilder<RecordingPan> {
  readonly config: Map<string, unknown>
  readonly handlers: Map<string, (event: DockPanEvent, success: boolean) => void>
}

function recordingPan(): RecordingPan {
  const config = new Map<string, unknown>()
  const handlers = new Map<string, (event: DockPanEvent, success: boolean) => void>()
  const pan: RecordingPan = {
    config,
    handlers,
    runOnJS: (value) => {
      config.set('runOnJS', value)
      return pan
    },
    minDistance: (value) => {
      config.set('minDistance', value)
      return pan
    },
    onStart: (callback) => {
      handlers.set('start', () => callback(null))
      return pan
    },
    onUpdate: (callback) => {
      handlers.set('update', (event) => callback(event))
      return pan
    },
    onEnd: (callback) => {
      handlers.set('end', callback)
      return pan
    },
    onFinalize: (callback) => {
      handlers.set('finalize', callback)
      return pan
    },
  }
  return pan
}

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

describe('the circle gestures (CC-D6)', () => {
  it('the pan starts at 10 pt and the tap fails at 10 pt, so a short move is a tap and a longer move is a drag', () => {
    const pan = dockPanOf(recordingPan(), { start: () => undefined, move: () => undefined, drop: () => undefined, finish: () => undefined })
    const tap = dockTapOf(recordingTap(), () => undefined)
    expect({ pan: Object.fromEntries(pan.config), tap: Object.fromEntries(tap.config) }).toEqual({
      pan: { runOnJS: true, minDistance: 10 },
      tap: { runOnJS: true, enabled: true, maxDistance: 10, maxDuration: 60_000 },
    })
  })

  it('the pan reports the start, each move, the drop with the fling speed and the finish, and the tap toggles only at the end of a tap that succeeds', () => {
    const seen: string[] = []
    const pan = dockPanOf(recordingPan(), {
      start: () => seen.push('start'),
      move: (dx, dy) => seen.push(`move ${dx} ${dy}`),
      drop: (dx, dy, vx) => seen.push(`drop ${dx} ${dy} ${vx}`),
      finish: () => seen.push('finish'),
    })
    const event: DockPanEvent = { translationX: -40, translationY: 12, velocityX: -900 }
    pan.handlers.get('start')?.(event, true)
    pan.handlers.get('update')?.(event, true)
    pan.handlers.get('end')?.(event, false)
    pan.handlers.get('finalize')?.(event, false)
    const tap = dockTapOf(recordingTap(), () => seen.push('toggle'))
    for (const end of tap.ends) {
      end(null, false)
      end(null, true)
    }
    expect(seen).toEqual(['start', 'move -40 12', 'drop -40 12 -900', 'finish', 'toggle'])
  })

  it('a pan that the system cancels before it starts still finishes, so a cancelled drag never hides the label for good', () => {
    const seen: string[] = []
    const pan = dockPanOf(recordingPan(), { start: () => seen.push('start'), move: () => seen.push('move'), drop: () => seen.push('drop'), finish: () => seen.push('finish') })
    pan.handlers.get('finalize')?.({ translationX: 0, translationY: 0, velocityX: 0 }, false)
    expect(seen).toEqual(['finish'])
  })
})

describe('the dock actions and the return bar', () => {
  it('each dock action maps to one UI action, and Back to chat maps to none, because the route owns it', () => {
    expect([
      uiActionOf({ kind: 'choose', key: LOGIN, choice: 'resume' }),
      uiActionOf({ kind: 'free_resume' }),
      uiActionOf({ kind: 'keep_control', key: LOGIN }),
      uiActionOf({ kind: 'take_over' }),
      uiActionOf({ kind: 'back' }),
    ]).toEqual([{ type: 'choose', key: LOGIN, choice: 'resume' }, { type: 'free_resume' }, { type: 'keep_control', key: LOGIN }, { type: 'free_take_over' }, null])
  })

  function barOf(view: ReturnView) {
    return { mark: view.mark, line: view.line, sub: view.sub, buttons: view.buttons.map((button) => [button.label, button.action.kind, button.tone, button.disabled]) }
  }

  function settledBar(target: ReturnTarget): ReturnView {
    return returnViewOf(target, { key: returnSlotOf(target), settleAt: null }, T)
  }

  it('the return bar shows the status and the newest step, that you hold the page, or that the agent needs you, and it offers Show the page, and Answer only for a minimised ask (PS-D5, PS-D8)', () => {
    expect([
      barOf(settledBar({ chatId: CHAT, wait: { kind: 'agent' }, status: 'running', step: 'Added to cart', elsewhere: false })),
      barOf(settledBar({ chatId: CHAT, wait: { kind: 'held' }, status: 'needs_user', step: null, elsewhere: false })),
      barOf(settledBar({ chatId: CHAT, wait: { kind: 'asking' }, status: 'needs_user', step: null, elsewhere: false })),
      barOf(settledBar({ chatId: CHAT, wait: { kind: 'minimised', key: PAY }, status: 'at_payment', step: 'Opened checkout', elsewhere: true })),
    ]).toEqual([
      { mark: 'agent', line: 'The agent works in the store.', sub: 'Added to cart', buttons: [['Show the page', 'show', 'secondary', false]] },
      { mark: 'you', line: 'You hold the page.', sub: null, buttons: [['Show the page', 'show', 'secondary', false]] },
      { mark: 'needs_you', line: 'The agent needs you.', sub: null, buttons: [['Show the page', 'show', 'secondary', false]] },
      {
        mark: 'needs_you',
        line: 'The agent needs you.',
        sub: 'The task is in another chat.',
        buttons: [
          ['Show the page', 'show', 'secondary', false],
          ['Answer', 'answer', 'primary', false],
        ],
      },
    ])
  })

  it('Show the page sends page_shown for the bar chat, and Answer sends ask_restored for the minimised ask', () => {
    expect([returnActionOf({ kind: 'show', chatId: CHAT }), returnActionOf({ kind: 'answer', key: PAY })]).toEqual([
      { type: 'page_shown', chatId: CHAT },
      { type: 'ask_restored', key: PAY },
    ])
  })

  it('a bar that appears, or whose wait changes, keeps every button off at 299 ms and on at 300 ms, and the same slot keeps the same swap (PS-D11)', () => {
    const running: ReturnTarget = { chatId: CHAT, wait: { kind: 'agent' }, status: 'running', step: null, elsewhere: false }
    const minimised: ReturnTarget = { ...running, wait: { kind: 'minimised', key: PAY } }
    const appeared = returnSwapOf(NO_RETURN_SWAP, returnSlotOf(running), T)
    const changed = returnSwapOf(appeared, returnSlotOf(minimised), T + 1_000)
    const off = (target: ReturnTarget, swap: ReturnSwap, now: number) => returnViewOf(target, swap, now).buttons.map((button) => button.disabled)
    expect({
      appeared: [off(running, appeared, T + 299), off(running, appeared, T + 300)],
      changed: [off(minimised, changed, T + 1_299), off(minimised, changed, T + 1_300)],
      same: returnSwapOf(changed, returnSlotOf(minimised), T + 5_000) === changed,
      stale: off(minimised, appeared, T + 5_000),
      wake: [returnWakeIn(changed, T + 1_100), returnWakeIn(changed, T + 1_300)],
    }).toEqual({
      appeared: [[true], [false]],
      changed: [
        [true, true],
        [false, false],
      ],
      same: true,
      stale: [true, true],
      wake: [200, null],
    })
  })
})
