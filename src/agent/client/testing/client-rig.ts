import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseContract, type AgentHello, type JsonObject, type TaskSettings, type TaskSpec, type TaskState } from '../../agent-contracts'
import { createAgentBrowser, type AgentBrowserNative } from '../../browser/agentBrowser'
import { buildLabContext } from '../../browser/lab'
import { goldenText } from '../../browser/testSupport'
import type { AgentClaim, AgentLink } from '../../../lib/chat/stream/ChatTransportSession'
import type { AppLifecycle } from '../../../lib/chat/stream/DirectChatSession'
import { createAgentClient } from '../agentClient'
import type { AgentClient, AgentUiPort, AnswerFor, ControlRequest, ControlTool } from '../api'
import { AGENT_CONTRACT } from '../contract'
import { openUserLedger, type UserLedger } from '../ledger'
import type { SqlPort } from '../sql'
import { createFakeNative, type FakeNative } from './fake-native'
import { createFakeWorker, type DeviceToolName, type FakeWorker, type WorkerOut } from './fake-worker'
import { createSharedLog, type SharedLog } from './log'
import { nodeSqlPort, type NodeSqlPort } from './sql-node'

export const RIG_CHAT = '5b1c7e0a-8d2f-4c3b-9a1e-0f6d2c4b8a10'
export const RIG_USER = 'user-1'
export const RIG_TASK = 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F'
const RIG_TARGET_URL = 'https://blinkit.com/prn/whey/prid/1'
export const RIG_SETTINGS: TaskSettings = { max_total_inr: 3000, auto_pick_address: false, auto_apply_coupon: false }
export const RIG_START_MS = 1_760_000_000_000

export function rigUuid(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
}

export function rigUuids(start: number): () => string {
  let next = start
  return () => rigUuid(next++)
}

export function rigSpec(taskId = RIG_TASK): TaskSpec {
  const context = buildLabContext(RIG_TARGET_URL, { taskId, executorId: rigUuid(1) })
  if (context === null) throw new Error('the lab context did not build')
  return context.spec
}

export function rigTask(overrides: Partial<TaskState> & { readonly executorId: string; readonly connectionId: string }): TaskState {
  const { executorId, connectionId, ...rest } = overrides
  const parsed = parseContract('TaskState', {
    task_id: RIG_TASK,
    revision: 3,
    contracts: AGENT_CONTRACT,
    status: 'running',
    spec: rigSpec(),
    settings: RIG_SETTINGS,
    step_count: 0,
    active_run_id: rigUuid(800_000),
    executor: { executor_id: executorId, connection_id: connectionId },
    pending: null,
    ...rest,
  })
  if (!parsed.ok) throw new Error(`the rig task fails TaskState: ${JSON.stringify(parsed.errors)}`)
  return parsed.value
}

export function rigResumeComplete(task: TaskState | null, status: 'ready' | 'contract_mismatch' = 'ready'): Record<string, unknown> {
  return { type: 'resume_complete', replayed_through: 0, resume_seq: 0, turn: null, agent: { status, contracts: AGENT_CONTRACT }, task }
}

export function rigDelivery(options: {
  readonly link: AgentLink
  readonly executorId: string
  readonly toolUseId: string
  readonly input: JsonObject
  readonly name?: DeviceToolName
  readonly pending?: boolean
  readonly taskId?: string
  readonly hash?: string
}): Record<string, unknown> {
  return {
    type: 'tool_use',
    seq: 7,
    block: { type: 'tool_use', id: options.toolUseId, name: options.name ?? 'browser_step', input: options.input },
    agent: {
      task_id: options.taskId ?? RIG_TASK,
      executor_id: options.executorId,
      connection_id: options.link.connectionId,
      contracts: { ...AGENT_CONTRACT, hash: options.hash ?? AGENT_CONTRACT.hash },
    },
    ...(options.pending === true ? { pending: true } : {}),
  }
}

export function rigPayload(text: string): unknown {
  const frame = parseContract('BuyingToolResultFrame', JSON.parse(text))
  if (!frame.ok) throw new Error('the text is not a BuyingToolResultFrame')
  return frame.value.content[0].content[0].json
}

export interface RigAsk {
  readonly request: ControlRequest
  readonly signal: AbortSignal
}

export type RigAnswers = { readonly [T in ControlTool]: (ask: RigAsk) => Promise<AnswerFor<T>> }

export function rigPort(answers: Partial<RigAnswers>): { readonly port: AgentUiPort; readonly asks: RigAsk[] } {
  const asks: RigAsk[] = []
  const unexpected = async (ask: RigAsk): Promise<never> => {
    throw new Error(`the rig port has no answer for ${ask.request.tool}`)
  }
  const all: RigAnswers = {
    confirm_listing: answers.confirm_listing ?? unexpected,
    request_handoff: answers.request_handoff ?? unexpected,
    stop_at_payment: answers.stop_at_payment ?? unexpected,
  }
  function answer<R extends ControlRequest>(request: R, signal: AbortSignal): Promise<AnswerFor<R['tool']>> {
    const tool: R['tool'] = request.tool
    const respond: RigAnswers[R['tool']] = all[tool]
    const ask = { request, signal }
    asks.push(ask)
    return respond(ask)
  }
  const port: AgentUiPort = { answer }
  return { port, asks }
}

export interface RigLink extends AgentLink {
  live: boolean
  readonly process: number
  readonly sent: string[]
  readonly replaced: string[]
}

export interface RigEvent {
  readonly event: string
  readonly fields: Record<string, unknown>
}

export interface RigProcess {
  readonly id: number
  readonly client: AgentClient
  readonly sql: NodeSqlPort
  readonly events: RigEvent[]
  readonly delivered: Record<string, unknown>[]
  readonly opened: string[]
  readonly refreshes: number[]
  connect(): Promise<RigLink | null>
  link(connectionId: string, chatId?: string): RigLink
  receive(link: AgentLink, frame: Record<string, unknown>): AgentClaim
  hello(): Promise<AgentHello>
  detachUi(): void
}

export interface RigProcessOptions {
  readonly wrapSql?: (port: NodeSqlPort) => SqlPort
  readonly wrapNative?: (native: AgentBrowserNative) => AgentBrowserNative
  readonly userId?: string
  readonly ui?: boolean
}

export interface RigSend {
  readonly process: number
  readonly connectionId: string
  readonly text: string
}

export interface Rig {
  readonly log: SharedLog
  readonly native: FakeNative
  readonly worker: FakeWorker
  readonly lifecycle: AppLifecycle
  readonly path: string
  now(): number
  advance(ms: number): void
  setForeground(foreground: boolean): void
  process(options?: RigProcessOptions): RigProcess
  seed(): Promise<UserLedger>
  kill(process: RigProcess): void
  drop(link: RigLink): void
  pump(out: readonly WorkerOut[]): void
  settle(): Promise<void>
  release(id?: string): Promise<void>
  heal(): Promise<void>
  drive<T>(promise: Promise<T>): Promise<T>
  serverGrant(process: RigProcess, link: RigLink): Promise<string>
  serverStart(process: RigProcess, link: RigLink): Promise<string>
  issue(name: DeviceToolName, input: unknown): string
  results(toolUseId: string): RigSend[]
  sends(type: string): RigSend[]
  dispose(): void
}

interface Route {
  readonly link: RigLink
  readonly process: RigProcess
}

function typeOf(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null && 'type' in value ? Reflect.get(value, 'type') : undefined
  } catch {
    return undefined
  }
}

function toolUseOf(text: string): unknown {
  const value: unknown = JSON.parse(text)
  return typeof value === 'object' && value !== null && 'tool_use_id' in value ? Reflect.get(value, 'tool_use_id') : undefined
}

export function createRig(): Rig {
  const dir = mkdtempSync(join(tmpdir(), 'agent-client-'))
  const path = join(dir, 'kyaloon-agent.db')
  const log = createSharedLog()
  const native = createFakeNative(log)
  let clock = RIG_START_MS
  const worker = createFakeWorker({ chatId: RIG_CHAT, newId: rigUuids(100_000), now: () => clock })
  const clientIds = rigUuids(1)
  const ports: NodeSqlPort[] = []
  const routes = new Map<string, Route>()
  const inbox: WorkerOut[] = []
  let processes = 0
  let foreground = true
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

  const makeLink = (process: number, connectionId: string, chatId: string, routed: boolean): RigLink => {
    const sent: string[] = []
    const replaced: string[] = []
    const link: RigLink = {
      chatId,
      connectionId,
      process,
      sent,
      replaced,
      live: true,
      replace(reason) {
        replaced.push(reason)
      },
      send(text) {
        if (!link.live) return false
        sent.push(text)
        log.push({ kind: 'send', process, connectionId, text })
        if (routed) inbox.push(...worker.receive(connectionId, text))
        return true
      },
    }
    return link
  }

  const deliver = (item: WorkerOut) => {
    const route = routes.get(item.connectionId)
    if (route === undefined || !route.link.live) return
    route.process.delivered.push(item.frame)
    route.process.client.receive(route.link, item.frame)
  }

  const settle = async (): Promise<void> => {
    for (let round = 0; round < 500; round += 1) {
      await new Promise<void>((resolve) => setImmediate(resolve))
      const items = inbox.splice(0)
      if (items.length === 0) return
      for (const item of items) deliver(item)
    }
    throw new Error('the rig did not settle in 500 rounds')
  }

  const connect = async (process: RigProcess): Promise<RigLink | null> => {
    const ready = worker.openSocket()
    const hello = await process.client.hello()
    const resume = hello === null ? { type: 'resume', last_seq: 0 } : { type: 'resume', last_seq: 0, agent: hello }
    const out = worker.receive(ready.connectionId, JSON.stringify(resume))
    const index = out.findIndex((item) => item.connectionId === ready.connectionId && item.frame['type'] === 'resume_complete')
    const complete = out[index]
    if (complete === undefined) throw new Error('the fake Worker sent no resume_complete')
    inbox.push(...out.slice(index + 1))
    if (hello === null) return null
    const link = makeLink(process.id, ready.connectionId, RIG_CHAT, true)
    routes.set(ready.connectionId, { link, process })
    process.client.receive(link, complete.frame)
    return link
  }

  const rig: Rig = {
    log,
    native,
    worker,
    lifecycle,
    path,
    now: () => clock,
    advance: (ms) => {
      clock += ms
    },
    setForeground: (value) => {
      foreground = value
      for (const listener of [...listeners]) listener(value)
    },
    process: (options = {}) => {
      processes += 1
      const id = processes
      const port = nodeSqlPort(path, log, id)
      ports.push(port)
      const events: RigEvent[] = []
      const delivered: Record<string, unknown>[] = []
      const opened: string[] = []
      const refreshes: number[] = []
      const base = native.forProcess(id)
      const client = createAgentClient({
        userId: options.userId ?? RIG_USER,
        sql: options.wrapSql === undefined ? port : options.wrapSql(port),
        browser: createAgentBrowser(options.wrapNative === undefined ? base : options.wrapNative(base)),
        lifecycle,
        newId: clientIds,
        now: () => clock,
        openChat: (chatId) => {
          opened.push(chatId)
        },
        refresh: () => {
          refreshes.push(clock)
        },
        log: (event, fields) => {
          events.push({ event, fields })
        },
      })
      const detachUi = options.ui === false ? () => undefined : client.attachUi(rigPort({}).port)
      const process: RigProcess = {
        id,
        client,
        detachUi,
        sql: port,
        events,
        delivered,
        opened,
        refreshes,
        connect: () => connect(process),
        link: (connectionId, chatId = RIG_CHAT) => makeLink(id, connectionId, chatId, false),
        receive: (link, frame) => client.receive(link, frame),
        hello: async () => {
          const hello = await client.hello()
          if (hello === null) throw new Error('the client gave no hello')
          return hello
        },
      }
      return process
    },
    seed: async () => {
      const port = nodeSqlPort(path, log, 0)
      ports.push(port)
      return openUserLedger(port, RIG_USER, clientIds, clock)
    },
    kill: (process) => {
      native.kill(process.id)
      process.sql.close()
      for (const [connectionId, route] of routes) {
        if (route.process !== process) continue
        route.link.live = false
        worker.closeSocket(connectionId)
      }
    },
    drop: (link) => {
      link.live = false
      worker.closeSocket(link.connectionId)
    },
    pump: (out) => {
      inbox.push(...out)
    },
    settle,
    release: async (id) => {
      native.release(id)
      await settle()
    },
    heal: async () => {
      for (let round = 0; round < 50; round += 1) {
        await settle()
        if (native.held() === 0) return
        native.release()
      }
      throw new Error('the rig did not heal in 50 rounds')
    },
    drive: async <T>(promise: Promise<T>): Promise<T> => {
      let done = false
      void promise.then(
        () => {
          done = true
        },
        () => {
          done = true
        },
      )
      for (let round = 0; round < 50; round += 1) {
        await settle()
        if (done) return promise
        if (native.held() === 0) throw new Error('the rig is stuck: no native call is held and the promise is open')
        native.release()
      }
      throw new Error('the rig did not finish in 50 rounds')
    },
    serverGrant: async (process, link) => {
      const hello = await process.hello()
      inbox.push(...worker.createTask(rigSpec()))
      await settle()
      const start = worker.taskState()?.pending?.tool_use_id
      if (start === undefined) throw new Error('the fake Worker has no pending Start')
      const request = { type: 'task_start', request_id: rigUuid(900_000), task_id: RIG_TASK, tool_use_id: start, executor_id: hello.executor_id, contracts: AGENT_CONTRACT, target_id: 't1', settings: RIG_SETTINGS }
      inbox.push(...worker.receive(link.connectionId, JSON.stringify(request)))
      await settle()
      return start
    },
    serverStart: async (process, link) => {
      const hello = await process.hello()
      const start = await rig.serverGrant(process, link)
      const loaded = parseContract('LoadUrlReply', JSON.parse(goldenText('LoadUrlReply.ok.json')))
      if (!loaded.ok) throw new Error('LoadUrlReply.ok.json fails its schema')
      const payload = { source: 'phone', tool_use_id: start, status: 'started', contracts: AGENT_CONTRACT, settings: RIG_SETTINGS, target_id: 't1', page: loaded.value.page }
      const result = {
        type: 'tool_result',
        turn_id: rigUuid(900_001),
        tool_use_id: start,
        agent: { task_id: RIG_TASK, executor_id: hello.executor_id },
        content: [{ type: 'tool_result', tool_use_id: start, content: [{ type: 'json', json: payload }] }],
      }
      inbox.push(...worker.receive(link.connectionId, JSON.stringify(result)))
      await settle()
      if (worker.taskState()?.status !== 'running') throw new Error('the server Start did not run the task')
      return start
    },
    issue: (name, input) => {
      const issued = worker.issue(name, input)
      inbox.push(...issued.out)
      return issued.toolUseId
    },
    results: (toolUseId) =>
      log.entries.flatMap((entry) =>
        entry.kind === 'send' && typeOf(entry.text) === 'tool_result' && toolUseOf(entry.text) === toolUseId
          ? [{ process: entry.process, connectionId: entry.connectionId, text: entry.text }]
          : [],
      ),
    sends: (type) =>
      log.entries.flatMap((entry) => (entry.kind === 'send' && typeOf(entry.text) === type ? [{ process: entry.process, connectionId: entry.connectionId, text: entry.text }] : [])),
    dispose: () => {
      for (const port of ports) port.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
  return rig
}
