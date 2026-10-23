import { describe, expect, it } from 'vitest'
import type { HandoffKind, TaskStatus } from '../../agent/agent-contracts'
import type { ChoreFactsRead, ChoreRead, ModeReply } from '../../agent/browser/agentBrowser'
import type { ChoreFacts } from '../../agent/runtime/chore-facts'
import { rigTask, rigUuid } from '../../agent/client/testing/client-rig'
import { HANDOFF_SEEDS } from '../../agent/client/testing/control-seeds'
import {
  CHORE_RULES,
  askKey,
  bannerOf,
  choreGuardOf,
  choreWakeAtOf,
  countdownSeconds,
  dockOf,
  handBackOf,
  handBackWakeIn,
  initialState,
  reduceAgentUi,
  type AgentUiEffect,
  type AgentUiState,
  type HandBackView,
  type SystemEvent,
  type UiAction,
} from './agent-ui-model'
import { NO_SWAPS, dockViewOf } from './agent-ui-dock'
import { handBackTextOf } from './agent-ui-view'

const CHAT = 'chat-a'
const AT = 1_760_000_000_000
const KEY = askKey(CHAT, 'toolu_handoff')
const OTHER_KEY = askKey(CHAT, 'toolu_other')

const NO_FACTS: ChoreFacts = { login_wall: false, otp_prompt: false, challenge: false, location_prompt: false, login_stage: false, payment_stage: false, modal_open: false }

function facts(set: Partial<ChoreFacts> = {}, presence: Partial<Omit<ChoreFactsRead, 'kind' | 'facts'>> = {}): ChoreFactsRead {
  return { kind: 'read', facts: { ...NO_FACTS, ...set }, idleMs: 6_000, active: true, keyboard: false, loading: false, ...presence }
}

function user(gen: number): ModeReply {
  return { kind: 'mode', mode: 'user', gen }
}

function agent(gen: number): ModeReply {
  return { kind: 'mode', mode: 'agent', gen }
}

interface Driver {
  readonly state: AgentUiState
  send(event: UiAction | SystemEvent, offset?: number): readonly AgentUiEffect[]
  read(read: ChoreRead, offset: number): readonly AgentUiEffect[]
  effects(): readonly AgentUiEffect[]
  answers(): readonly Extract<AgentUiEffect, { readonly type: 'answer' }>['answer'][]
  modeSeq(): number
  gen(): number
}

function driver(start: AgentUiState): Driver {
  let state = start
  let last: readonly AgentUiEffect[] = []
  const all: AgentUiEffect[] = []
  const send = (event: UiAction | SystemEvent, offset = 0): readonly AgentUiEffect[] => {
    const reduced = reduceAgentUi(state, { ...event, at: AT + offset })
    state = reduced.state
    last = reduced.effects
    all.push(...reduced.effects)
    return reduced.effects
  }
  return {
    get state() {
      return state
    },
    send,
    read: (read, offset) => {
      const [effect, ...rest] = send({ type: 'clock' }, offset)
      if (effect?.type !== 'read_chore' || rest.length > 0) throw new Error(`the clock at ${offset} issued no single read: ${JSON.stringify([effect, ...rest])}`)
      return send({ type: 'chore_read', seq: effect.seq, read }, offset)
    },
    effects: () => last,
    answers: () => all.flatMap((effect) => (effect.type === 'answer' ? [effect.answer] : [])),
    modeSeq: () => state.modeSeq,
    gen: () => state.modeGen,
  }
}

function taskOf(status: TaskStatus) {
  return rigTask({ executorId: rigUuid(1), connectionId: rigUuid(2), status })
}

function held(kind: Exclude<HandoffKind, 'approval'>, status: TaskStatus = 'needs_user'): AgentUiState {
  const d = driver(initialState(true))
  d.send({ type: 'chats_known', chatIds: [CHAT], activeChatId: CHAT })
  d.send({ type: 'snapshot', agent: 'running', chats: [{ chatId: CHAT, task: taskOf(status), step: null }] })
  d.send({ type: 'ask_opened', request: { tool: 'request_handoff', chatId: CHAT, toolUseId: 'toolu_handoff', recovered: false, input: HANDOFF_SEEDS[kind] } })
  d.send({ type: 'choose', key: KEY, choice: 'take_over' })
  d.send({ type: 'mode_replied', seq: d.state.modeSeq, reply: user(1) })
  return d.state
}

function heldLogin(): AgentUiState {
  return held('login')
}

function settledLogin(): Driver {
  const d = driver(heldLogin())
  d.read(facts({ login_wall: true }), 1_000)
  d.read(facts({}, { idleMs: 3_000 }), 2_000)
  return d
}

function autoResumed(): Driver {
  const d = settledLogin()
  d.read(facts({}, { idleMs: 6_000 }), 5_100)
  return d
}

function resumeEffects(effects: readonly AgentUiEffect[]): readonly AgentUiEffect[] {
  return effects.filter((effect) => effect.type === 'resume')
}

describe('H: the hand-back rows', () => {
  it('a login returns by itself: a witness, 3 s of clear reads and 2.5 s of idle open the ask-owned resume with quietMs, and its agent reply answers resolved', () => {
    const d = driver(heldLogin())
    d.read(facts({ login_wall: true }), 1_000)
    d.read(facts({}, { idleMs: 3_000 }), 2_000)
    d.read(facts({}, { idleMs: 6_000 }), 5_100)
    expect(d.effects()).toEqual([{ type: 'resume', seq: d.modeSeq(), quietMs: 2_500 }])
    expect(d.state.modeCall).toEqual({ seq: d.modeSeq(), call: 'resume', owner: { kind: 'ask', key: KEY, chatId: CHAT, choice: 'resume' } })
    expect(d.state.chore?.step).toEqual({ kind: 'returning', seq: d.modeSeq() })
    d.send({ type: 'mode_replied', seq: d.modeSeq(), reply: agent(d.gen() + 1) }, 5_120)
    expect(d.answers()).toEqual([{ tool: 'request_handoff', outcome: 'resolved', user_ms: 5_120 }])
    expect([d.state.asks, d.state.chore]).toEqual([[], null])
  })

  it('CHORE_RULES holds the rule table of the spec: login, otp, captcha and location have blocks, identity_check, cart_cta and stuck wait for a tap', () => {
    expect(CHORE_RULES).toEqual({
      login: { blocks: ['login_wall', 'otp_prompt', 'login_stage', 'modal_open'] },
      otp: { blocks: ['otp_prompt', 'modal_open'] },
      captcha: { blocks: ['challenge'] },
      location: { blocks: ['location_prompt'] },
      identity_check: null,
      cart_cta: null,
      stuck: null,
    })
  })

  it.each(['identity_check', 'cart_cta', 'stuck'] as const)('a held %s ask opens no watch and reads nothing on the clock', (kind) => {
    const d = driver(held(kind))
    expect(d.state.asks[0]?.phase).toBe('taken_over')
    expect([d.state.chore, d.send({ type: 'clock' }, 5_000), choreWakeAtOf(d.state)]).toEqual([null, [], null])
  })

  it('a page that reads clear from the first read never returns, because no read saw the block (witness, HB-D6)', () => {
    const d = driver(heldLogin())
    for (let offset = 1_000; offset <= 12_000; offset += 1_000) expect(resumeEffects(d.read(facts({}, { idleMs: 20_000 }), offset))).toEqual([])
    expect(d.state.chore).toMatchObject({ witnessed: false, step: { kind: 'watching' } })
    expect(handBackOf(d.state, KEY)).toEqual({ kind: 'watching' })
  })

  it('a login dialog that shows only a spinner between the phone step and the OTP step never returns, and the return comes once the dialog stays closed for 3 s with an idle of 2.5 s', () => {
    const d = driver(heldLogin())
    d.read(facts({ login_wall: true, modal_open: true }), 1_000)
    for (let offset = 2_000; offset <= 12_000; offset += 1_000) expect(resumeEffects(d.read(facts({ modal_open: true }, { idleMs: 20_000 }), offset))).toEqual([])
    expect([d.state.chore?.step, handBackOf(d.state, KEY)]).toEqual([{ kind: 'watching' }, { kind: 'watching' }])
    for (const offset of [13_000, 14_000, 15_000]) expect(resumeEffects(d.read(facts({}, { idleMs: 2_500 }), offset))).toEqual([])
    expect(d.state.chore?.step).toEqual({ kind: 'settling', doneSince: AT + 13_000 })
    expect(resumeEffects(d.read(facts({}, { idleMs: 2_500 }), 16_000))).toEqual([{ type: 'resume', seq: d.modeSeq(), quietMs: 2_500 }])
  })

  it.each<[Exclude<HandoffKind, 'approval'>, Partial<ChoreFacts>, Partial<ChoreFacts>]>([
    ['otp', { otp_prompt: true }, { login_wall: true, login_stage: true, challenge: true }],
    ['captcha', { challenge: true }, { login_wall: true, otp_prompt: true, location_prompt: true, modal_open: true }],
    ['location', { location_prompt: true }, { login_wall: true, challenge: true, modal_open: true }],
  ])('%s watches only its own block: other facts do not witness and do not block', (kind, block, others) => {
    const d = driver(held(kind))
    d.read(facts(others), 1_000)
    expect(d.state.chore?.witnessed).toBe(false)
    d.read(facts(block), 2_000)
    d.read(facts(others), 3_000)
    d.read(facts(others), 6_000)
    expect(resumeEffects(d.effects())).toEqual([{ type: 'resume', seq: d.modeSeq(), quietMs: 2_500 }])
  })

  it('the return waits for 3 s of clear reads: 2999 ms after the first clear read is too early, 3000 ms returns', () => {
    const early = settledLogin()
    early.read(facts(), 4_999)
    expect([resumeEffects(early.effects()), early.state.chore?.step]).toEqual([[], { kind: 'settling', doneSince: AT + 2_000 }])
    const due = settledLogin()
    expect(resumeEffects(due.read(facts(), 5_000))).toEqual([{ type: 'resume', seq: due.modeSeq(), quietMs: 2_500 }])
  })

  it('the return waits for an idle of 2.5 s on the newest read: 2499 ms keeps the countdown, 2500 ms returns', () => {
    const busy = settledLogin()
    expect([resumeEffects(busy.read(facts({}, { idleMs: 2_499 }), 6_000)), busy.state.chore?.step]).toEqual([[], { kind: 'settling', doneSince: AT + 2_000 }])
    expect(resumeEffects(busy.read(facts({}, { idleMs: 2_500 }), 7_000))).toEqual([{ type: 'resume', seq: busy.modeSeq(), quietMs: 2_500 }])
  })

  it('a block that comes back, a loading page and a failed read each restart the settle', () => {
    for (const read of [facts({ otp_prompt: true }), facts({}, { loading: true }), { kind: 'failed' as const }, { kind: 'no_view' as const }]) {
      const d = settledLogin()
      d.read(read, 3_000)
      expect(d.state.chore?.step).toEqual({ kind: 'watching' })
      d.read(facts(), 5_100)
      expect([resumeEffects(d.effects()), d.state.chore?.step]).toEqual([[], { kind: 'settling', doneSince: AT + 5_100 }])
    }
  })

  it('a failed chore read while settling goes back to watching and never returns control, so a held page dialog never hands the page back', () => {
    const d = settledLogin()
    expect(d.state.chore?.step).toEqual({ kind: 'settling', doneSince: AT + 2_000 })
    for (let offset = 3_000; offset <= 30_000; offset += 1_000) {
      expect(resumeEffects(d.read({ kind: 'failed' }, offset))).toEqual([])
      expect(d.state.chore?.step).toEqual({ kind: 'watching' })
    }
  })

  it.each<[string, ChoreFactsRead]>([
    ['keyboard', facts({}, { keyboard: true, idleMs: 7_999 })],
    ['away', facts({}, { active: false })],
    ['payment', facts({ payment_stage: true })],
  ])('the %s guard moves settling back to watching and stops the return, and the watch goes on', (guard, read) => {
    const d = settledLogin()
    d.read(read, 5_100)
    expect([resumeEffects(d.effects()), d.state.chore?.step, choreGuardOf(d.state.chore ?? fail(), d.state)]).toEqual([[], { kind: 'watching' }, guard])
    d.read(facts(), 6_100)
    d.read(facts(), 9_100)
    expect(resumeEffects(d.effects())).toEqual([{ type: 'resume', seq: d.modeSeq(), quietMs: 2_500 }])
  })

  it('an open control panel holds the return: no countdown and no automatic resume while it is open, and its close starts the settle again (M7)', () => {
    const d = settledLogin()
    d.send({ type: 'dock_toggled' }, 2_500)
    const open = { resumes: resumeEffects(d.read(facts(), 5_100)), step: d.state.chore?.step, guard: choreGuardOf(d.state.chore ?? fail(), d.state), view: handBackOf(d.state, KEY) }
    const held = resumeEffects(d.read(facts(), 9_100))
    d.send({ type: 'dock_closed' }, 9_200)
    d.read(facts(), 10_100)
    const closed = { step: d.state.chore?.step, guard: choreGuardOf(d.state.chore ?? fail(), d.state) }
    expect({ open, held, closed, early: resumeEffects(d.read(facts(), 12_100)), due: resumeEffects(d.read(facts(), 13_100)) }).toEqual({
      open: { resumes: [], step: { kind: 'watching' }, guard: 'panel', view: { kind: 'watching' } },
      held: [],
      closed: { step: { kind: 'settling', doneSince: AT + 10_100 }, guard: null },
      early: [],
      due: [{ type: 'resume', seq: d.modeSeq(), quietMs: 2_500 }],
    })
  })

  it('a panel that opens during the countdown shows the watching line at once and stops the return, also when it closes again before the next read (n2)', () => {
    const row = (state: AgentUiState, now: number) => {
      const dock = dockOf(state)
      return dock.kind === 'dock' ? dockViewOf(dock, NO_SWAPS, null, now).panel?.handBack?.line : 'no dock'
    }
    const open = settledLogin()
    const before = handBackOf(open.state, KEY)
    open.send({ type: 'dock_toggled' }, 2_500)
    const opened = { view: handBackOf(open.state, KEY), row: row(open.state, AT + 2_500), resumes: resumeEffects(open.read(facts(), 5_100)), step: open.state.chore?.step }
    const brief = settledLogin()
    brief.send({ type: 'dock_toggled' }, 2_500)
    brief.send({ type: 'dock_closed' }, 2_800)
    const closed = { view: handBackOf(brief.state, KEY), resumes: resumeEffects(brief.read(facts(), 5_100)), step: brief.state.chore?.step }
    expect({ before, opened, closed }).toEqual({
      before: { kind: 'countdown', endsAt: AT + 5_000 },
      opened: { view: { kind: 'watching' }, row: null, resumes: [], step: { kind: 'watching' } },
      closed: { view: { kind: 'watching' }, resumes: [], step: { kind: 'settling', doneSince: AT + 5_100 } },
    })
  })

  it.each([8_000, 9_000, 60_000])('a keyboard that is up blocks the return at an idle of %i ms, as the native quiet check does, so no resume goes out that the native must refuse', (idleMs) => {
    const d = settledLogin()
    for (let offset = 5_100; offset <= 12_100; offset += 1_000) expect(resumeEffects(d.read(facts({}, { keyboard: true, idleMs: idleMs + offset }), offset))).toEqual([])
    expect([d.state.chore?.step, d.state.modeCall, choreGuardOf(d.state.chore ?? fail(), d.state)]).toEqual([{ kind: 'watching' }, null, 'keyboard'])
  })

  it.each<TaskStatus>(['at_payment', 'user_paying'])('the task status %s of the ask chat blocks the return', (status) => {
    const d = driver(held('login', status))
    d.read(facts({ login_wall: true }), 1_000)
    d.read(facts(), 2_000)
    d.read(facts(), 6_000)
    expect([resumeEffects(d.effects()), d.state.chore?.step]).toEqual([[], { kind: 'watching' }])
  })

  it('Keep control stops the reads and the return until the ask ends, and Resume still answers resolved', () => {
    const d = settledLogin()
    expect(d.send({ type: 'keep_control', key: OTHER_KEY }, 2_500)).toEqual([])
    expect(d.state.chore?.step.kind).toBe('settling')
    d.send({ type: 'keep_control', key: KEY }, 2_500)
    expect([d.state.chore?.step, handBackOf(d.state, KEY), choreWakeAtOf(d.state), d.send({ type: 'clock' }, 9_000)]).toEqual([{ kind: 'kept' }, { kind: 'kept' }, null, []])
    expect(d.send({ type: 'choose', key: KEY, choice: 'resume' }, 9_000)).toEqual([{ type: 'resume', seq: d.modeSeq() }])
    d.send({ type: 'mode_replied', seq: d.modeSeq(), reply: agent(2) }, 9_100)
    expect(d.answers()).toEqual([{ tool: 'request_handoff', outcome: 'resolved', user_ms: 9_100 }])
  })

  it('a read that is in flight when the user keeps control changes no step', () => {
    const d = settledLogin()
    const [read] = d.send({ type: 'clock' }, 3_000)
    d.send({ type: 'keep_control', key: KEY }, 3_010)
    d.send({ type: 'chore_read', seq: read?.type === 'read_chore' ? read.seq : -1, read: facts() }, 6_000)
    expect([d.state.chore?.step, d.state.chore?.reading, d.state.modeCall]).toEqual([{ kind: 'kept' }, null, null])
  })

  it('a refused automatic resume (the quiet check replies user) goes back to watching with no notice, and a new clear stretch returns again', () => {
    const d = autoResumed()
    const seq = d.modeSeq()
    expect(d.send({ type: 'keep_control', key: KEY }, 5_110)).toEqual([])
    d.send({ type: 'mode_replied', seq, reply: user(1) }, 5_120)
    expect([d.state.asks[0]?.phase, d.state.asks[0]?.notice, d.state.chore?.step, d.answers()]).toEqual(['taken_over', null, { kind: 'watching' }, []])
    expect(d.send({ type: 'clock' }, 5_900)).toEqual([])
    d.read(facts(), 6_100)
    d.read(facts(), 9_100)
    expect(resumeEffects(d.effects())).toEqual([{ type: 'resume', seq: seq + 1, quietMs: 2_500 }])
  })

  it('a touch after the automatic resume wins: the resume replies agent, the newer user event keeps the page with the user, and no notice shows', () => {
    const d = autoResumed()
    const seq = d.modeSeq()
    d.send({ type: 'mode_changed', mode: 'user', gen: 3 }, 5_110)
    d.send({ type: 'mode_replied', seq, reply: agent(2) }, 5_120)
    expect([d.state.asks[0]?.phase, d.state.asks[0]?.notice, d.state.chore?.step, d.answers(), d.state.control.mode]).toEqual(['taken_over', null, { kind: 'watching' }, [], 'user'])
  })

  it.each<ModeReply>([{ kind: 'no_view' }, { kind: 'failed' }])('a %j reply to the automatic resume spends the hold: the notice shows, no read and no second automatic resume follow, and Resume still works', (reply) => {
    const d = autoResumed()
    d.send({ type: 'mode_replied', seq: d.modeSeq(), reply }, 5_120)
    expect([d.state.asks[0]?.notice, d.state.chore?.step, handBackOf(d.state, KEY), choreWakeAtOf(d.state), d.send({ type: 'clock' }, 9_000)]).toEqual([
      'browser_not_ready',
      { kind: 'spent' },
      { kind: 'spent' },
      null,
      [],
    ])
    expect(d.send({ type: 'choose', key: KEY, choice: 'resume' }, 9_000)).toEqual([{ type: 'resume', seq: d.modeSeq() }])
  })

  it('a read that would return while the Resume call of the user runs opens nothing and leaves that call to the tap, so its refusal still shows the notice', () => {
    const d = settledLogin()
    const [read] = d.send({ type: 'clock' }, 3_000)
    expect(d.send({ type: 'choose', key: KEY, choice: 'resume' }, 3_100)).toEqual([{ type: 'resume', seq: 2 }])
    expect(d.send({ type: 'chore_read', seq: read?.type === 'read_chore' ? read.seq : -1, read: facts() }, 5_000)).toEqual([])
    expect([d.state.modeCall?.seq, d.state.chore?.step]).toEqual([2, { kind: 'settling', doneSince: AT + 2_000 }])
    d.send({ type: 'mode_replied', seq: 2, reply: user(1) }, 5_100)
    expect([d.state.asks[0]?.notice, d.state.chore?.step]).toEqual(['browser_not_ready', { kind: 'settling', doneSince: AT + 2_000 }])
    expect(resumeEffects(d.read(facts(), 6_100))).toEqual([{ type: 'resume', seq: 3, quietMs: 2_500 }])
  })

  it('a chore_read with another seq, or with no watch, changes nothing', () => {
    const d = driver(heldLogin())
    const [read] = d.send({ type: 'clock' }, 1_000)
    const before = d.state
    d.send({ type: 'chore_read', seq: 99, read: facts({ login_wall: true }) }, 1_010)
    expect(d.state).toBe(before)
    const empty = driver(initialState(true))
    const idle = empty.state
    empty.send({ type: 'chore_read', seq: 1, read: facts() })
    expect([read, empty.state]).toEqual([{ type: 'read_chore', seq: 1 }, idle])
  })

  it('reads come on the clock 1 s after the last read, one at a time, and never while a mode call runs', () => {
    const d = driver(heldLogin())
    expect([choreWakeAtOf(d.state), d.send({ type: 'clock' }, 999)]).toEqual([AT + 1_000, []])
    expect(d.send({ type: 'snapshot', agent: 'running', chats: [] }, 5_000)).toEqual([])
    expect(d.send({ type: 'clock' }, 1_000)).toEqual([{ type: 'read_chore', seq: 1 }])
    expect([choreWakeAtOf(d.state), d.send({ type: 'clock' }, 4_000)]).toEqual([null, []])
    d.send({ type: 'chore_read', seq: 1, read: facts({ login_wall: true }) }, 1_050)
    expect(choreWakeAtOf(d.state)).toBe(AT + 2_050)
    d.send({ type: 'choose', key: KEY, choice: 'resume' }, 2_100)
    expect([choreWakeAtOf(d.state), d.send({ type: 'clock' }, 3_000)]).toEqual([null, []])
    d.send({ type: 'mode_replied', seq: d.modeSeq(), reply: { kind: 'no_view' } }, 3_100)
    expect(d.send({ type: 'clock' }, 3_100)).toEqual([{ type: 'read_chore', seq: 2 }])
  })

  it('the watch ends with the ask, and a new hold opens a new watch that must see the block again', () => {
    const d = settledLogin()
    d.send({ type: 'choose', key: KEY, choice: 'cannot' }, 2_500)
    expect([d.state.chore, d.answers(), d.state.modeCall?.owner]).toEqual([null, [{ tool: 'request_handoff', outcome: 'declined', user_ms: 2_500 }], { kind: 'handback' }])
    d.send({ type: 'mode_replied', seq: d.modeSeq(), reply: agent(2) }, 2_600)
    d.send({ type: 'ask_opened', request: { tool: 'request_handoff', chatId: CHAT, toolUseId: 'toolu_other', recovered: false, input: HANDOFF_SEEDS.otp } }, 3_000)
    d.send({ type: 'mode_changed', mode: 'user', gen: 3 }, 3_000)
    expect(d.state.chore).toEqual({ key: OTHER_KEY, rule: CHORE_RULES.otp, step: { kind: 'watching' }, witnessed: false, reading: null, readAt: AT + 3_000, last: null })
  })

  it('a watch with a read in flight drops the read when the hold ends, so a late reply changes nothing', () => {
    const d = settledLogin()
    d.send({ type: 'clock' }, 3_000)
    d.send({ type: 'mode_changed', mode: 'agent', gen: 2 }, 3_010)
    const after = d.state
    d.send({ type: 'chore_read', seq: 3, read: facts() }, 3_020)
    expect([after.chore, d.state]).toEqual([null, after])
  })
})

describe('H: the hand-back banner', () => {
  it('handBackOf gives watching, a countdown to the end of the settle, kept, returning and spent, and null for another ask', () => {
    const d = driver(heldLogin())
    expect([handBackOf(d.state, KEY), handBackOf(d.state, OTHER_KEY)]).toEqual([{ kind: 'watching' }, null])
    d.read(facts({ login_wall: true }), 1_000)
    d.read(facts({}, { idleMs: 0 }), 2_000)
    expect(handBackOf(d.state, KEY)).toEqual({ kind: 'countdown', endsAt: AT + 5_000 })
    d.read(facts(), 5_000)
    expect([handBackOf(d.state, KEY), bannerOf(d.state)?.kind]).toEqual([{ kind: 'returning' }, 'ask'])
  })

  it('the countdown ends when the idle also ends, so a user who still touches the page after the settle does not see 1 s that never ends', () => {
    const d = settledLogin()
    d.read(facts({}, { idleMs: 500 }), 6_000)
    const view = handBackOf(d.state, KEY)
    expect([d.state.chore?.step, view]).toEqual([{ kind: 'settling', doneSince: AT + 2_000 }, { kind: 'countdown', endsAt: AT + 8_000 }])
    expect(view?.kind === 'countdown' ? countdownSeconds(view.endsAt, AT + 6_000) : null).toBe(2)
  })

  it('the countdown counts whole seconds down to 1 and wakes at the next whole second', () => {
    const endsAt = AT + 3_000
    expect([countdownSeconds(endsAt, AT), countdownSeconds(endsAt, AT + 1), countdownSeconds(endsAt, AT + 2_000), countdownSeconds(endsAt, AT + 2_999), countdownSeconds(endsAt, AT + 9_000)]).toEqual([3, 3, 1, 1, 1])
    expect([handBackWakeIn({ kind: 'countdown', endsAt }, AT), handBackWakeIn({ kind: 'countdown', endsAt }, AT + 250), handBackWakeIn({ kind: 'countdown', endsAt }, endsAt), handBackWakeIn({ kind: 'kept' }, AT), handBackWakeIn(null, AT)]).toEqual([
      1_000,
      750,
      null,
      null,
      null,
    ])
  })

  it('the banner text gives the countdown line and Keep control, the kept line with no Keep control, and nothing while the page goes back', () => {
    expect(handBackTextOf({ kind: 'watching' }, AT)).toEqual({ line: null, keep: 'Keep control' })
    expect(handBackTextOf({ kind: 'countdown', endsAt: AT + 3_000 }, AT + 500)).toEqual({ line: 'The agent continues in 3 s.', keep: 'Keep control' })
    expect(handBackTextOf({ kind: 'kept' }, AT)).toEqual({ line: 'You keep control. Tap Resume when you are done.', keep: null })
    expect([handBackTextOf({ kind: 'returning' }, AT), handBackTextOf({ kind: 'spent' }, AT), handBackTextOf(null, AT)]).toEqual([
      { line: null, keep: null },
      { line: null, keep: null },
      { line: null, keep: null },
    ])
  })
})

function fail(): never {
  throw new Error('the state holds no watch')
}
