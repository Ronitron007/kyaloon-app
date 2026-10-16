import { afterEach, describe, expect, it } from 'vitest'
import type { AgentBrowserModeNative } from '../../agent/browser/agentBrowser'
import type { AgentClient, AgentUiPort, ControlRequest } from '../../agent/client'
import { RIG_CHAT, RIG_TASK, createRig, rigPayload, type Rig, type RigLink, type RigProcess } from '../../agent/client/testing/client-rig'
import { HANDOFF_SEEDS, LISTING_SEEDS } from '../../agent/client/testing/control-seeds'
import { askKey, surfaceOf } from './agent-ui-model'
import { AskAborted, agentUiFor, createAgentUiStore, type AgentUiDeps, type AgentUiStore } from './agent-ui-store'
import type { ConsentStore } from './consent-notice'

const rigs: Rig[] = []

function track(rig: Rig): Rig {
  rigs.push(rig)
  return rig
}

afterEach(() => {
  for (const rig of rigs.splice(0)) rig.dispose()
})

interface MemoryConsent extends ConsentStore {
  readonly saves: number[]
}

function memoryConsent(granted: boolean): MemoryConsent {
  let stored = granted
  const saves: number[] = []
  return {
    saves,
    load: async () => stored,
    save: async (_userId, at) => {
      saves.push(at)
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

async function wired(rig: Rig, overrides: Partial<AgentUiDeps> = {}): Promise<Ui & { readonly process: RigProcess; readonly link: RigLink }> {
  const process = rig.process({ ui: false })
  const ui = uiFor(rig, process, overrides)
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

function modeOps(rig: Rig, process: number): string[] {
  return rig.log.entries.flatMap((entry) => (entry.kind === 'native' && entry.process === process && (entry.op === 'takeOver' || entry.op === 'resume') ? [entry.op] : []))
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

  it('a final task_state aborts a taken-over login ask: no result frame, the ask leaves the state, and the native log shows a resume', async () => {
    const rig = track(createRig())
    const { store, process } = await wired(rig)
    const id = rig.issue('request_handoff', HANDOFF_SEEDS.login)
    await rig.heal()
    store.dispatch({ type: 'choose', key: askKey(RIG_CHAT, id), choice: 'take_over' })
    await rig.heal()
    const held = [store.getState().asks.map((ask) => ask.phase), rig.native.mode(process.id)]
    rig.pump(rig.worker.expire(id))
    await rig.heal()
    expect(held).toEqual([['taken_over'], 'user'])
    expect(process.client.task(RIG_CHAT)?.status).toBe('expired')
    expect([rig.results(id), store.getState().asks, rig.native.mode(process.id), modeOps(rig, process.id)]).toEqual([[], [], 'agent', ['takeOver', 'resume']])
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
    const cold = store.getState().mode
    store.viewMounted()
    await rig.settle()
    const read = store.getState().mode
    rig.native.touchPage(process.id)
    await rig.settle()
    const state = store.getState()
    expect([cold, read, state.mode, state.freeTakeOver, rig.native.mode(process.id)]).toEqual(['unknown', 'agent', 'user', true, 'user'])
  })

  it('a native mode call that throws at once still settles the mode call, so Take over comes back', async () => {
    const rig = track(createRig())
    const process = rig.process({ ui: false })
    const base = rig.native.modeFor(process.id)
    const native: AgentBrowserModeNative = {
      ...base,
      takeOver: () => {
        throw new TypeError('takeOver is not a function')
      },
    }
    const ui = uiFor(rig, process, { native })
    const link = await process.connect()
    if (link === null) throw new Error('the store attached no port')
    await rig.serverStart(process, link)
    ui.store.setChats([RIG_CHAT], RIG_CHAT)
    const id = rig.issue('request_handoff', HANDOFF_SEEDS.login)
    await rig.heal()
    ui.store.dispatch({ type: 'choose', key: askKey(RIG_CHAT, id), choice: 'take_over' })
    await rig.heal()
    const surface = surfaceOf(ui.store.getState())
    expect([ui.store.getState().modeCall, surface.kind === 'ask' ? [surface.ask.phase, surface.ask.notice, surface.choices] : null]).toEqual([
      null,
      ['asking', 'browser_not_ready', ['take_over', 'cannot', 'end']],
    ])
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
