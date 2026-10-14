import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import fc from 'fast-check'
import { FINAL_TASK_STATUSES, parseContract, type JsonObject, type TaskStatus } from '../../agent-contracts'
import { createAgentBrowser, type AgentBrowserNative } from '../../browser/agentBrowser'
import type { AgentLink } from '../../../lib/chat/stream/ChatTransportSession'
import type { AppLifecycle } from '../../../lib/chat/stream/DirectChatSession'
import { createAgentClient } from '../agentClient'
import type { AgentClient, AnswerFor, ControlTool, StartOutcome } from '../api'
import type { SqlPort } from '../sql'
import { RIG_CHAT, RIG_SETTINGS, RIG_START_MS, RIG_USER, rigPort, rigSpec, rigUuid, type RigAsk } from './client-rig'
import { createFakeNative, type FakeNative } from './fake-native'
import { createFakeWorker, type DeviceToolName, type FakeWorker, type WorkerOut } from './fake-worker'
import { createSharedLog, type SharedLog } from './log'
import { nodeSqlPort, type NodeSqlPort } from './sql-node'

export interface CallSeed {
  readonly name: DeviceToolName
  readonly input: JsonObject
}

export type KillEdge = 'after' | 'before'

export type WorldFailure = 'busy' | 'no_view' | 'invalid_reply'

export type Command =
  | { readonly kind: 'issue'; readonly call: CallSeed }
  | { readonly kind: 'start' }
  | { readonly kind: 'cancel_start' }
  | { readonly kind: 'reply'; readonly pick: number }
  | { readonly kind: 'lose_ack' }
  | { readonly kind: 'drop_socket'; readonly halfOpen: boolean }
  | { readonly kind: 'reconnect' }
  | { readonly kind: 'kill'; readonly afterWrites: number; readonly edge: KillEdge }
  | { readonly kind: 'touch'; readonly afterAction: number }
  | { readonly kind: 'background'; readonly on: boolean }
  | { readonly kind: 'answer'; readonly pick: number; readonly choice: number }
  | { readonly kind: 'fail'; readonly code: WorldFailure }
  | { readonly kind: 'heal' }

export const STEP_CLICK: CallSeed = { name: 'browser_step', input: { status_line: 'Open the product', actions: [{ type: 'click', ref: 3 }] } }
export const STEP_SCROLL: CallSeed = { name: 'browser_step', input: { status_line: 'Scroll down', actions: [{ type: 'scroll', direction: 'down' }] } }
export const STEP_NAVIGATE: CallSeed = { name: 'browser_step', input: { status_line: 'Go to the store', actions: [{ type: 'navigate', target_id: 't1' }] } }
export const STEP_READ: CallSeed = {
  name: 'browser_step',
  input: { status_line: 'Read the page and scroll', actions: [{ type: 'get_page_info' }, { type: 'scroll', direction: 'down' }] },
}
export const STEP_FOUR: CallSeed = {
  name: 'browser_step',
  input: {
    status_line: 'Tap the button four times',
    actions: [
      { type: 'click', ref: 3 },
      { type: 'click', ref: 3 },
      { type: 'click', ref: 3 },
      { type: 'click', ref: 3 },
    ],
  },
}
export const STEP_UNKNOWN_TARGET: CallSeed = { name: 'browser_step', input: { status_line: 'Open another store', actions: [{ type: 'navigate', target_id: 'zz' }] } }

export const STEP_SEEDS: readonly CallSeed[] = [STEP_CLICK, STEP_SCROLL, STEP_NAVIGATE, STEP_READ, STEP_FOUR, STEP_UNKNOWN_TARGET]

export const CONFIRM_PACK: CallSeed = {
  name: 'confirm_listing',
  input: { status_line: 'Check the pack size', verdict: 'different_pack', evidence: 'The page shows a 2 kg pack.' },
}
export const CONFIRM_EXACT: CallSeed = { name: 'confirm_listing', input: { status_line: 'Confirm the listing', verdict: 'exact', evidence: 'The title and the pack match.' } }
export const HANDOFF_LOGIN: CallSeed = { name: 'request_handoff', input: { status_line: 'Log in to continue', kind: 'login', reason: 'The store asks for a login.' } }
export const PAYMENT_STOP: CallSeed = {
  name: 'stop_at_payment',
  input: { summary_line: 'Pay for the whey', lines: [{ title: 'Whey protein 1 kg', quantity: 1, unit_price_inr: 2499, line_total_inr: 2499 }], total_inr: 2499 },
}

export const CONTROL_SEEDS: readonly CallSeed[] = [CONFIRM_PACK, CONFIRM_EXACT, HANDOFF_LOGIN, PAYMENT_STOP]

const CONFIRM: readonly AnswerFor<'confirm_listing'>[] = [
  { tool: 'confirm_listing', decision: 'user_accepted' },
  { tool: 'confirm_listing', decision: 'user_rejected' },
]
const HANDOFF: readonly AnswerFor<'request_handoff'>[] = [
  { tool: 'request_handoff', outcome: 'resolved', user_ms: 1200 },
  { tool: 'request_handoff', outcome: 'declined', user_ms: 800 },
]
const PAYMENT: readonly AnswerFor<'stop_at_payment'>[] = [
  { tool: 'stop_at_payment', outcome: 'user_says_not_ordered' },
  { tool: 'stop_at_payment', outcome: 'abandoned' },
]

export interface SendAttempt {
  readonly process: number
  readonly connectionId: string
  readonly type: unknown
  readonly toolUseId: unknown
  readonly text: string
  readonly live: boolean
  readonly ready: boolean
}

export interface WorldRow {
  readonly toolUseId: string
  readonly frame: string | null
  readonly settled: string | null
}

export interface WorldReport {
  readonly p1: readonly string[]
  readonly p2: readonly string[]
  readonly p3: readonly string[]
  readonly p4: readonly string[]
  readonly p5: readonly string[]
  readonly faults: readonly string[]
}

export const CLEAN: WorldReport = { p1: [], p2: [], p3: [], p4: [], p5: [], faults: [] }

export interface World {
  readonly log: SharedLog
  readonly native: FakeNative
  readonly worker: FakeWorker
  run(commands: readonly Command[]): Promise<void>
  check(): Promise<WorldReport>
  calls(name?: DeviceToolName | 'start_purchase_task'): readonly string[]
  processes(): number
  writes(): number
  results(toolUseId: string): readonly SendAttempt[]
  rows(): WorldRow[]
  dispose(): Promise<void>
}

export interface ScriptOptions {
  readonly minCalls: number
  readonly maxCalls: number
  readonly maxFaultsPerCall: number
  readonly seeds: readonly CallSeed[]
}

const FAULT: fc.Arbitrary<Command> = fc.oneof(
  { weight: 6, arbitrary: fc.nat(7).map((pick): Command => ({ kind: 'reply', pick })) },
  { weight: 2, arbitrary: fc.constant<Command>({ kind: 'lose_ack' }) },
  { weight: 2, arbitrary: fc.boolean().map((halfOpen): Command => ({ kind: 'drop_socket', halfOpen })) },
  { weight: 2, arbitrary: fc.constant<Command>({ kind: 'reconnect' }) },
  { weight: 2, arbitrary: fc.tuple(fc.nat(8), fc.boolean()).map(([afterWrites, before]): Command => ({ kind: 'kill', afterWrites, edge: before ? 'before' : 'after' })) },
  { weight: 1, arbitrary: fc.integer({ min: 0, max: 4 }).map((afterAction): Command => ({ kind: 'touch', afterAction })) },
  { weight: 1, arbitrary: fc.boolean().map((on): Command => ({ kind: 'background', on })) },
  { weight: 3, arbitrary: fc.tuple(fc.nat(3), fc.nat(2)).map(([pick, choice]): Command => ({ kind: 'answer', pick, choice })) },
  { weight: 1, arbitrary: fc.constantFrom<WorldFailure>('busy', 'no_view', 'invalid_reply').map((code): Command => ({ kind: 'fail', code })) },
  { weight: 1, arbitrary: fc.constant<Command>({ kind: 'start' }) },
  { weight: 1, arbitrary: fc.constant<Command>({ kind: 'cancel_start' }) },
  { weight: 1, arbitrary: fc.constant<Command>({ kind: 'heal' }) },
)

export function arbScript(options: ScriptOptions): fc.Arbitrary<Command[]> {
  const issue = fc.constantFrom(...options.seeds).map((call): Command => ({ kind: 'issue', call }))
  return fc
    .array(fc.tuple(issue, fc.array(FAULT, { maxLength: options.maxFaultsPerCall })), { minLength: options.minCalls, maxLength: options.maxCalls })
    .map((slots) => slots.flatMap(([first, rest]) => [first, ...rest]))
}

interface Shell {
  readonly id: number
  readonly port: NodeSqlPort
  alive: boolean
  link: WorldLink | null
  wantsChat: boolean
}

interface Proc extends Shell {
  readonly client: AgentClient
}

interface WorldLink extends AgentLink {
  readonly process: number
  phoneOpen: boolean
  workerOpen: boolean
  ready: boolean
}

type HeldOp = 'step' | 'observe' | 'loadUrl'

interface HeldNative {
  readonly process: number
  readonly op: HeldOp
  readonly id: string | null
}

interface OpenAsk {
  readonly process: number
  respond(choice: number): void
}

interface StartFlight {
  readonly process: number
  readonly toolUseId: string
  outcome: StartOutcome | null
}

interface ArmedKill {
  process: number | null
  readonly at: number
  readonly edge: KillEdge
}

const TASK_PREFIX = 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E'
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const ALLOWED_ANSWERS: ReadonlySet<string> = new Set(['accepted', 'duplicate', 'executor_mismatch'])

function worldTaskId(n: number): string {
  return `${TASK_PREFIX}${CROCKFORD.charAt(Math.floor(n / 32) % 32)}${CROCKFORD.charAt(n % 32)}`
}

function sequence(start: number): () => string {
  let next = start
  return () => rigUuid(next++)
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Reflect.get(value, key) : undefined
}

function parsed(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text)
    return value
  } catch {
    return undefined
  }
}

function payloadOf(text: string): unknown {
  const content = field(parsed(text), 'content')
  const outer = Array.isArray(content) ? content[0] : undefined
  const inner = field(outer, 'content')
  return field(Array.isArray(inner) ? inner[0] : undefined, 'json')
}

function isFinal(status: TaskStatus): boolean {
  return FINAL_TASK_STATUSES.includes(status)
}

function never<T>(): Promise<T> {
  return new Promise<T>(() => {})
}

function nativeId(op: HeldOp, json: string): string | null {
  const value = field(parsed(json), op === 'step' ? 'tool_use_id' : op === 'loadUrl' ? 'request_id' : 'task_id')
  return typeof value === 'string' ? value : null
}

function bump(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1)
}

export interface WorldOptions {
  readonly sqlTicks?: number
}

export function createWorld(options: WorldOptions = {}): World {
  const sqlTicks = options.sqlTicks ?? 0
  let sqlInFlight = 0
  const dir = mkdtempSync(join(tmpdir(), 'agent-world-'))
  const path = join(dir, 'kyaloon-agent.db')
  const log = createSharedLog()
  const native = createFakeNative(log)
  let clock = RIG_START_MS
  const worker = createFakeWorker({ chatId: RIG_CHAT, newId: sequence(100_000), now: () => clock })
  const clientIds = sequence(1)
  const procs: Proc[] = []
  const links = new Map<string, { readonly link: WorldLink; readonly proc: Proc }>()
  const inbox: WorkerOut[] = []
  const held = new Set<HeldNative>()
  const flights: StartFlight[] = []
  const attempts: SendAttempt[] = []
  const early: string[] = []
  const faults: string[] = []
  const calls: Array<{ readonly id: string; readonly name: DeviceToolName | 'start_purchase_task' }> = []
  let asks: OpenAsk[] = []
  let armed: ArmedKill | null = null
  let foreground = true
  let deferred = false
  let tasks = 0
  const listeners = new Set<(foreground: boolean) => void>()
  const lifecycle: AppLifecycle = {
    isForeground: () => foreground,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }

  const live = (): Proc | null => {
    const last = procs[procs.length - 1]
    return last !== undefined && last.alive ? last : null
  }
  const aliveId = (id: number): boolean => procs.some((proc) => proc.id === id && proc.alive)
  const heldNow = (): HeldNative[] => [...held].filter((entry) => aliveId(entry.process))
  const asksNow = (): OpenAsk[] => asks.filter((ask) => aliveId(ask.process))

  const die = (shell: Shell): void => {
    if (!shell.alive) return
    shell.alive = false
    if (armed !== null && armed.process === shell.id) armed = null
    native.kill(shell.id)
    shell.port.close()
    const link = shell.link
    if (link !== null) {
      link.phoneOpen = false
      link.workerOpen = false
      worker.closeSocket(link.connectionId)
    }
    asks = asks.filter((ask) => ask.process !== shell.id)
    for (const entry of [...held]) if (entry.process === shell.id) held.delete(entry)
  }

  const fires = (shell: Shell, edge: KillEdge): boolean => armed !== null && armed.process === shell.id && armed.edge === edge && shell.port.writes >= armed.at

  const later = <T>(shell: Shell, value: Promise<T>): Promise<T> => {
    if (sqlTicks === 0) return value
    sqlInFlight += 1
    return new Promise<T>((resolve, reject) => {
      let left = sqlTicks
      const tick = (): void => {
        left -= 1
        if (left > 0) {
          setImmediate(tick)
          return
        }
        sqlInFlight -= 1
        if (shell.alive) value.then(resolve, reject)
      }
      setImmediate(tick)
    })
  }

  const killable = (shell: Shell): SqlPort => ({
    run(statement, params) {
      if (!shell.alive) return never()
      if (fires(shell, 'before')) {
        die(shell)
        return never()
      }
      const result = shell.port.run(statement, params)
      if (fires(shell, 'after')) {
        die(shell)
        return never()
      }
      return later(shell, result)
    },
    all(statement, params) {
      return shell.alive ? later(shell, shell.port.all(statement, params)) : never()
    },
  })

  const tracked = (id: number, base: AgentBrowserNative): AgentBrowserNative => {
    const hold =
      (op: HeldOp, call: (json: string) => Promise<string>) =>
      (json: string): Promise<string> => {
        const entry: HeldNative = { process: id, op, id: nativeId(op, json) }
        held.add(entry)
        const reply = call(json)
        void reply.then(
          () => held.delete(entry),
          () => held.delete(entry),
        )
        return reply
      }
    return {
      configureTask: (json) => base.configureTask(json),
      loadUrl: hold('loadUrl', (json) => base.loadUrl(json)),
      observe: hold('observe', (json) => base.observe(json)),
      step: hold('step', (json) => base.step(json)),
      cancel: (json) => base.cancel(json),
      clearTask: (json) => base.clearTask(json),
      getMode: () => base.getMode(),
    }
  }

  const waiting =
    <T extends ControlTool>(process: number, table: readonly AnswerFor<T>[]) =>
    (ask: RigAsk): Promise<AnswerFor<T>> =>
      new Promise<AnswerFor<T>>((resolve, reject) => {
        if (ask.signal.aborted) {
          reject(new Error('the ask was aborted'))
          return
        }
        const entry: OpenAsk = {
          process,
          respond: (choice) => {
            asks = asks.filter((open) => open !== entry)
            const answer = table[choice]
            if (answer === undefined) reject(new Error('the user dismissed the sheet'))
            else resolve(answer)
          },
        }
        asks.push(entry)
        ask.signal.addEventListener(
          'abort',
          () => {
            asks = asks.filter((open) => open !== entry)
            reject(new Error('the ask was aborted'))
          },
          { once: true },
        )
      })

  const spawn = (): Proc => {
    const id = procs.length + 1
    const shell: Shell = { id, port: nodeSqlPort(path, log, id), alive: true, link: null, wantsChat: false }
    if (armed !== null && armed.process === null) armed.process = id
    const client = createAgentClient({
      userId: RIG_USER,
      sql: killable(shell),
      browser: createAgentBrowser(tracked(id, native.forProcess(id))),
      lifecycle,
      newId: clientIds,
      now: () => clock,
      openChat: (chatId) => {
        if (chatId === RIG_CHAT) shell.wantsChat = true
      },
      refresh: () => {
        shell.wantsChat = true
      },
      log: (event, fields) => {
        if (event === 'agent_client.halted' && shell.alive) faults.push(`process ${id} halted: ${JSON.stringify(fields)}`)
      },
    })
    const proc: Proc = Object.assign(shell, { client })
    client.attachUi(rigPort({ confirm_listing: waiting(id, CONFIRM), request_handoff: waiting(id, HANDOFF), stop_at_payment: waiting(id, PAYMENT) }).port)
    procs.push(proc)
    return proc
  }

  const makeLink = (proc: Proc, connectionId: string): WorldLink => {
    const link: WorldLink = {
      chatId: RIG_CHAT,
      connectionId,
      process: proc.id,
      phoneOpen: true,
      workerOpen: true,
      ready: false,
      get live() {
        return link.phoneOpen && proc.alive && proc.link === link
      },
      replace() {
        if (!link.live) return
        worker.closeSocket(connectionId)
        link.workerOpen = false
        link.phoneOpen = false
        proc.wantsChat = true
      },
      send(text) {
        const frame = parsed(text)
        const open = link.live
        attempts.push({ process: proc.id, connectionId, type: field(frame, 'type'), toolUseId: field(frame, 'tool_use_id'), text, live: open, ready: link.ready })
        if (!open) return false
        log.push({ kind: 'send', process: proc.id, connectionId, text })
        inbox.push(...worker.receive(connectionId, text))
        const code = worker.closeCode(connectionId)
        if (code !== null) {
          faults.push(`the Worker closed ${connectionId} with ${code} after a ${String(field(frame, 'type'))} frame`)
          link.phoneOpen = false
          link.workerOpen = false
        }
        return true
      },
    }
    return link
  }

  const deliver = (item: WorkerOut): void => {
    const route = links.get(item.connectionId)
    if (route === undefined || !route.link.live) return
    if (!route.link.ready) early.push(`${String(item.frame['type'])} reached the agent on ${item.connectionId} before its resume_complete`)
    route.proc.client.receive(route.link, item.frame)
  }

  const settle = async (): Promise<void> => {
    for (let round = 0; round < 5000; round += 1) {
      await new Promise<void>((resolve) => setImmediate(resolve))
      const items = inbox.splice(0)
      if (items.length === 0 && sqlInFlight === 0) return
      for (const item of items) deliver(item)
    }
    throw new Error('the world did not settle in 5000 rounds')
  }

  const connect = async (proc: Proc): Promise<void> => {
    if (!proc.alive) return
    if (!foreground) {
      deferred = true
      return
    }
    const old = proc.link
    if (old !== null) {
      old.phoneOpen = false
      old.workerOpen = false
      worker.closeSocket(old.connectionId)
    }
    proc.link = null
    const hello = await proc.client.hello()
    if (!proc.alive || hello === null) return
    const ready = worker.openSocket()
    const connectionId = ready.connectionId
    const out = worker.receive(connectionId, JSON.stringify({ type: 'resume', last_seq: 0, agent: hello }))
    const index = out.findIndex((item) => item.connectionId === connectionId && item.frame['type'] === 'resume_complete')
    const complete = out[index]
    if (complete === undefined) throw new Error('the fake Worker sent no resume_complete')
    const link = makeLink(proc, connectionId)
    links.set(connectionId, { link, proc })
    proc.link = link
    link.ready = field(field(complete.frame, 'agent'), 'status') === 'ready'
    inbox.push(...out.slice(index + 1))
    proc.client.receive(link, complete.frame)
  }

  const ensureProcess = async (): Promise<Proc> => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const current = live()
      if (current !== null) return current
      const next = spawn()
      await settle()
      if (next.alive && next.wantsChat) await connect(next)
      await settle()
    }
    throw new Error('the world could not start a live process')
  }

  const setForeground = async (value: boolean): Promise<void> => {
    if (foreground === value) return
    foreground = value
    for (const listener of [...listeners]) listener(value)
    if (!value) return
    const proc = live()
    const replace = proc !== null && (deferred || (proc.link?.live === true && proc.link.ready && proc.client.holds(RIG_CHAT)))
    deferred = false
    if (replace && proc !== null) await connect(proc)
  }

  const ensureLink = async (proc: Proc): Promise<boolean> => {
    await setForeground(true)
    if (!(proc.link?.live === true && proc.link.ready && proc.link.workerOpen)) await connect(proc)
    await settle()
    return proc.alive && proc.link?.live === true && proc.link.ready
  }

  const press = (proc: Proc, toolUseId: string): StartFlight => {
    const flight: StartFlight = { process: proc.id, toolUseId, outcome: null }
    flights.push(flight)
    void proc.client.start({ chatId: RIG_CHAT, toolUseId, targetId: 't1', settings: RIG_SETTINGS }).then((outcome) => {
      flight.outcome = outcome
    })
    return flight
  }

  const flightOf = (proc: Proc, toolUseId: string): StartFlight | undefined =>
    flights.find((flight) => flight.process === proc.id && flight.toolUseId === toolUseId && flight.outcome === null)

  const createTask = async (proc: Proc): Promise<void> => {
    if (!(await ensureLink(proc))) return
    const out = worker.createTask(rigSpec(worldTaskId(tasks)))
    tasks += 1
    const start = worker.taskState()?.pending?.tool_use_id
    if (start !== undefined) calls.push({ id: start, name: 'start_purchase_task' })
    inbox.push(...out)
    await settle()
  }

  const driveStart = async (proc: Proc, toolUseId: string, granted: boolean): Promise<void> => {
    if (!(await ensureLink(proc))) return
    let flight = flightOf(proc, toolUseId)
    if (flight === undefined) {
      if (granted) {
        await connect(proc)
        await settle()
        return
      }
      flight = press(proc, toolUseId)
    }
    for (let round = 0; round < 20; round += 1) {
      await settle()
      if (flight.outcome !== null || !proc.alive || heldNow().length === 0) return
      native.release()
    }
  }

  const healed = (): boolean => worker.openCalls().length === 0 && heldNow().length === 0 && asksNow().length === 0 && rows().every((row) => row.settled !== null)

  const heal = async (): Promise<void> => {
    await setForeground(true)
    let fresh = true
    for (let round = 0; round < 30; round += 1) {
      clock += 1000
      const proc = await ensureProcess()
      if (fresh || !(proc.link?.live === true && proc.link.ready)) await connect(proc)
      fresh = false
      await settle()
      for (const ask of asksNow()) ask.respond(0)
      native.release()
      await settle()
      if (healed()) return
      if (heldNow().length > 0 || asksNow().length > 0) continue
      const task = worker.taskState()
      const pending = task?.pending
      if (task !== null && task.status === 'created' && pending?.phase === 'start' && task.start_grant === undefined && flightOf(proc, pending.tool_use_id) === undefined) {
        press(proc, pending.tool_use_id)
      } else {
        fresh = true
      }
    }
  }

  const ensureRunning = async (): Promise<void> => {
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const proc = await ensureProcess()
      const task = worker.taskState()
      if (task !== null && task.status === 'running' && worker.openCalls().length === 0) return
      if (task === null || isFinal(task.status)) {
        await createTask(proc)
        continue
      }
      const pending = task.pending
      if (task.status === 'created' && pending?.phase === 'start') {
        await driveStart(proc, pending.tool_use_id, task.start_grant !== undefined)
        continue
      }
      await heal()
    }
    throw new Error(`the world could not reach a running task: status ${String(worker.taskState()?.status)}, open calls ${worker.openCalls().join(',')}, faults ${faults.join('; ')}`)
  }

  const issue = async (call: CallSeed): Promise<void> => {
    await ensureRunning()
    const issued = worker.issue(call.name, call.input)
    if (!worker.openCalls().includes(issued.toolUseId)) throw new Error(`the fake Worker did not open ${issued.toolUseId}`)
    calls.push({ id: issued.toolUseId, name: call.name })
    inbox.push(...issued.out)
  }

  const startCommand = async (): Promise<void> => {
    const proc = await ensureProcess()
    const task = worker.taskState()
    if (task === null || isFinal(task.status)) await createTask(proc)
    const current = worker.taskState()
    const pending = current?.pending
    if (current === null || current.status !== 'created' || pending?.phase !== 'start' || current.start_grant !== undefined) return
    if (flightOf(proc, pending.tool_use_id) === undefined) press(proc, pending.tool_use_id)
  }

  const kill = (afterWrites: number, edge: KillEdge): void => {
    const current = live()
    if (afterWrites === 0 && edge === 'after') {
      if (current !== null) die(current)
      else armed = { process: null, at: 0, edge: 'before' }
      return
    }
    armed = { process: current?.id ?? null, at: (current?.port.writes ?? 0) + afterWrites, edge }
  }

  const apply = async (command: Command): Promise<void> => {
    clock += 2000
    switch (command.kind) {
      case 'issue':
        await issue(command.call)
        break
      case 'start':
        await startCommand()
        break
      case 'cancel_start': {
        const proc = live()
        const pending = worker.taskState()?.pending
        if (proc !== null && pending?.phase === 'start') void proc.client.cancelStart(RIG_CHAT, pending.tool_use_id)
        break
      }
      case 'reply': {
        const candidates = heldNow()
        const chosen = candidates[command.pick % Math.max(candidates.length, 1)]
        if (chosen !== undefined) native.release(chosen.id ?? undefined)
        break
      }
      case 'lose_ack':
        worker.loseNextAck()
        break
      case 'drop_socket': {
        const link = live()?.link
        if (link === null || link === undefined || !link.phoneOpen) break
        worker.closeSocket(link.connectionId)
        link.workerOpen = false
        if (!command.halfOpen) link.phoneOpen = false
        break
      }
      case 'reconnect':
        await connect(await ensureProcess())
        break
      case 'kill':
        kill(command.afterWrites, command.edge)
        break
      case 'touch':
        native.touch(command.afterAction)
        break
      case 'background':
        await setForeground(!command.on)
        break
      case 'answer': {
        const open = asksNow()
        open[command.pick % Math.max(open.length, 1)]?.respond(command.choice)
        break
      }
      case 'fail':
        native.failNext(command.code)
        break
      case 'heal':
        await heal()
        break
    }
    await settle()
    if (procs.length > 0 && live() === null) await ensureProcess()
    await settle()
  }

  const rows = (): WorldRow[] => {
    if (!existsSync(path)) return []
    const db = new DatabaseSync(path)
    try {
      if (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_call'").all().length === 0) return []
      return db
        .prepare('SELECT tool_use_id, frame_json, settled FROM agent_call ORDER BY received_at, tool_use_id')
        .all()
        .map((row) => ({
          toolUseId: String(row['tool_use_id']),
          frame: typeof row['frame_json'] === 'string' ? row['frame_json'] : null,
          settled: typeof row['settled'] === 'string' ? row['settled'] : null,
        }))
    } finally {
      db.close()
    }
  }

  const check = async (): Promise<WorldReport> => {
    await settle()
    const table = rows()
    const byTool = new Map(table.map((row) => [row.toolUseId, row]))
    const requests = new Map<string, string>()
    for (const attempt of attempts) {
      if (attempt.type !== 'task_start') continue
      const frame = parsed(attempt.text)
      const requestId = field(frame, 'request_id')
      const toolUseId = field(frame, 'tool_use_id')
      if (typeof requestId === 'string' && typeof toolUseId === 'string') requests.set(requestId, toolUseId)
    }
    const startOf = (requestId: string | null): string => (requestId === null ? 'an unknown request' : (requests.get(requestId) ?? `request ${requestId}`))

    const p1: string[] = []
    const steps = new Map<string, number>()
    const loads = new Map<string, number>()
    for (const entry of log.entries) {
      if (entry.kind !== 'native') continue
      if (entry.op === 'step') bump(steps, entry.id ?? 'a step with no id')
      if (entry.op === 'loadUrl') bump(loads, startOf(entry.id))
    }
    for (const [id, count] of steps) if (count > 1) p1.push(`${id} ran native step ${count} times`)
    for (const [id, count] of loads) if (count > 1) p1.push(`${id} ran native loadUrl ${count} times`)

    const p2: string[] = []
    const texts = new Map<string, Set<string>>()
    for (const attempt of attempts) {
      if (attempt.type !== 'tool_result' || typeof attempt.toolUseId !== 'string') continue
      texts.set(attempt.toolUseId, (texts.get(attempt.toolUseId) ?? new Set<string>()).add(attempt.text))
    }
    for (const [id, set] of texts) {
      if (set.size > 1) p2.push(`${id} went out with ${set.size} different texts`)
      const stored = byTool.get(id)?.frame ?? null
      if (stored === null) p2.push(`${id} went out but the ledger holds no frame for it`)
      else if (![...set].every((text) => text === stored)) p2.push(`${id} went out with a text that is not the stored frame`)
    }

    const p3: string[] = []
    const storedTexts = new Set<string>()
    const claimed = new Set<string>()
    for (const entry of log.entries) {
      if (entry.kind === 'sql') {
        const tool = entry.params[2]
        if (entry.sql.startsWith('INSERT INTO agent_call') && entry.sql.endsWith('ON CONFLICT DO NOTHING') && typeof tool === 'string') claimed.add(tool)
        for (const param of entry.params) if (typeof param === 'string' && param.startsWith('{"type":"tool_result"')) storedTexts.add(param)
      } else if (entry.kind === 'send') {
        if (field(parsed(entry.text), 'type') === 'tool_result' && !storedTexts.has(entry.text)) p3.push(`process ${entry.process} sent a tool_result before any SQL write stored its text`)
      } else if (entry.op === 'step' && (entry.id === null || !claimed.has(entry.id))) {
        p3.push(`process ${entry.process} ran native step for ${String(entry.id)} before its claim write`)
      } else if (entry.op === 'loadUrl' && !claimed.has(startOf(entry.id))) {
        p3.push(`process ${entry.process} ran native loadUrl for ${startOf(entry.id)} before its claim write`)
      }
    }

    const p4: string[] = []
    for (const id of worker.openCalls()) p4.push(`the fake Worker still waits on ${id}`)
    for (const { id } of calls) {
      const answers = worker.dispositions(id)
      const accepted = answers.filter((answer) => answer === 'accepted').length
      if (accepted !== 1) p4.push(`${id} has ${accepted} accepted answers: ${answers.join(',')}`)
      const odd = answers.filter((answer) => !ALLOWED_ANSWERS.has(answer))
      if (odd.length > 0) p4.push(`${id} got ${odd.join(',')}`)
      const payloads = worker.acceptedPayloads(id)
      const row = byTool.get(id)
      if (row === undefined || row.frame === null) {
        if (accepted > 0) p4.push(`${id} was accepted but the ledger holds no frame for it`)
      } else if (payloads.length === 1 && JSON.stringify(payloadOf(row.frame)) !== JSON.stringify(payloads[0])) {
        p4.push(`${id} was accepted with a payload that is not the stored frame`)
      }
    }
    for (const row of table) if (row.settled === null) p4.push(`the ledger row ${row.toolUseId} has no settlement`)

    const perLink = new Map<string, number>()
    for (const attempt of attempts) {
      if (attempt.type !== 'tool_result' || !attempt.live) continue
      const turnId = field(parsed(attempt.text), 'turn_id')
      perLink.set(`${attempt.connectionId} ${String(turnId)}`, (perLink.get(`${attempt.connectionId} ${String(turnId)}`) ?? 0) + 1)
    }
    const repeats = [...perLink].filter(([, count]) => count > 1).map(([key, count]) => `the submission ${key} went out ${count} times on one link (N21-D17)`)

    const p5: string[] = [...early]
    for (const attempt of attempts) {
      if (attempt.type === 'tool_result' && !(attempt.live && attempt.ready)) {
        p5.push(`process ${attempt.process} tried a tool_result for ${String(attempt.toolUseId)} on ${attempt.connectionId} with live ${attempt.live} and ready ${attempt.ready}`)
      }
    }
    return { p1, p2, p3, p4, p5, faults: [...faults, ...repeats] }
  }

  return {
    log,
    native,
    worker,
    run: async (commands) => {
      for (const command of commands) await apply(command)
    },
    check,
    calls: (name) => calls.filter((call) => name === undefined || call.name === name).map((call) => call.id),
    processes: () => procs.length,
    writes: () => log.entries.filter((entry) => entry.kind === 'sql').length,
    results: (toolUseId) => attempts.filter((attempt) => attempt.type === 'tool_result' && attempt.toolUseId === toolUseId && attempt.live),
    rows,
    dispose: async () => {
      for (const proc of procs) await proc.client.stop({ forget: false })
      native.release()
      await settle()
      for (const proc of procs) proc.port.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

export function stepStatuses(text: string): Array<[string, string | null]> {
  const result = parseContract('StepResult', payloadOf(text))
  if (!result.ok) throw new Error('the frame does not hold a StepResult')
  return result.value.results.map((item) => [item.status, item.reason ?? null])
}

export function payloadText(text: string): unknown {
  return payloadOf(text)
}
