import { getEventListeners } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TASK_SETTINGS, parseContract, type TaskSpec } from '../../agent/agent-contracts'
import type { AgentBrowserModeNative } from '../../agent/browser/agentBrowser'
import type { AgentClient, AgentUiPort, ControlRequest, ControlTool, StartOutcome } from '../../agent/client'
import { RIG_CHAT, RIG_START_MS, RIG_TASK, createRig, rigPayload, rigSpec, rigTask, rigUuid, type Rig, type RigLink, type RigProcess } from '../../agent/client/testing/client-rig'
import { APPROVAL_SEEDS, HANDOFF_SEEDS, LISTING_SEEDS, PAYMENT_SEEDS } from '../../agent/client/testing/control-seeds'
import type { ChorePage, EchoOrder } from '../../agent/client/testing/fake-native'
import type { LogEntry } from '../../agent/client/testing/log'
import { STEP_CLICK, stepStatuses } from '../../agent/client/testing/world'
import {
  ANSWER_TABLE,
  askKey,
  bannerOf,
  choicesOf,
  paymentFlagsOf,
  presentationOf,
  startCardOf,
  startKey,
  surfaceOf,
  type AgentUiState,
  type AskFamily,
  type Choice,
  type OpenAsk,
  type Rule,
  type StartCardView,
} from './agent-ui-model'
import { AskAborted, agentUiFor, createAgentUiStore, type AgentUiDeps, type AgentUiStore } from './agent-ui-store'
import type { ConsentStore } from './consent-notice'

function modeOf(state: AgentUiState): AgentUiState['control']['mode'] {
  return state.control.mode
}

function isFree(state: AgentUiState): boolean {
  return state.control.mode === 'user' && state.control.hold?.kind === 'free'
}

const rigs: Rig[] = []
const ECHO_ORDERS: readonly EchoOrder[] = ['before_reply', 'after_reply']
let echo: EchoOrder = 'before_reply'

function track(rig: Rig): Rig {
  rigs.push(rig)
  rig.native.echoOrder(echo)
  return rig
}

function inEachEchoOrder(order: EchoOrder): void {
  beforeEach(() => {
    echo = order
  })
  afterEach(() => {
    echo = 'before_reply'
  })
}

afterEach(() => {
  for (const rig of rigs.splice(0)) rig.dispose()
})

function memoryConsent(granted: boolean): ConsentStore {
  let stored = granted
  return {
    load: async () => stored,
    save: async () => {
      stored = true
    },
  }
}

interface Ui {
  readonly store: AgentUiStore
  readonly opened: string[]
  readonly events: string[]
}

function depsFor(rig: Rig, process: RigProcess, opened: string[], events: string[], overrides: Partial<AgentUiDeps>): AgentUiDeps {
  return {
    agent: process.client,
    native: rig.native.modeFor(process.id),
    consent: memoryConsent(true),
    debug: true,
    now: rig.now,
    openRun: (chatId) => {
      opened.push(chatId)
    },
    backToChat: () => undefined,
    log: (event) => {
      events.push(event)
    },
    ...overrides,
  }
}

function uiFor(rig: Rig, process: RigProcess, overrides: Partial<AgentUiDeps> = {}): Ui {
  const opened: string[] = []
  const events: string[] = []
  return { store: createAgentUiStore(depsFor(rig, process, opened, events, overrides)), opened, events }
}

type Custom = (process: RigProcess) => Partial<AgentUiDeps>

async function wired(rig: Rig, custom: Custom = () => ({})): Promise<Ui & { readonly process: RigProcess; readonly link: RigLink }> {
  const process = rig.process({ ui: false })
  const ui = uiFor(rig, process, custom(process))
  const link = await process.connect()
  if (link === null) throw new Error('the store attached no port')
  await rig.serverStart(process, link)
  ui.store.setChats([RIG_CHAT], RIG_CHAT)
  return { ...ui, process, link }
}

function capturing(client: AgentClient): { readonly agent: AgentClient; readonly ports: AgentUiPort[] } {
  const ports: AgentUiPort[] = []
  const agent: AgentClient = {
    ...client,
    attachUi: (port) => {
      ports.push(port)
      return client.attachUi(port)
    },
  }
  return { agent, ports }
}

function onlyPort(ports: readonly AgentUiPort[]): AgentUiPort {
  const [port] = ports
  if (port === undefined || ports.length !== 1) throw new Error(`the store attached ${ports.length} ports`)
  return port
}

function loginAsk(chatId: string, toolUseId: string): ControlRequest {
  return { tool: 'request_handoff', chatId, toolUseId, recovered: false, input: HANDOFF_SEEDS.login }
}

async function settledAs(promise: Promise<unknown>): Promise<'pending' | 'resolved' | 'aborted' | 'rejected'> {
  const pending = new Promise<'pending'>((resolve) => setImmediate(() => resolve('pending')))
  const settled = promise.then(
    () => 'resolved' as const,
    (error: unknown) => (error instanceof AskAborted ? ('aborted' as const) : ('rejected' as const)),
  )
  return Promise.race([settled, pending])
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined
}

function payloads(rig: Rig, toolUseId: string, key: string): unknown[] {
  return rig.results(toolUseId).map((send) => field(rigPayload(send.text), key))
}

function breakingFrame(): Record<string, unknown> {
  const broken: Record<string, unknown> = {}
  Object.defineProperty(broken, 'type', {
    get() {
      throw new Error('a frame that breaks the parser')
    },
  })
  return broken
}

function controlTrace(store: AgentUiStore): readonly string[] {
  const seen: string[] = []
  const record = (): void => {
    const control = store.getState().control
    const label = control.mode === 'user' ? `user:${control.hold?.kind ?? 'none'}` : control.mode
    if (seen[seen.length - 1] !== label) seen.push(label)
  }
  record()
  store.subscribe(record)
  return seen
}

function nativeOps(rig: Rig, process: number): string[] {
  return rig.log.entries.flatMap((entry) => (entry.kind === 'native' && entry.process === process ? [entry.op] : []))
}

function modeOps(rig: Rig, process: number): string[] {
  return nativeOps(rig, process).filter((op) => op === 'takeOver' || op === 'resume')
}

describe('the store shell (N22-D16, N22-D17, N22-D36, N22-D37, N22-D48)', () => {
  it('the store attaches the port, so the client gives a hello', async () => {
    const rig = track(createRig())
    const process = rig.process({ ui: false })
    const before = await process.client.hello()
    uiFor(rig, process)
    const after = await process.client.hello()
    expect([before, field(after, 'protocol')]).toEqual([null, 1])
    expect(await process.connect()).not.toBeNull()
  })

  it('the store disposes itself when the agent stops: a later page touch starts no hand-back, and the store state stays as it was (B9)', async () => {
    const rig = track(createRig())
    const { store, process } = await created(rig)
    store.viewMounted()
    await rig.heal()
    const before = store.getState()
    await process.client.stop({ forget: false })
    rig.native.touchPage(process.id)
    await rig.heal()
    expect({ ops: modeOps(rig, process.id), same: store.getState() === before, native: rig.native.mode(process.id) }).toEqual({ ops: [], same: true, native: 'user' })
  })

  it('an exact listing gets auto_accepted, and the store holds no ask', async () => {
    const rig = track(createRig())
    const { store } = await wired(rig)
    const id = rig.issue('confirm_listing', LISTING_SEEDS.exact)
    await rig.heal()
    expect(payloads(rig, id, 'decision')).toEqual(['auto_accepted'])
    expect([rig.worker.dispositions(id), store.getState().asks]).toEqual([['accepted'], []])
  })

  it('the port promise rejects with AskAborted when the client aborts', async () => {
    const rig = track(createRig())
    const process = rig.process({ ui: false })
    const { agent, ports } = capturing(process.client)
    const { store } = uiFor(rig, process, { agent })
    const controller = new AbortController()
    const answer = onlyPort(ports).answer(loginAsk(RIG_CHAT, 'tu_abort'), controller.signal)
    const open = store.getState().asks.map((ask) => ask.key)
    controller.abort()
    expect([open, await settledAs(answer), store.getState().asks]).toEqual([[askKey(RIG_CHAT, 'tu_abort')], 'aborted', []])
  })

  it('an ask with an aborted signal rejects at once and opens no ask', async () => {
    const rig = track(createRig())
    const process = rig.process({ ui: false })
    const { agent, ports } = capturing(process.client)
    const { store } = uiFor(rig, process, { agent })
    const controller = new AbortController()
    controller.abort()
    const answer = onlyPort(ports).answer(loginAsk(RIG_CHAT, 'tu_stale'), controller.signal)
    expect([await settledAs(answer), store.getState().asks]).toEqual(['aborted', []])
  })

  it('a final task_state aborts a taken-over login ask: no result frame, the page stays with the user until Close, and Close hands it back (A4)', async () => {
    const rig = track(createRig())
    const { store, process } = await wired(rig)
    const id = rig.issue('request_handoff', HANDOFF_SEEDS.login)
    await rig.heal()
    store.dispatch({ type: 'choose', key: askKey(RIG_CHAT, id), choice: 'take_over' })
    await rig.heal()
    const held = [store.getState().asks.map((ask) => ask.phase), rig.native.mode(process.id)]
    rig.pump(rig.worker.expire(id))
    await rig.heal()
    const stopped = { presentation: presentationOf(store.getState()), banner: bannerOf(store.getState()), native: rig.native.mode(process.id), ops: modeOps(rig, process.id) }
    store.dispatch({ type: 'free_resume' })
    await rig.heal()
    expect(held).toEqual([['taken_over'], 'user'])
    expect(process.client.task(RIG_CHAT)?.status).toBe('expired')
    expect(stopped).toEqual({
      presentation: { kind: 'take_over', chatId: RIG_CHAT, ask: null },
      banner: { kind: 'free', canResume: true, notice: null, stopped: true },
      native: 'user',
      ops: ['takeOver'],
    })
    expect([rig.results(id), store.getState().asks, rig.native.mode(process.id), modeOps(rig, process.id), presentationOf(store.getState()).kind]).toEqual([
      [],
      [],
      'agent',
      ['takeOver', 'resume'],
      'hidden',
    ])
  })

  it('a client halt while the user pays keeps the merchant page, starts no hand-back, and Close only hides the page (A4)', async () => {
    const rig = track(createRig())
    const { store, process, link } = await wired(rig)
    const id = rig.issue('stop_at_payment', PAYMENT_SEEDS.plain)
    await rig.heal()
    choose(store, 'pay')
    await rig.heal()
    const paying = [soleAsk(store).phase, rig.native.mode(process.id)]
    process.receive(link, breakingFrame())
    await rig.heal()
    const halted = { phase: process.client.phase(), agent: store.getState().agent, presentation: presentationOf(store.getState()), native: rig.native.mode(process.id) }
    store.dispatch({ type: 'free_resume' })
    await rig.heal()
    expect(paying).toEqual(['paying', 'user'])
    expect(halted).toEqual({ phase: 'halted', agent: 'halted', presentation: { kind: 'take_over', chatId: RIG_CHAT, ask: null }, native: 'user' })
    expect({ ops: modeOps(rig, process.id), presentation: presentationOf(store.getState()).kind, results: rig.results(id) }).toEqual({ ops: ['takeOver'], presentation: 'hidden', results: [] })
  })

  it('agentUiFor gives one store and one attachUi call for one agent', () => {
    const rig = track(createRig())
    const process = rig.process({ ui: false })
    let attaches = 0
    const agent: AgentClient = {
      ...process.client,
      attachUi: (port) => {
        attaches += 1
        return process.client.attachUi(port)
      },
    }
    const deps = depsFor(rig, process, [], [], { agent })
    const first = agentUiFor(deps)
    const again = agentUiFor({ ...deps, now: () => 0 })
    expect([again === first, attaches]).toEqual([true, 1])
    const other = agentUiFor({ ...deps, agent: { ...agent } })
    expect([other === first, attaches]).toEqual([false, 2])
  })

  it('dispose detaches the port and rejects nothing', async () => {
    const rig = track(createRig())
    const { store, process } = await wired(rig)
    const id = rig.issue('request_handoff', HANDOFF_SEEDS.login)
    await rig.heal()
    const open = store.getState().asks.length
    store.dispose()
    await rig.heal()
    expect([open, rig.results(id), rig.worker.openCalls(), await process.client.hello()]).toEqual([1, [], [id], null])
  })

  it('an ask for a chat outside the known chats still gets its task', async () => {
    const rig = track(createRig())
    const process = rig.process({ ui: false })
    const { agent, ports } = capturing(process.client)
    const { store } = uiFor(rig, process, { agent })
    const link = await process.connect()
    if (link === null) throw new Error('the store attached no port')
    await rig.serverStart(process, link)
    void onlyPort(ports).answer(loginAsk(RIG_CHAT, 'tu_outside'), new AbortController().signal)
    const surface = surfaceOf(store.getState())
    expect([store.getState().knownChats, surface.kind, surface.kind === 'ask' ? surface.task?.task_id : null]).toEqual([[], 'ask', RIG_TASK])
  })

  it('viewMounted reads the mode, and touchPage gives mode user in the state', async () => {
    const rig = track(createRig())
    const { store, process } = await wired(rig)
    const cold = modeOf(store.getState())
    store.viewMounted()
    await rig.settle()
    const read = modeOf(store.getState())
    rig.native.touchPage(process.id)
    await rig.settle()
    const state = store.getState()
    expect([cold, read, modeOf(state), isFree(state), rig.native.mode(process.id)]).toEqual(['unknown', 'agent', 'user', true, 'user'])
  })

  it('a native mode call that throws at once still settles the mode call, so Take over comes back', async () => {
    const rig = track(createRig())
    const throwing = (process: RigProcess): Partial<AgentUiDeps> => {
      const native: AgentBrowserModeNative = {
        ...rig.native.modeFor(process.id),
        takeOver: () => {
          throw new TypeError('takeOver is not a function')
        },
      }
      return { native }
    }
    const { store } = await wired(rig, throwing)
    const id = rig.issue('request_handoff', HANDOFF_SEEDS.login)
    await rig.heal()
    store.dispatch({ type: 'choose', key: askKey(RIG_CHAT, id), choice: 'take_over' })
    await rig.heal()
    const surface = surfaceOf(store.getState())
    expect([store.getState().modeCall, surface.kind === 'ask' ? [surface.ask.phase, surface.ask.notice, surface.choices] : null]).toEqual([
      null,
      ['asking', 'browser_not_ready', ['take_over', 'cannot', 'end']],
    ])
  })

  it('a second waiter of another tool on the same key gets a rejection and a log, not a promise that never settles (A11, C10)', async () => {
    const rig = track(createRig())
    const process = rig.process({ ui: false })
    const { agent, ports } = capturing(process.client)
    const { store, events } = uiFor(rig, process, { agent })
    const port = onlyPort(ports)
    const login = port.answer(loginAsk(RIG_CHAT, 'tu_twice'), new AbortController().signal)
    const payment = port.answer({ tool: 'stop_at_payment', chatId: RIG_CHAT, toolUseId: 'tu_twice', recovered: false, input: PAYMENT_SEEDS.plain }, new AbortController().signal)
    store.dispatch({ type: 'choose', key: askKey(RIG_CHAT, 'tu_twice'), choice: 'cannot' })
    expect({ login: await settledAs(login), payment: await settledAs(payment), events }).toEqual({ login: 'resolved', payment: 'rejected', events: ['agent_ui.answer_wrong_tool'] })
  })

  it('a listener that throws loses no effect and rejects no ask: the answer still goes out, and the error is logged (A11)', async () => {
    const rig = track(createRig())
    const { store, events } = await wired(rig)
    store.subscribe(() => {
      throw new Error('a view broke')
    })
    const id = rig.issue('request_handoff', HANDOFF_SEEDS.login)
    await rig.heal()
    const open = store.getState().asks.length
    choose(store, 'cannot')
    await rig.heal()
    expect({ open, outcome: payloads(rig, id, 'outcome'), listenerLogs: events.filter((event) => event === 'agent_ui.listener_failed').length > 0 }).toEqual({
      open: 1,
      outcome: ['declined'],
      listenerLogs: true,
    })
  })

  it('an answered ask removes its abort listener from the signal (A11)', async () => {
    const rig = track(createRig())
    const process = rig.process({ ui: false })
    const { agent, ports } = capturing(process.client)
    const { store } = uiFor(rig, process, { agent })
    const controller = new AbortController()
    const answer = onlyPort(ports).answer(loginAsk(RIG_CHAT, 'tu_once'), controller.signal)
    const attached = getEventListeners(controller.signal, 'abort').length
    store.dispatch({ type: 'choose', key: askKey(RIG_CHAT, 'tu_once'), choice: 'end' })
    expect({ attached, settled: await settledAs(answer), left: getEventListeners(controller.signal, 'abort').length }).toEqual({ attached: 1, settled: 'resolved', left: 0 })
  })

  it('a start() or cancelStart() that rejects settles the card: unavailable not_ready, or cancel_failed (C10)', async () => {
    const rig = track(createRig())
    const failing = (process: RigProcess): Partial<AgentUiDeps> => ({
      agent: {
        ...process.client,
        start: async () => {
          throw new Error('the SQL read failed')
        },
        cancelStart: async () => {
          throw new Error('the SQL read failed')
        },
      },
    })
    const { store, start, events } = await created(rig, failing)
    store.dispatch({ type: 'start_tapped', chatId: RIG_CHAT, toolUseId: start })
    await rig.heal()
    const afterStart = startCardOf(store.getState(), RIG_CHAT, start, null)
    store.dispatch({ type: 'cancel_tapped', chatId: RIG_CHAT, toolUseId: start })
    await rig.heal()
    const afterCancel = startCardOf(store.getState(), RIG_CHAT, start, null)
    const failureOf = (card: StartCardView) => (card.kind === 'open' ? { busy: card.busy, failure: card.failure } : card.kind)
    expect({ afterStart: failureOf(afterStart), afterCancel: failureOf(afterCancel), failed: events.filter((event) => event === 'agent_ui.effect_failed').length }).toEqual({
      afterStart: { busy: null, failure: { kind: 'unavailable', reason: 'not_ready' } },
      afterCancel: { busy: null, failure: { kind: 'cancel_failed' } },
      failed: 2,
    })
  })

  it('a consent load error counts as no grant and logs the error', async () => {
    const rig = track(createRig())
    const process = rig.process({ ui: false })
    const consent: ConsentStore = {
      load: async () => {
        throw new Error('the keychain is locked')
      },
      save: async () => undefined,
    }
    const { store, events } = uiFor(rig, process, { consent })
    await rig.settle()
    expect([store.getState().consent.grant, events]).toEqual(['absent', ['agent_ui.consent_load_failed']])
  })
})

const PAGE_URL = 'https://blinkit.com/prn/whey/prid/1'
const OTHER_CHAT = '7d3e9a2c-0f4b-4e5d-9c3a-2b8f4e6d0c31'

function soleAsk(store: AgentUiStore): OpenAsk {
  const asks = store.getState().asks
  const [ask] = asks
  if (ask === undefined || asks.length !== 1) throw new Error(`the store holds ${asks.length} asks`)
  return ask
}

function choose(store: AgentUiStore, choice: Choice): void {
  store.dispatch({ type: 'choose', key: soleAsk(store).key, choice })
}

function pages(rig: Rig, toolUseId: string): unknown[] {
  return payloads(rig, toolUseId, 'page').map((page) => [field(page, 'url'), field(page, 'withheld')])
}

function logAt(rig: Rig, match: (entry: LogEntry) => boolean): number {
  return rig.log.entries.findIndex(match)
}

function gated(rig: Rig, process: RigProcess, held: Array<() => void>): AgentBrowserModeNative {
  const base = rig.native.modeFor(process.id)
  return {
    ...base,
    resume: () =>
      new Promise<void>((open) => {
        held.push(open)
      }).then(() => base.resume()),
  }
}

function openAll(held: Array<() => void>): void {
  for (const open of held.splice(0)) open()
}

async function created(
  rig: Rig,
  custom: Custom = () => ({}),
  spec: TaskSpec = rigSpec(),
): Promise<Ui & { readonly process: RigProcess; readonly link: RigLink; readonly start: string }> {
  const process = rig.process({ ui: false })
  const ui = uiFor(rig, process, custom(process))
  const link = await process.connect()
  if (link === null) throw new Error('the store attached no port')
  rig.pump(rig.worker.createTask(spec))
  await rig.settle()
  const start = rig.worker.taskState()?.pending?.tool_use_id
  if (start === undefined) throw new Error('the fake Worker has no pending Start')
  ui.store.setChats([RIG_CHAT], RIG_CHAT)
  await rig.settle()
  return { ...ui, process, link, start }
}

function sentSettings(rig: Rig): unknown[] {
  return rig.sends('task_start').map((send) => {
    const parsed = parseContract('TaskStartRequest', JSON.parse(send.text))
    return parsed.ok ? parsed.value.settings : 'not a TaskStartRequest'
  })
}

function directChoice(ask: OpenAsk): Choice | null {
  const rules: { readonly [C in Choice]?: Rule<AskFamily> } = ANSWER_TABLE[ask.family]
  return (
    choicesOf(ask).find((choice) => {
      const rule = rules[choice]
      return rule?.kind === 'answer' && rule.before === 'none'
    }) ?? null
  )
}

function ruleOutcome(ask: OpenAsk, choice: Choice): string | null {
  const rules: { readonly [C in Choice]?: Rule<AskFamily> } = ANSWER_TABLE[ask.family]
  const rule = rules[choice]
  return rule?.kind === 'answer' ? rule.outcome : null
}

const EVERY_SEED: ReadonlyArray<readonly [string, ControlTool, unknown]> = [
  ...Object.entries(HANDOFF_SEEDS).map(([name, input]) => [`handoff ${name}`, 'request_handoff', input] as const),
  ...Object.entries(APPROVAL_SEEDS).map(([name, input]) => [`approval ${name}`, 'request_handoff', input] as const),
  ...Object.entries(LISTING_SEEDS).map(([name, input]) => [`listing ${name}`, 'confirm_listing', input] as const),
  ...Object.entries(PAYMENT_SEEDS).map(([name, input]) => [`payment ${name}`, 'stop_at_payment', input] as const),
]

describe('the Debug choice log (round-2 item 11)', () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, '__DEV__')
  })

  async function choiceLog(): Promise<{ readonly logged: readonly unknown[]; readonly key: string }> {
    const rig = track(createRig())
    const logged: unknown[] = []
    const { store } = await wired(rig, () => ({
      log: (event, fields) => {
        if (event === 'agent_ui.choice') logged.push(fields)
      },
    }))
    const id = rig.issue('request_handoff', HANDOFF_SEEDS.login)
    await rig.heal()
    const key = askKey(RIG_CHAT, id)
    store.dispatch({ type: 'choose', key, choice: 'take_over' })
    store.dispatch({ type: 'choose', key, choice: 'take_over' })
    store.dispatch({ type: 'choose', key: askKey(RIG_CHAT, 'tu_gone'), choice: 'end' })
    await rig.heal()
    return { logged, key }
  }

  it('in a Debug build, each choose logs agent_ui.choice, with accepted true when it acts and false when it changes nothing', async () => {
    Reflect.set(globalThis, '__DEV__', true)
    const { logged, key } = await choiceLog()
    expect(logged).toEqual([
      { key, choice: 'take_over', accepted: true, at: expect.any(Number) },
      { key, choice: 'take_over', accepted: false, at: expect.any(Number) },
      { key: askKey(RIG_CHAT, 'tu_gone'), choice: 'end', accepted: false, at: expect.any(Number) },
    ])
  })

  it('without __DEV__, choose logs nothing', async () => {
    expect((await choiceLog()).logged).toEqual([])
  })

  it('a mode event with no valid stamp changes nothing and logs agent_ui.mode_event_invalid (N22-R78)', async () => {
    const rig = track(createRig())
    const logged: string[] = []
    const listeners: ((event: { mode: string; gen: number }) => void)[] = []
    const { store } = await wired(rig, (process) => ({
      native: {
        ...rig.native.modeFor(process.id),
        addListener: (_event, listener) => {
          listeners.push(listener)
          return { remove: () => undefined }
        },
      },
      log: (event, fields) => {
        if (event === 'agent_ui.mode_event_invalid') logged.push(`${event} ${JSON.stringify(fields)}`)
      },
    }))
    store.viewMounted()
    await rig.settle()
    const read = store.getState()
    for (const listener of listeners) listener({ mode: 'user', gen: Number.NaN })
    for (const listener of listeners) listener({ mode: 'paused', gen: 1 })
    expect({ same: store.getState() === read, logged }).toEqual({
      same: true,
      logged: ['agent_ui.mode_event_invalid {"event":"{\\"mode\\":\\"user\\",\\"gen\\":null}"}', 'agent_ui.mode_event_invalid {"event":"{\\"mode\\":\\"paused\\",\\"gen\\":1}"}'],
    })
  })

  it('in a Debug build, each mode event and each mode reply logs its stamp, and a stale event logs accepted false (N22-R78)', async () => {
    Reflect.set(globalThis, '__DEV__', true)
    const rig = track(createRig())
    const logged: string[] = []
    const { store, process } = await wired(rig, () => ({
      log: (event, fields) => {
        if (event === 'agent_ui.mode_event' || event === 'agent_ui.mode_reply') logged.push(`${event} ${JSON.stringify({ ...fields, at: undefined })}`)
      },
    }))
    rig.native.echoOrder('after_reply')
    store.viewMounted()
    await rig.settle()
    rig.native.touchPage(process.id)
    await rig.settle()
    store.dispatch({ type: 'free_resume' })
    await rig.settle()
    expect(logged).toEqual([
      'agent_ui.mode_reply {"seq":1,"reply":{"kind":"mode","mode":"agent","gen":0},"accepted":true}',
      'agent_ui.mode_event {"mode":"user","gen":1,"accepted":true}',
      'agent_ui.mode_reply {"seq":2,"reply":{"kind":"mode","mode":"agent","gen":2},"accepted":true}',
      'agent_ui.mode_event {"mode":"agent","gen":2,"accepted":false}',
    ])
  })
})

describe.each(ECHO_ORDERS)('every control flow through the store and the rig, with the echo event %s (N22-D5, N22-D7, N22-D8, N22-D19 to N22-D22, N22-D29, N22-D41)', (order) => {
  inEachEchoOrder(order)

  it('login: take over, resume, and the resolved result carries a page that is not withheld', async () => {
    const rig = track(createRig())
    const { store, process } = await wired(rig)
    const id = rig.issue('request_handoff', HANDOFF_SEEDS.login)
    await rig.heal()
    choose(store, 'take_over')
    await rig.heal()
    const held = [soleAsk(store).phase, rig.native.mode(process.id)]
    choose(store, 'resume')
    await rig.heal()
    expect(held).toEqual(['taken_over', 'user'])
    expect([payloads(rig, id, 'outcome'), pages(rig, id)]).toEqual([['resolved'], [[PAGE_URL, undefined]]])
    expect([rig.worker.dispositions(id), modeOps(rig, process.id), store.getState().asks]).toEqual([['accepted'], ['takeOver', 'resume'], []])
  })

  it('login: a no_view resume sends no frame and shows browser_not_ready, and a second resume sends resolved', async () => {
    const rig = track(createRig())
    const { store } = await wired(rig)
    const id = rig.issue('request_handoff', HANDOFF_SEEDS.login)
    await rig.heal()
    choose(store, 'take_over')
    await rig.heal()
    rig.native.failModeNext('no_view')
    choose(store, 'resume')
    await rig.heal()
    const failed = [rig.results(id), soleAsk(store).phase, soleAsk(store).notice]
    choose(store, 'resume')
    await rig.heal()
    expect(failed).toEqual([[], 'taken_over', 'browser_not_ready'])
    expect([payloads(rig, id, 'outcome'), pages(rig, id), rig.worker.dispositions(id)]).toEqual([['resolved'], [[PAGE_URL, undefined]], ['accepted']])
  })

  it('a touch on the page with an open login ask moves it to taken_over, and resume answers resolved', async () => {
    const rig = track(createRig())
    const { store, process } = await wired(rig)
    const id = rig.issue('request_handoff', HANDOFF_SEEDS.login)
    await rig.heal()
    rig.native.touchPage(process.id)
    await rig.settle()
    const touched = soleAsk(store).phase
    choose(store, 'resume')
    await rig.heal()
    expect(touched).toBe('taken_over')
    expect([payloads(rig, id, 'outcome'), pages(rig, id), rig.native.mode(process.id)]).toEqual([['resolved'], [[PAGE_URL, undefined]], 'agent'])
  })

  it('commit_method_selected: the choices hold no approve, and take over then resume gives declined and accepted', async () => {
    const rig = track(createRig())
    const { store } = await wired(rig)
    const id = rig.issue('request_handoff', APPROVAL_SEEDS.commit_method_selected)
    await rig.heal()
    const surface = surfaceOf(store.getState())
    choose(store, 'approve')
    await rig.heal()
    const afterApprove = [rig.results(id), store.getState().asks.length]
    choose(store, 'take_over')
    await rig.heal()
    choose(store, 'resume')
    await rig.heal()
    expect(surface.kind === 'ask' ? surface.choices : null).toEqual(['take_over', 'end'])
    expect(afterApprove).toEqual([[], 1])
    expect([payloads(rig, id, 'outcome'), rig.worker.dispositions(id)]).toEqual([['declined'], ['accepted']])
  })

  it('payment: I will pay calls takeOver, I paid gives user_says_ordered, the native log shows resume before the result frame, and no observe runs', async () => {
    const rig = track(createRig())
    const held: Array<() => void> = []
    const { store, process } = await wired(rig, (p) => ({ native: gated(rig, p, held) }))
    const id = rig.issue('stop_at_payment', PAYMENT_SEEDS.plain)
    await rig.heal()
    choose(store, 'pay')
    await rig.heal()
    const paying = [soleAsk(store).phase, rig.native.mode(process.id)]
    const observes = nativeOps(rig, process.id).filter((op) => op === 'observe').length
    choose(store, 'paid')
    await rig.heal()
    const waiting = [rig.results(id), store.getState().asks, held.length]
    openAll(held)
    await rig.heal()
    const resumeAt = logAt(rig, (entry) => entry.kind === 'native' && entry.process === process.id && entry.op === 'resume')
    const sentAt = logAt(rig, (entry) => entry.kind === 'send' && entry.text === rig.results(id)[0]?.text)
    expect([paying, waiting]).toEqual([['paying', 'user'], [[], [], 1]])
    expect([payloads(rig, id, 'outcome'), rig.worker.dispositions(id), modeOps(rig, process.id), rig.native.mode(process.id)]).toEqual([
      ['user_says_ordered'],
      ['accepted'],
      ['takeOver', 'resume'],
      'agent',
    ])
    expect([resumeAt >= 0, resumeAt < sentAt, nativeOps(rig, process.id).filter((op) => op === 'observe').length]).toEqual([true, true, observes])
  })

  it('payment: give back, then Do not buy gives abandoned', async () => {
    const rig = track(createRig())
    const { store, process } = await wired(rig)
    const id = rig.issue('stop_at_payment', PAYMENT_SEEDS.plain)
    await rig.heal()
    choose(store, 'pay')
    await rig.heal()
    choose(store, 'give_back')
    await rig.heal()
    const back = [soleAsk(store).phase, rig.native.mode(process.id), rig.results(id)]
    choose(store, 'do_not_buy')
    await rig.heal()
    expect(back).toEqual(['asking', 'agent', []])
    expect([payloads(rig, id, 'outcome'), rig.worker.dispositions(id)]).toEqual([['abandoned'], ['accepted']])
  })

  it('payment flagged: the surface shows total_over_limit, quantity_differs and total_differs_from_lines', async () => {
    const rig = track(createRig())
    const { store } = await wired(rig)
    rig.issue('stop_at_payment', PAYMENT_SEEDS.flagged)
    await rig.heal()
    const surface = surfaceOf(store.getState())
    if (surface.kind !== 'ask' || surface.ask.family !== 'payment') throw new Error(`the surface is ${surface.kind}, not a payment ask`)
    expect(paymentFlagsOf(surface.ask.input, surface.task)).toEqual(['total_over_limit', 'quantity_differs', 'total_differs_from_lines'])
  })

  it('Start with consent: with no grant no task_start leaves, consent_agreed saves the grant before task_start, the settings are clamped, and started calls openRun', async () => {
    const rig = track(createRig())
    const startsAtSave: number[] = []
    const consent: ConsentStore = {
      load: async () => false,
      save: async () => {
        await new Promise<void>((resolve) => setImmediate(resolve))
        startsAtSave.push(rig.sends('task_start').length)
      },
    }
    const capped: TaskSpec = { ...rigSpec(), caps: { ...rigSpec().caps, max_total_inr: 4000 } }
    const { store, start, opened } = await created(rig, () => ({ consent }), capped)
    store.dispatch({ type: 'start_tapped', chatId: RIG_CHAT, toolUseId: start })
    await rig.heal()
    const gate = [store.getState().consent.openFor, rig.sends('task_start')]
    store.dispatch({ type: 'consent_agreed' })
    await rig.heal()
    expect(gate).toEqual([startKey(RIG_CHAT, start), []])
    expect([startsAtSave, sentSettings(rig)]).toEqual([[0], [{ ...DEFAULT_TASK_SETTINGS, max_total_inr: 4000 }]])
    expect([payloads(rig, start, 'status'), rig.worker.taskState()?.status, opened]).toEqual([['started'], 'running', [RIG_CHAT]])
  })

  it('Start in Release with a null owner value sends no task_start', async () => {
    const rig = track(createRig())
    const { store, start } = await created(rig, () => ({ debug: false }))
    store.dispatch({ type: 'start_tapped', chatId: RIG_CHAT, toolUseId: start })
    await rig.heal()
    const card = startCardOf(store.getState(), RIG_CHAT, start, null)
    expect([rig.sends('task_start'), store.getState().consent.openFor, card.kind === 'open' ? card.failure : card.kind]).toEqual([[], null, { kind: 'consent_unavailable' }])
  })

  it('a client halt during a free take-over keeps the merchant page with Close, starts no hand-back, and Close only hides the page (A2-2)', async () => {
    const rig = track(createRig())
    const { store, process, link } = await wired(rig)
    store.dispatch({ type: 'route_focused', chatId: RIG_CHAT })
    store.viewMounted()
    await rig.heal()
    const watch = presentationOf(store.getState()).kind
    store.dispatch({ type: 'free_take_over' })
    await rig.heal()
    const free = [presentationOf(store.getState()).kind, rig.native.mode(process.id)]
    process.receive(link, breakingFrame())
    await rig.heal()
    const halted = { phase: process.client.phase(), presentation: presentationOf(store.getState()), banner: bannerOf(store.getState()), native: rig.native.mode(process.id) }
    store.dispatch({ type: 'free_resume' })
    await rig.heal()
    expect({ watch, free, halted }).toEqual({
      watch: 'watch',
      free: ['take_over', 'user'],
      halted: { phase: 'halted', presentation: { kind: 'take_over', chatId: RIG_CHAT, ask: null }, banner: { kind: 'free', canResume: true, notice: null, stopped: true }, native: 'user' },
    })
    expect({ ops: modeOps(rig, process.id), presentation: presentationOf(store.getState()).kind }).toEqual({ ops: ['takeOver'], presentation: 'hidden' })
  })

  it('Start in user mode: the Start waits while the user holds the page, the hand-back ends before task_start and loadUrl, and the started page is not withheld (A2-1)', async () => {
    const rig = track(createRig())
    const held: Array<() => void> = []
    let ports: AgentUiPort[] = []
    const custom = (process: RigProcess): Partial<AgentUiDeps> => {
      const wrapped = capturing(process.client)
      ports = wrapped.ports
      return { agent: wrapped.agent, native: gated(rig, process, held) }
    }
    const { store, process, start } = await created(rig, custom)
    void onlyPort(ports).answer(loginAsk(OTHER_CHAT, 'tu_held'), new AbortController().signal)
    choose(store, 'take_over')
    await rig.heal()
    const user = [soleAsk(store).phase, rig.native.mode(process.id)]
    store.dispatch({ type: 'start_tapped', chatId: RIG_CHAT, toolUseId: start })
    await rig.heal()
    const waiting = [rig.sends('task_start'), held.length, soleAsk(store).phase, rig.native.mode(process.id)]
    choose(store, 'cannot')
    await rig.heal()
    const handingBack = [rig.sends('task_start'), held.length]
    openAll(held)
    await rig.heal()
    expect([user, waiting, handingBack]).toEqual([['taken_over', 'user'], [[], 0, 'taken_over', 'user'], [[], 1]])
    expect(nativeOps(rig, process.id)).toEqual(['takeOver', 'resume', 'configureTask', 'loadUrl'])
    expect([payloads(rig, start, 'status'), pages(rig, start)]).toEqual([['started'], [[PAGE_URL, undefined]]])
  })

  it('a failed grant write logs agent_ui.consent_save_failed, sends no task_start, keeps the grant absent and shows the failure (A1)', async () => {
    const rig = track(createRig())
    const consent: ConsentStore = {
      load: async () => false,
      save: async () => {
        throw new Error('the keychain is locked')
      },
    }
    const { store, start, events } = await created(rig, () => ({ consent }))
    store.dispatch({ type: 'start_tapped', chatId: RIG_CHAT, toolUseId: start })
    store.dispatch({ type: 'consent_agreed' })
    await rig.heal()
    const card = startCardOf(store.getState(), RIG_CHAT, start, null)
    expect({
      events,
      sends: rig.sends('task_start'),
      grant: store.getState().consent.grant,
      card: card.kind === 'open' ? { failure: card.failure, canStart: card.canStart } : card.kind,
    }).toEqual({ events: ['agent_ui.consent_save_failed'], sends: [], grant: 'absent', card: { failure: { kind: 'consent_save_failed' }, canStart: true } })
  })

  it('a Start whose resume replies no_view sends no task_start, and the card shows not_ready (C2)', async () => {
    const rig = track(createRig())
    const { store, start } = await created(rig)
    rig.native.failModeNext('no_view')
    store.dispatch({ type: 'start_tapped', chatId: RIG_CHAT, toolUseId: start })
    await rig.heal()
    const card = startCardOf(store.getState(), RIG_CHAT, start, null)
    expect({ sends: rig.sends('task_start'), card: card.kind === 'open' ? card.failure : card.kind }).toEqual({ sends: [], card: { kind: 'unavailable', reason: 'not_ready' } })
  })

  it('a recovered payment after a kill shows I paid first, and I paid answers user_says_ordered', async () => {
    const rig = track(createRig())
    const first = await wired(rig)
    const id = rig.issue('stop_at_payment', PAYMENT_SEEDS.plain)
    await rig.heal()
    choose(first.store, 'pay')
    await rig.heal()
    rig.kill(first.process)
    const second = rig.process({ ui: false })
    const { store } = uiFor(rig, second)
    store.setChats([RIG_CHAT], RIG_CHAT)
    await second.connect()
    await rig.heal()
    const surface = surfaceOf(store.getState())
    choose(store, 'paid')
    await rig.heal()
    expect(surface.kind === 'ask' ? [surface.ask.recovered, surface.choices] : surface.kind).toEqual([true, ['paid', 'not_paid', 'pay']])
    expect(rig.results(id).map((send) => [send.process, field(rigPayload(send.text), 'outcome')])).toEqual([[2, 'user_says_ordered']])
    expect(rig.worker.dispositions(id)).toEqual(['accepted'])
  })

  it('free take-over: a step during the free hold waits, free resume lets it run ok, and the next step runs (CH-D7)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      const rig = track(createRig())
      const { store, process } = await wired(rig)
      store.dispatch({ type: 'route_focused', chatId: RIG_CHAT })
      store.dispatch({ type: 'free_take_over' })
      await rig.heal()
      const taken = [isFree(store.getState()), rig.native.mode(process.id)]
      const held = rig.issue('browser_step', STEP_CLICK.input)
      await rig.heal()
      await tick(rig, 2_000)
      const waiting = [rig.native.steps(held), rig.results(held)]
      store.dispatch({ type: 'free_resume' })
      await rig.heal()
      const resumed = [isFree(store.getState()), rig.native.mode(process.id)]
      await tick(rig, 500)
      const ran = rig.issue('browser_step', STEP_CLICK.input)
      await rig.heal()
      expect([taken, resumed]).toEqual([
        [true, 'user'],
        [false, 'agent'],
      ])
      expect(waiting).toEqual([0, []])
      expect([rig.results(held).length, stepStatuses(rig.results(held)[0]?.text ?? ''), stepStatuses(rig.results(ran)[0]?.text ?? '')]).toEqual([1, [['ok', null]], [['ok', null]]])
      expect([rig.worker.dispositions(held), rig.worker.dispositions(ran)]).toEqual([['accepted'], ['accepted']])
    } finally {
      vi.useRealTimers()
    }
  })

  it('free take-over: a step during a free hold with no resume runs at 60 s and refuses its actions, and the hold stays free (CH-D4, CH-D7)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      const rig = track(createRig())
      const { store, process } = await wired(rig)
      store.dispatch({ type: 'route_focused', chatId: RIG_CHAT })
      store.dispatch({ type: 'free_take_over' })
      await rig.heal()
      const refused = rig.issue('browser_step', STEP_CLICK.input)
      await rig.heal()
      await tick(rig, 59_750)
      const waiting = [rig.native.steps(refused), rig.results(refused)]
      await tick(rig, 250)
      expect(waiting).toEqual([0, []])
      expect([rig.native.steps(refused), stepStatuses(rig.results(refused)[0]?.text ?? ''), rig.worker.dispositions(refused)]).toEqual([1, [['refused_user_control', 'user_control']], ['accepted']])
      expect([isFree(store.getState()), rig.native.mode(process.id)]).toEqual([true, 'user'])
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(EVERY_SEED)('no request waits: %s gets one result with the outcome of the chosen rule, and the fake Worker accepts it (A8)', async (_name, tool, input) => {
    const rig = track(createRig())
    const { store } = await wired(rig)
    const id = rig.issue(tool, input)
    await rig.heal()
    const asks = store.getState().asks
    const chosen = asks.map((ask) => ({ ask, choice: directChoice(ask) }))
    for (const { choice } of chosen) if (choice !== null) choose(store, choice)
    await rig.heal()
    const expected = chosen.map(({ ask, choice }) => (choice === null ? null : ruleOutcome(ask, choice)))
    const sent = payloads(rig, id, tool === 'confirm_listing' ? 'decision' : 'outcome')
    expect({ sent, waits: store.getState().asks, dispositions: rig.worker.dispositions(id) }).toEqual({
      sent: expected.length === 0 ? ['auto_accepted'] : expected,
      waits: [],
      dispositions: ['accepted'],
    })
  })
})

const STUCK_LIMIT = 20

describe.each(ECHO_ORDERS)('the mode mirror when native events and replies race, with the echo event %s (rows M2, M15, S5 and S7)', (order) => {
  inEachEchoOrder(order)

  it('a touch during the mount read leaves the store in agent while the native is user', async () => {
    const rig = track(createRig())
    const process = rig.process({ ui: false })
    const store = createAgentUiStore({
      agent: process.client,
      native: rig.native.modeFor(process.id),
      consent: { load: async () => true, save: async () => undefined },
      debug: true,
      now: rig.now,
      openRun: () => undefined,
      backToChat: () => undefined,
      log: () => undefined,
    })
    const link = await process.connect()
    if (link === null) throw new Error('no link')
    await rig.serverStart(process, link)
    store.setChats([RIG_CHAT], RIG_CHAT)
    store.dispatch({ type: 'route_focused', chatId: RIG_CHAT })
    store.viewMounted()
    rig.native.touchPage(process.id)
    await rig.heal()
    const s = store.getState()
    expect([modeOf(s), isFree(s), s.modeCall, rig.native.mode(process.id)]).toEqual(['user', true, null, 'user'])
  })

  it('a hand-back resume that always replies user calls resume once, and the mode becomes unknown', async () => {
    const rig = track(createRig())
    let resumes = 0
    const stuck = (process: RigProcess): Partial<AgentUiDeps> => {
      const base = rig.native.modeFor(process.id)
      const resume = (): Promise<string> => {
        resumes += 1
        return resumes > STUCK_LIMIT ? base.resume() : base.getMode()
      }
      return { native: { ...base, resume } }
    }
    const { store, process } = await created(rig, stuck)
    rig.native.touchPage(process.id)
    await rig.heal()
    const state = store.getState()
    expect([resumes, modeOf(state), state.modeCall, rig.native.mode(process.id)]).toEqual([1, 'unknown', null, 'user'])
  })

  it('Start after a failed hand-back in mode unknown: the resume ends before task_start and loadUrl, and the started page is not withheld', async () => {
    const rig = track(createRig())
    const { store, process, start } = await created(rig)
    rig.native.failModeNext('no_view')
    rig.native.touchPage(process.id)
    await rig.heal()
    const failed = [modeOf(store.getState()), rig.native.mode(process.id), modeOps(rig, process.id)]
    store.dispatch({ type: 'start_tapped', chatId: RIG_CHAT, toolUseId: start })
    await rig.heal()
    expect(failed).toEqual(['unknown', 'user', ['resume']])
    expect([payloads(rig, start, 'status'), pages(rig, start)]).toEqual([['started'], [[PAGE_URL, undefined]]])
    expect(nativeOps(rig, process.id)).toEqual(['resume', 'resume', 'configureTask', 'loadUrl'])
  })
})

describe.each(['before_reply', 'after_reply'] as const)('the mode calls with the echo event %s', (order) => {
  it('a second tap on the first slot while I will pay waits sends no answer, and the purchase goes on to paying (B1)', async () => {
    const rig = track(createRig())
    rig.native.echoOrder(order)
    const held: Array<() => void> = []
    const slow = (process: RigProcess): Partial<AgentUiDeps> => {
      const base = rig.native.modeFor(process.id)
      return { native: { ...base, takeOver: () => new Promise<void>((open) => held.push(open)).then(() => base.takeOver()) } }
    }
    const { store, process } = await wired(rig, slow)
    const id = rig.issue('stop_at_payment', PAYMENT_SEEDS.plain)
    await rig.heal()
    choose(store, 'pay')
    await rig.heal()
    const surface = surfaceOf(store.getState())
    const slot = surface.kind === 'ask' ? surface.choices[0] : undefined
    if (slot !== undefined) choose(store, slot)
    await rig.heal()
    const waiting = rig.results(id)
    openAll(held)
    await rig.heal()
    expect({ slot, waiting, phase: soleAsk(store).phase, native: rig.native.mode(process.id), results: rig.results(id) }).toEqual({
      slot: 'pay',
      waiting: [],
      phase: 'paying',
      native: 'user',
      results: [],
    })
  })

  it('I cannot do this during the Take over call sends declined, the page goes back to the agent, and no phantom free hold shows on the way (A2, A2-5)', async () => {
    const rig = track(createRig())
    rig.native.echoOrder(order)
    const { store, process } = await wired(rig)
    const id = rig.issue('request_handoff', HANDOFF_SEEDS.login)
    await rig.heal()
    const trace = controlTrace(store)
    choose(store, 'take_over')
    choose(store, 'cannot')
    await rig.heal()
    const state = store.getState()
    expect({
      outcome: payloads(rig, id, 'outcome'),
      task: process.client.task(RIG_CHAT)?.status,
      native: rig.native.mode(process.id),
      mode: modeOf(state),
      free: isFree(state),
      presentation: presentationOf(state).kind,
      trace,
    }).toEqual({ outcome: ['declined'], task: 'running', native: 'agent', mode: 'agent', free: false, presentation: 'hidden', trace: ['unknown', 'user:none', 'agent'] })
  })

  it('a touch right after the reply of the free Resume call gives a free hold again, and the model agrees with the native mode (A2-5)', async () => {
    const rig = track(createRig())
    rig.native.echoOrder(order)
    const { store, process } = await wired(rig)
    store.dispatch({ type: 'route_focused', chatId: RIG_CHAT })
    store.viewMounted()
    await rig.heal()
    store.dispatch({ type: 'free_take_over' })
    await rig.heal()
    const trace = controlTrace(store)
    rig.native.touchAfterReply()
    store.dispatch({ type: 'free_resume' })
    await rig.heal()
    expect({ trace, native: rig.native.mode(process.id), control: store.getState().control, presentation: presentationOf(store.getState()) }).toEqual({
      trace: ['user:free', 'agent', 'user:free'],
      native: 'user',
      control: { mode: 'user', hold: { kind: 'free', chatId: RIG_CHAT } },
      presentation: { kind: 'take_over', chatId: RIG_CHAT, ask: null },
    })
  })
})

const START_A = 'chat-a'
const START_B = 'chat-b'
const START_ID = 'toolu_start'

interface StartBatch {
  readonly store: AgentUiStore
  readonly calls: string[]
  settle(chatId: string, outcome: StartOutcome): void
  replyResume(mode: 'agent' | 'user'): void
}

function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}

function startBatch(onStart: (chatId: string, store: AgentUiStore) => void = () => undefined): StartBatch {
  const calls: string[] = []
  const settlers = new Map<string, (outcome: StartOutcome) => void>()
  const resumes: ((text: string) => void)[] = []
  const pending = { tool_use_id: START_ID, name: 'start_purchase_task', phase: 'start', expires_at: RIG_START_MS + 600_000 } as const
  const task = rigTask({ executorId: rigUuid(1), connectionId: rigUuid(2), status: 'created', settings: null, active_run_id: null, pending })
  const holder: { store: AgentUiStore | null } = { store: null }
  const agent: AgentUiDeps['agent'] = {
    userId: 'user-1',
    phase: () => 'running',
    start: (request) => {
      calls.push(`start ${request.chatId}`)
      if (holder.store !== null) onStart(request.chatId, holder.store)
      return new Promise<StartOutcome>((resolve) => settlers.set(request.chatId, resolve))
    },
    cancelStart: async (chatId) => {
      calls.push(`cancel ${chatId}`)
      return 'cancelled'
    },
    task: (chatId) => (chatId === START_A || chatId === START_B ? task : null),
    lastStep: () => null,
    subscribe: () => () => undefined,
    attachUi: () => () => undefined,
  }
  const native: AgentBrowserModeNative = {
    takeOver: async () => JSON.stringify({ ok: true, value: { mode: 'user', gen: 1 } }),
    resume: () => new Promise<string>((resolve) => resumes.push(resolve)),
    getMode: async () => JSON.stringify({ ok: true, value: { mode: 'agent', gen: 0 } }),
    readChore: async () => JSON.stringify({ ok: false, error: 'no_view' }),
    addListener: () => ({ remove: () => undefined }),
  }
  const store = createAgentUiStore({ agent, native, consent: memoryConsent(true), debug: true, now: () => RIG_START_MS, openRun: (chatId) => calls.push(`open_run ${chatId}`), backToChat: () => undefined, log: () => undefined })
  holder.store = store
  return {
    store,
    calls,
    settle: (chatId, outcome) => settlers.get(chatId)?.(outcome),
    replyResume: (mode) => resumes.shift()?.(JSON.stringify({ ok: true, value: { mode, gen: 2 } })),
  }
}

async function twoWaitingStarts(batch: StartBatch): Promise<void> {
  batch.store.setChats([START_A, START_B], START_A)
  await flush()
  batch.store.dispatch({ type: 'start_tapped', chatId: START_A, toolUseId: START_ID })
  batch.store.dispatch({ type: 'start_tapped', chatId: START_B, toolUseId: START_ID })
  await flush()
  batch.replyResume('agent')
  await flush()
}

describe('the Start batch (A3-3)', () => {
  it('two Starts that wait for one resume call start() at once, so a later Cancel of the second sends no start after the cancel', async () => {
    const batch = startBatch()
    await twoWaitingStarts(batch)
    const afterReply = [...batch.calls]
    batch.store.dispatch({ type: 'cancel_tapped', chatId: START_B, toolUseId: START_ID })
    await flush()
    batch.settle(START_A, { kind: 'started' })
    batch.settle(START_B, { kind: 'cancelled' })
    await flush()
    expect({ afterReply, calls: batch.calls, phase: batch.store.getState().starts.get(startKey(START_B, START_ID)) }).toEqual({
      afterReply: ['start chat-a', 'start chat-b'],
      calls: ['start chat-a', 'start chat-b', 'cancel chat-b', 'open_run chat-a'],
      phase: { kind: 'done', outcome: 'cancelled' },
    })
  })

  it('the store reads the phase of a Start right before start(), so a Start that a Cancel ended after the reduce sends no start', async () => {
    const cancelB = (chatId: string, store: AgentUiStore): void => {
      if (chatId === START_A) store.dispatch({ type: 'cancel_tapped', chatId: START_B, toolUseId: START_ID })
    }
    const batch = startBatch(cancelB)
    await twoWaitingStarts(batch)
    batch.settle(START_A, { kind: 'started' })
    await flush()
    expect({ calls: batch.calls, phase: batch.store.getState().starts.get(startKey(START_B, START_ID)) }).toEqual({
      calls: ['start chat-a', 'cancel chat-b', 'open_run chat-a'],
      phase: { kind: 'done', outcome: 'cancelled' },
    })
  })
})

async function tick(rig: Rig, ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 250) {
    const step = Math.min(250, left)
    rig.advance(step)
    await vi.advanceTimersByTimeAsync(step)
    await rig.heal()
  }
}

interface HandBackUi {
  readonly store: AgentUiStore
  readonly process: RigProcess
  readonly id: string
  readonly logged: string[]
  readonly resumes: (string | undefined)[]
}

async function heldLogin(rig: Rig, beforeResume: (json: string | undefined) => void = () => undefined, extra: Partial<AgentUiDeps> = {}): Promise<HandBackUi> {
  const logged: string[] = []
  const resumes: (string | undefined)[] = []
  const { store, process } = await wired(rig, (process) => {
    const base = rig.native.modeFor(process.id)
    return {
      ...extra,
      native: {
        ...base,
        resume: (json) => {
          resumes.push(json)
          beforeResume(json)
          return base.resume(json)
        },
      },
      log: (event, fields) => {
        if (event === 'agent_ui.auto_resume' || event === 'agent_ui.keep_control') logged.push(`${event} ${JSON.stringify(fields)}`)
      },
    }
  })
  const id = rig.issue('request_handoff', HANDOFF_SEEDS.login)
  await rig.heal()
  choose(store, 'take_over')
  await rig.heal()
  return { store, process, id, logged, resumes }
}

async function witnessed(rig: Rig, ui: HandBackUi, clear: ChorePage): Promise<void> {
  rig.native.setChore(ui.process.id, { facts: { login_wall: true }, idleMs: 400 })
  await tick(rig, 1_000)
  rig.native.setChore(ui.process.id, clear)
}

describe('the store hand-back of a chore handoff (HB-D1 to HB-D9)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('login returns by itself: the store reads the chore each second, resumes with quiet_ms 2500 after the login closes, and the resolved result carries a page that is not withheld', async () => {
    const rig = track(createRig())
    const ui = await heldLogin(rig)
    await tick(rig, 999)
    const early = rig.native.choreReads(ui.process.id)
    await witnessed(rig, ui, { idleMs: 3_000 })
    await tick(rig, 2_000)
    const waiting = [soleAsk(ui.store).phase, rig.results(ui.id), rig.native.choreReads(ui.process.id)]
    await tick(rig, 2_000)
    expect([early, waiting]).toEqual([0, ['taken_over', [], 3]])
    expect([payloads(rig, ui.id, 'outcome'), pages(rig, ui.id), modeOps(rig, ui.process.id), rig.native.mode(ui.process.id), ui.store.getState().asks]).toEqual([
      ['resolved'],
      [[PAGE_URL, undefined]],
      ['takeOver', 'resume'],
      'agent',
      [],
    ])
    expect([ui.resumes, ui.logged]).toEqual([['{"quiet_ms":2500}'], [`agent_ui.auto_resume {"key":"${askKey(RIG_CHAT, ui.id)}","seq":2}`]])
  })

  it.each<[string, ChorePage]>([
    ['the keyboard is up', { keyboard: true, idleMs: 3_000 }],
    ['the keyboard is up with no touch for 9 s', { keyboard: true, idleMs: 9_000 }],
    ['the app is not active', { active: false, idleMs: 3_000 }],
    ['the page is at payment', { facts: { payment_stage: true }, idleMs: 3_000 }],
    ['the page still loads', { loading: true, idleMs: 3_000 }],
    ['the user touched the page in the last 2.5 s', { idleMs: 2_499 }],
  ])('%s: the store reads on and never resumes', async (_name, page) => {
    const rig = track(createRig())
    const ui = await heldLogin(rig)
    await witnessed(rig, ui, page)
    await tick(rig, 10_000)
    expect([modeOps(rig, ui.process.id), soleAsk(ui.store).phase, rig.results(ui.id), rig.native.choreReads(ui.process.id)]).toEqual([['takeOver'], 'taken_over', [], 11])
  })

  it('a page that never showed the login block never returns', async () => {
    const rig = track(createRig())
    const ui = await heldLogin(rig)
    rig.native.setChore(ui.process.id, { idleMs: 9_000 })
    await tick(rig, 10_000)
    expect([modeOps(rig, ui.process.id), soleAsk(ui.store).phase]).toEqual([['takeOver'], 'taken_over'])
  })

  it('Keep control stops the reads and the return and logs agent_ui.keep_control, and Resume still answers resolved with no quiet_ms', async () => {
    const rig = track(createRig())
    const ui = await heldLogin(rig)
    await witnessed(rig, ui, { idleMs: 3_000 })
    await tick(rig, 1_000)
    ui.store.dispatch({ type: 'keep_control', key: soleAsk(ui.store).key })
    const reads = rig.native.choreReads(ui.process.id)
    await tick(rig, 10_000)
    const kept = [modeOps(rig, ui.process.id), rig.native.choreReads(ui.process.id) - reads, ui.store.getState().chore?.step]
    choose(ui.store, 'resume')
    await rig.heal()
    expect(kept).toEqual([['takeOver'], 0, { kind: 'kept' }])
    expect([payloads(rig, ui.id, 'outcome'), ui.resumes, ui.logged]).toEqual([['resolved'], [undefined], [`agent_ui.keep_control {"key":"${askKey(RIG_CHAT, ui.id)}","accepted":true}`]])
  })

  it('a no_view reply to the automatic resume spends the hold: one resume call, the notice shows, no read follows, and Resume still works', async () => {
    const rig = track(createRig())
    const ui = await heldLogin(rig)
    await witnessed(rig, ui, { idleMs: 3_000 })
    rig.native.failModeNext('no_view')
    await tick(rig, 4_000)
    const reads = rig.native.choreReads(ui.process.id)
    await tick(rig, 5_000)
    expect([modeOps(rig, ui.process.id), soleAsk(ui.store).notice, ui.store.getState().chore?.step, rig.native.choreReads(ui.process.id) - reads, rig.results(ui.id)]).toEqual([
      ['takeOver', 'resume'],
      'browser_not_ready',
      { kind: 'spent' },
      0,
      [],
    ])
    choose(ui.store, 'resume')
    await rig.heal()
    expect(payloads(rig, ui.id, 'outcome')).toEqual(['resolved'])
  })

  it('a touch between the read and the flip makes the native quiet check refuse: the page stays with the user, no notice shows, and the next quiet stretch returns', async () => {
    const rig = track(createRig())
    let touchOnce = true
    const ui = await heldLogin(rig, (json) => {
      if (json === undefined || !touchOnce) return
      touchOnce = false
      rig.native.setChore(ui.process.id, { idleMs: 0 })
    })
    await witnessed(rig, ui, { idleMs: 3_000 })
    await tick(rig, 4_000)
    const refused = [modeOps(rig, ui.process.id), rig.native.mode(ui.process.id), soleAsk(ui.store).phase, soleAsk(ui.store).notice, ui.store.getState().chore?.step, rig.results(ui.id)]
    rig.native.setChore(ui.process.id, { idleMs: 3_000 })
    await tick(rig, 5_000)
    expect(refused).toEqual([['takeOver', 'resume'], 'user', 'taken_over', null, { kind: 'watching' }, []])
    expect([payloads(rig, ui.id, 'outcome'), ui.resumes]).toEqual([['resolved'], ['{"quiet_ms":2500}', '{"quiet_ms":2500}']])
  })

  it('dispose stops the clock, so no read follows', async () => {
    const rig = track(createRig())
    const ui = await heldLogin(rig)
    await tick(rig, 1_000)
    ui.store.dispose()
    const reads = rig.native.choreReads(ui.process.id)
    await tick(rig, 5_000)
    expect([reads, rig.native.choreReads(ui.process.id)]).toEqual([1, 1])
  })
})

describe('the store page switch (PS-D3, PS-D5, PS-D10)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('Back to chat on the run route of a held login calls backToChat once and keeps the native mode user, and the chore hand-back still returns the page after a cleared login while the page is tucked', async () => {
    const rig = track(createRig())
    const backs: string[] = []
    const ui = await heldLogin(rig, undefined, { backToChat: () => backs.push('back') })
    ui.store.dispatch({ type: 'route_focused', chatId: RIG_CHAT })
    ui.store.dispatch({ type: 'page_tucked' })
    ui.store.dispatch({ type: 'route_blurred', chatId: RIG_CHAT })
    await rig.heal()
    const tucked = [backs, presentationOf(ui.store.getState()).kind, rig.native.mode(ui.process.id), soleAsk(ui.store).phase]
    await witnessed(rig, ui, { idleMs: 3_000 })
    await tick(rig, 4_000)
    expect(tucked).toEqual([['back'], 'hidden', 'user', 'taken_over'])
    expect([payloads(rig, ui.id, 'outcome'), rig.native.mode(ui.process.id), ui.store.getState().dock.tucked, ui.resumes]).toEqual([['resolved'], 'agent', null, ['{"quiet_ms":2500}']])
  })

  it('a refused automatic resume of a tucked login keeps the page tucked and with the user, and the next quiet stretch returns it', async () => {
    const rig = track(createRig())
    let touchOnce = true
    const ui = await heldLogin(rig, (json) => {
      if (json === undefined || !touchOnce) return
      touchOnce = false
      rig.native.setChore(ui.process.id, { idleMs: 0 })
    })
    ui.store.dispatch({ type: 'page_tucked' })
    await witnessed(rig, ui, { idleMs: 3_000 })
    await tick(rig, 4_000)
    const refused = [rig.native.mode(ui.process.id), soleAsk(ui.store).phase, ui.store.getState().dock.tucked, presentationOf(ui.store.getState()).kind]
    rig.native.setChore(ui.process.id, { idleMs: 3_000 })
    await tick(rig, 5_000)
    expect(refused).toEqual(['user', 'taken_over', `take_over:${RIG_CHAT}:${askKey(RIG_CHAT, ui.id)}`, 'hidden'])
    expect(payloads(rig, ui.id, 'outcome')).toEqual(['resolved'])
  })

  it('Show the page on the chat route calls openRun with the chat of the task', async () => {
    const rig = track(createRig())
    const ui = await wired(rig)
    ui.store.dispatch({ type: 'page_shown', chatId: RIG_CHAT })
    await rig.heal()
    expect(ui.opened).toEqual([RIG_CHAT])
  })
})
