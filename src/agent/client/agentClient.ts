import {
  BuyingErrorCode,
  ChatErrorCode,
  FINAL_TASK_STATUSES,
  HEARTBEAT_INTERVAL_MS,
  OBSERVATION_MAX_UNITS,
  canonicalJson,
  decideDeliveryHandling,
  normalizeUuid,
  parseContract,
  type ContractResult,
  type DeviceDelivery,
  type PageSnapshot,
  type StartGrantFacts,
  type TaskStartGranted,
  type TaskState,
  type TaskStatus,
} from '../agent-contracts'
import { AgentBrowserError, type AgentBrowser } from '../browser/agentBrowser'
import type { AgentClaim, AgentLink } from '../../lib/chat/stream/ChatTransportSession'
import type { AppLifecycle } from '../../lib/chat/stream/DirectChatSession'
import type { AgentClient, AgentPhase, AgentUiPort, CancelStartOutcome, ControlTool, StartOutcome, StepView } from './api'
import { holdForAgent } from './call-hold'
import { AGENT_CONTRACT } from './contract'
import { RECENT_CHAT_MS, openUserLedger, type CallKey, type CallRecord, type Receipt, type Settlement, type StoredFrame, type UserLedger } from './ledger'
import { LOAD_DEADLINE_MS, OBSERVE_DEADLINE_MS, buildResultFrame, nativeContext, stepOutcomeOf, toStepRequest, type CallBase, type HeldCall, type StepOutcome, type UnknownReason } from './results'
import type { SqlPort } from './sql'

export interface AgentDeps {
  readonly userId: string
  readonly sql: SqlPort
  readonly browser: AgentBrowser
  readonly lifecycle: AppLifecycle
  readonly newId: () => string
  readonly now: () => number
  readonly openChat: (chatId: string) => void
  readonly refresh: () => void
  readonly log: (event: string, fields: Record<string, unknown>) => void
}

export const HELLO_TIMEOUT_MS = 2000
export const START_TIMEOUT_MS = 30_000
export const ACK_TIMEOUT_MS = 20_000

const CHAT_CODES: ReadonlySet<string> = new Set(ChatErrorCode.options)
const BUYING_ONLY: ReadonlySet<string> = new Set(BuyingErrorCode.options.filter((code) => !CHAT_CODES.has(code)))

const ERROR_SETTLEMENT: Partial<Record<BuyingErrorCode, Settlement>> = {
  result_conflict: 'result_conflict',
  turn_conflict: 'turn_conflict',
  tool_pending: 'unknown_call',
}

const START_ERROR_SETTLEMENT: Partial<Record<BuyingErrorCode, Settlement>> = { ...ERROR_SETTLEMENT, executor_mismatch: 'executor_mismatch' }

type Frame = Readonly<Record<string, unknown>>
type FrameBuilder = (submissionId: string) => string
type StepCall = Extract<HeldCall, { name: 'browser_step' }>
type ControlCall = Extract<HeldCall, { name: ControlTool }>
type StartCall = Extract<HeldCall, { name: 'start_purchase_task' }>
type DeviceCall = StepCall | ControlCall

interface OpenAsk {
  readonly controller: AbortController
  readonly taskId: string
}

type StartWaiter = (outcome: StartOutcome) => void

interface PendingStart {
  readonly key: CallKey
  readonly requestId: string
  readonly task: TaskState
  readonly expiresAt: number
  readonly waiters: Map<StartWaiter, ReturnType<typeof setTimeout>>
  readonly settle: (outcome: StartOutcome) => void
  text: string
}

interface Answered {
  readonly needsPage: boolean
  readonly build: (page: PageSnapshot | null) => FrameBuilder
}

interface LinkState {
  readonly link: AgentLink
  readonly ready: boolean
  readonly sent: Map<string, string>
}

class ClientStopped extends Error {}

const ABORTED: unique symbol = Symbol('aborted')
const CLOSED: unique symbol = Symbol('closed')

type Built = FrameBuilder | typeof ABORTED | typeof CLOSED

const START_CALL_JSON = canonicalJson({ name: 'start_purchase_task', input: {} })

function startReceipt(taskId: string): Receipt {
  return { taskId, callJson: START_CALL_JSON }
}

function grantFacts(grant: TaskStartGranted): StartGrantFacts {
  return { request_id: grant.request_id, executor_id: grant.executor_id, target_id: grant.target_id, settings: grant.settings, contracts: grant.contracts }
}

function payloadOf(text: string): unknown {
  const frame = parseContract('BuyingToolResultFrame', JSON.parse(text))
  return frame.ok ? frame.value.content[0].content[0].json : undefined
}

function startOutcomeOf(text: string): StartOutcome {
  const result = parseContract('StartPurchaseTaskResult', payloadOf(text))
  return result.ok && result.value.status === 'started' ? { kind: 'started' } : { kind: 'cancelled' }
}

function keyId(key: CallKey): string {
  return JSON.stringify([key.chatId, key.toolUseId])
}

function nameOf(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error
}

function noop(): void {}

function delay(ms: number): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), ms)
    void promise.then((value) => {
      clearTimeout(timer)
      resolve(value)
    })
  })
}

function isFinal(status: TaskStatus): boolean {
  return FINAL_TASK_STATUSES.includes(status)
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Reflect.get(value, key) : undefined
}

function withInput<N extends DeviceCall['name'], I>(base: CallBase, name: N, parsed: ContractResult<I>): (CallBase & { readonly name: N; readonly input: I }) | null {
  return parsed.ok ? { ...base, name, input: parsed.value } : null
}

function deviceCall(name: string, input: unknown, base: CallBase): DeviceCall | null {
  switch (name) {
    case 'browser_step':
      return withInput(base, name, parseContract('BrowserStep', input))
    case 'confirm_listing':
      return withInput(base, name, parseContract('ConfirmListingInput', input))
    case 'request_handoff':
      return withInput(base, name, parseContract('RequestHandoffInput', input))
    case 'stop_at_payment':
      return withInput(base, name, parseContract('StopAtPaymentInput', input))
    default:
      return null
  }
}

async function askPort(port: AgentUiPort, chatId: string, call: ControlCall, recovered: boolean, signal: AbortSignal): Promise<Answered> {
  switch (call.name) {
    case 'confirm_listing': {
      const answer = await port.answer({ tool: call.name, chatId, toolUseId: call.toolUseId, recovered, input: call.input }, signal)
      return { needsPage: false, build: (page) => (id) => buildResultFrame(call, { kind: 'answer', answer, page }, id) }
    }
    case 'request_handoff': {
      const answer = await port.answer({ tool: call.name, chatId, toolUseId: call.toolUseId, recovered, input: call.input }, signal)
      return { needsPage: answer.outcome === 'resolved', build: (page) => (id) => buildResultFrame(call, { kind: 'answer', answer, page }, id) }
    }
    case 'stop_at_payment': {
      const answer = await port.answer({ tool: call.name, chatId, toolUseId: call.toolUseId, recovered, input: call.input }, signal)
      return { needsPage: answer.outcome === 'confirmation_seen', build: (page) => (id) => buildResultFrame(call, { kind: 'answer', answer, page }, id) }
    }
  }
}

export function createAgentClient(deps: AgentDeps): AgentClient {
  let phase: AgentPhase = 'running'
  let ledger: UserLedger | null = null
  let ui: AgentUiPort | null = null
  let heartbeat: ReturnType<typeof setInterval> | null = null
  let nativeTail: Promise<unknown> = Promise.resolve()
  let offered = false
  const links = new Map<string, LinkState>()
  const tasks = new Map<string, TaskState>()
  const steps = new Map<string, StepView>()
  const recovering = new Map<string, number>()
  const queues = new Map<string, Promise<unknown>>()
  const asks = new Map<string, OpenAsk>()
  const starts = new Map<string, PendingStart>()
  const ackTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const timedOut = new Set<string>()
  const requested = new Set<string>()
  const uiWaiters = new Set<(port: AgentUiPort) => void>()
  const listeners = new Set<() => void>()

  const opened: Promise<UserLedger | null> = openUserLedger(deps.sql, deps.userId, deps.newId, deps.now()).then(
    (value) => {
      ledger = value
      for (const [chatId, receivedAt] of value.chatsToOpen) recovering.set(chatId, receivedAt)
      return value
    },
    (error: unknown) => {
      deps.log('agent_client.ledger_failed', { error: nameOf(error) })
      return null
    },
  )

  const notify = (): void => {
    for (const listener of [...listeners]) listener()
  }

  const offer = (): void => {
    const available = ledger !== null && phase === 'running' && ui !== null
    if (available && !offered) deps.refresh()
    offered = available
  }

  const liveTaskOfMine = (chatId: string): boolean => {
    const task = tasks.get(chatId)
    return ledger !== null && task !== undefined && !isFinal(task.status) && task.executor !== null && normalizeUuid(task.executor.executor_id) === ledger.executorId
  }

  const sendHeartbeat = (chatId: string): void => {
    const task = tasks.get(chatId)
    const state = links.get(chatId)
    if (phase !== 'running' || task === undefined || state === undefined || !state.ready || !state.link.live || !liveTaskOfMine(chatId)) return
    state.link.send(JSON.stringify({ type: 'heartbeat', task_id: task.task_id }))
  }

  const stopHeartbeat = (): void => {
    if (heartbeat !== null) clearInterval(heartbeat)
    heartbeat = null
  }

  const restartHeartbeat = (): void => {
    if (phase !== 'running' || !deps.lifecycle.isForeground() || ![...tasks.keys()].some(liveTaskOfMine)) {
      stopHeartbeat()
      return
    }
    if (heartbeat !== null) return
    heartbeat = setInterval(() => {
      for (const chatId of [...tasks.keys()]) sendHeartbeat(chatId)
    }, HEARTBEAT_INTERVAL_MS)
  }

  const shutdown = (): void => {
    stopHeartbeat()
    for (const timer of ackTimers.values()) clearTimeout(timer)
    ackTimers.clear()
    for (const ask of asks.values()) ask.controller.abort()
    for (const pending of [...starts.values()]) pending.settle({ kind: 'unavailable', reason: 'stopped' })
  }

  const halt = (error: unknown): void => {
    if (phase !== 'running') return
    phase = 'halted'
    shutdown()
    deps.log('agent_client.halted', { error: nameOf(error) })
    const ready = [...links.values()].filter((state) => state.ready && state.link.live).map((state) => state.link)
    void Promise.resolve().then(() => {
      for (const link of ready) link.replace('agent_halted')
    })
    try {
      notify()
    } catch (listenerError) {
      deps.log('agent_client.listener_failed', { error: nameOf(listenerError) })
    }
  }

  const unsubscribe = deps.lifecycle.subscribe(() => restartHeartbeat())

  void opened
    .then((value) => {
      if (value === null || phase !== 'running') return
      for (const chatId of value.chatsToOpen.keys()) deps.openChat(chatId)
      offer()
    })
    .catch(halt)

  const withLedger = (work: (value: UserLedger) => void): void => {
    void opened
      .then((value) => {
        if (value !== null && phase === 'running') work(value)
      })
      .catch(halt)
  }

  const serial = <T>(key: CallKey, work: () => Promise<T>): Promise<T | null> => {
    const id = keyId(key)
    const previous = queues.get(id) ?? Promise.resolve()
    const next = previous
      .then(() => (phase === 'running' ? work() : null))
      .catch((error: unknown) => {
        halt(error)
        return null
      })
    queues.set(id, next)
    void next.then(() => {
      if (queues.get(id) === next) queues.delete(id)
    })
    return next
  }

  const mutex = <T>(work: () => Promise<T>): Promise<T> => {
    const result = nativeTail.then(work)
    nativeTail = result.then(noop, noop)
    return result
  }

  const native = <T>(work: () => Promise<T>): Promise<T> =>
    mutex(() => {
      if (phase !== 'running') throw new ClientStopped()
      return work()
    })

  const send = (key: CallKey, frame: StoredFrame): void => {
    if (phase !== 'running') return
    const state = links.get(key.chatId)
    if (state === undefined || !state.ready || !state.link.live || state.sent.has(frame.submissionId)) return
    if (!state.link.send(frame.text)) return
    state.sent.set(frame.submissionId, key.toolUseId)
    watchAcks(key.chatId, state.link.connectionId)
  }

  const watchAcks = (chatId: string, connectionId: string): void => {
    if (ackTimers.has(connectionId)) return
    const watched = [...(links.get(chatId)?.sent.keys() ?? [])]
    const check = (): void => {
      ackTimers.delete(connectionId)
      const state = links.get(chatId)
      const active = ledger
      if (phase !== 'running' || active === null || state === undefined || state.link.connectionId !== connectionId || !state.link.live) return
      const owed = (submissionId: string): boolean => {
        const toolUseId = state.sent.get(submissionId)
        return !timedOut.has(submissionId) && toolUseId !== undefined && active.owesCall(active.key(chatId, toolUseId))
      }
      const late = watched.filter(owed)
      if (late.length > 0) {
        for (const submissionId of late) timedOut.add(submissionId)
        state.link.replace('ack_timeout')
      } else if ([...state.sent.keys()].some(owed)) watchAcks(chatId, connectionId)
    }
    ackTimers.set(connectionId, setTimeout(check, ACK_TIMEOUT_MS))
  }

  const sentTool = (link: AgentLink, turnId: unknown): string | undefined => {
    if (typeof turnId !== 'string') return undefined
    const state = links.get(link.chatId)
    return state?.link.connectionId === link.connectionId ? state.sent.get(turnId) : undefined
  }

  const closedTask = (chatId: string, taskId: string): boolean => {
    const task = tasks.get(chatId)
    return task !== undefined && (task.task_id !== taskId || !liveTaskOfMine(chatId))
  }

  const taskOf = (chatId: string, taskId: string): TaskState | null => {
    const task = tasks.get(chatId)
    return task !== undefined && task.task_id === taskId ? task : null
  }

  const startsOf = (key: CallKey): PendingStart[] => [...starts.values()].filter((pending) => keyId(pending.key) === keyId(key))

  const openStart = (key: CallKey, requestId: string, task: TaskState, expiresAt: number, text: string): PendingStart => {
    const pending: PendingStart = {
      key,
      requestId,
      task,
      expiresAt,
      text,
      waiters: new Map(),
      settle: (outcome) => {
        if (starts.get(requestId) !== pending) return
        starts.delete(requestId)
        for (const [waiter, deadline] of [...pending.waiters]) {
          clearTimeout(deadline)
          waiter(outcome)
        }
        pending.waiters.clear()
      },
    }
    starts.set(requestId, pending)
    return pending
  }

  const settleStart = (pending: PendingStart, outcome: StartOutcome): void => {
    void serial(pending.key, async () => pending.settle(outcome))
  }

  const endTask = (taskId: string): void => {
    for (const ask of asks.values()) if (ask.taskId === taskId) ask.controller.abort()
    for (const pending of [...starts.values()]) if (pending.task.task_id === taskId) settleStart(pending, { kind: 'cancelled' })
  }

  const setTask = (chatId: string, task: TaskState | null): void => {
    const stored = tasks.get(chatId)
    if (task === null) tasks.delete(chatId)
    else if (stored !== undefined && stored.task_id === task.task_id && task.revision < stored.revision) return
    else tasks.set(chatId, task)
    if (task !== null && isFinal(task.status)) endTask(task.task_id)
    notify()
    restartHeartbeat()
  }

  const finish = async (active: UserLedger, key: CallKey, receipt: Receipt, call: HeldCall, build: Built): Promise<boolean> => {
    if (build === ABORTED || phase !== 'running') return false
    if (build === CLOSED) {
      await active.closeFinal(key, deps.now())
      return false
    }
    const submissionId = deps.newId()
    const frame: StoredFrame = { submissionId, text: build(submissionId) }
    await active.storeFrame(key, receipt, frame, deps.now())
    const view = call.name === 'browser_step' ? stepViewOf(call, frame.text) : null
    if (view !== null) {
      steps.set(key.chatId, view)
      notify()
    }
    send(key, frame)
    return true
  }

  const runStep = async (active: UserLedger, chatId: string, call: StepCall): Promise<StepOutcome | typeof CLOSED> => {
    const task = taskOf(chatId, call.taskId)
    if (task === null) return { kind: 'rejected', reason: 'no_running_task' }
    const request = toStepRequest(call, task.spec)
    if (request === null) return { kind: 'rejected', reason: 'invalid_call' }
    const context = nativeContext(task, active.executorId, null)
    if (context === null) return { kind: 'rejected', reason: 'no_running_task' }
    const holdStart = deps.now()
    let waited = false
    const end = await holdForAgent({
      getMode: () => deps.browser.getMode(),
      now: deps.now,
      sleep: (ms) => {
        waited = true
        return delay(ms)
      },
      stopped: () => phase !== 'running' || !tasks.has(chatId) || closedTask(chatId, call.taskId),
    })
    if (waited) deps.log('agent.call_hold', { chat_id: chatId, tool_use_id: call.toolUseId, end, held_ms: deps.now() - holdStart })
    if (end === 'stopped') return CLOSED
    return native(async (): Promise<StepOutcome | typeof CLOSED> => {
      if (!tasks.has(chatId) || closedTask(chatId, call.taskId)) return CLOSED
      try {
        await deps.browser.configureTask(context)
        return { kind: 'reply', reply: await deps.browser.step(request) }
      } catch (error) {
        if (error instanceof AgentBrowserError) return stepOutcomeOf(error.code)
        throw error
      }
    })
  }

  const observePage = async (active: UserLedger, chatId: string, taskId: string): Promise<PageSnapshot | null> => {
    const task = taskOf(chatId, taskId)
    const context = task === null ? null : nativeContext(task, active.executorId, null)
    if (context === null) return null
    return native(async () => {
      try {
        await deps.browser.configureTask(context)
        return await deps.browser.observe({ task_id: taskId, max_chars: OBSERVATION_MAX_UNITS, deadline_ms: OBSERVE_DEADLINE_MS })
      } catch (error) {
        if (error instanceof AgentBrowserError) return null
        throw error
      }
    })
  }

  const unknownStep = (call: StepCall, reason: UnknownReason, page: PageSnapshot | null): FrameBuilder => (id) => buildResultFrame(call, { kind: 'unknown', reason, page }, id)

  const cancelled = (call: ControlCall | StartCall): FrameBuilder => (id) => buildResultFrame(call, { kind: 'cancelled' }, id)

  const unknownFor = (call: DeviceCall): FrameBuilder => (call.name === 'browser_step' ? unknownStep(call, 'recovery_without_receipt', null) : cancelled(call))

  const mismatchFor = (call: DeviceCall): FrameBuilder =>
    call.name === 'browser_step' ? (id) => buildResultFrame(call, { kind: 'rejected', reason: 'contract_mismatch' }, id) : cancelled(call)

  const nextUi = (signal: AbortSignal): Promise<AgentUiPort> =>
    new Promise<AgentUiPort>((resolve, reject) => {
      const waiter = (port: AgentUiPort) => {
        signal.removeEventListener('abort', onAbort)
        resolve(port)
      }
      const onAbort = () => {
        uiWaiters.delete(waiter)
        reject(new ClientStopped())
      }
      uiWaiters.add(waiter)
      signal.addEventListener('abort', onAbort, { once: true })
    })

  const askControl = async (active: UserLedger, key: CallKey, call: ControlCall, recovered: boolean): Promise<Built> => {
    if (phase !== 'running') throw new ClientStopped()
    if (closedTask(key.chatId, call.taskId)) return CLOSED
    const id = keyId(key)
    const controller = new AbortController()
    asks.set(id, { controller, taskId: call.taskId })
    let answered: Answered
    try {
      answered = await askPort(ui ?? (await nextUi(controller.signal)), key.chatId, call, recovered, controller.signal)
    } catch {
      return controller.signal.aborted ? ABORTED : cancelled(call)
    } finally {
      if (asks.get(id)?.controller === controller) asks.delete(id)
    }
    if (controller.signal.aborted) return ABORTED
    const page = answered.needsPage ? await observePage(active, key.chatId, call.taskId) : null
    return answered.build(page)
  }

  const perform = async (active: UserLedger, key: CallKey, call: DeviceCall): Promise<Built> => {
    if (call.name !== 'browser_step') return askControl(active, key, call, false)
    const outcome = await runStep(active, key.chatId, call)
    return outcome === CLOSED ? CLOSED : (id) => buildResultFrame(call, outcome, id)
  }

  const recover = async (active: UserLedger, key: CallKey, call: DeviceCall, reason: UnknownReason): Promise<Built> => {
    if (call.name !== 'browser_step') return askControl(active, key, call, true)
    return unknownStep(call, reason, await observePage(active, key.chatId, call.taskId))
  }

  const callOfRow = (active: UserLedger, record: CallRecord, task: TaskState): HeldCall => {
    const stored: unknown = JSON.parse(record.callJson)
    const name = field(stored, 'name')
    const base: CallBase = { toolUseId: record.key.toolUseId, taskId: record.taskId, executorId: active.executorId }
    if (name === 'start_purchase_task') return startCall(active, record.key.toolUseId, task, null)
    const call = typeof name === 'string' ? deviceCall(name, field(stored, 'input'), base) : null
    if (call === null) throw new Error('agent ledger holds a call that does not parse')
    return call
  }

  const reconcile = async (active: UserLedger, key: CallKey): Promise<void> => {
    const record = await active.find(key)
    if (record === null || record.settled !== null) return
    if (record.frame !== null) {
      send(key, record.frame)
      return
    }
    const task = tasks.get(key.chatId)
    if (task === undefined) return
    if (closedTask(key.chatId, record.taskId)) {
      await active.closeFinal(key, deps.now())
      return
    }
    const receipt: Receipt = { taskId: record.taskId, callJson: record.callJson }
    const call = callOfRow(active, record, task)
    switch (call.name) {
      case 'browser_step':
        await finish(active, key, receipt, call, await recover(active, key, call, 'app_restarted'))
        return
      case 'start_purchase_task':
        await finish(active, key, receipt, call, cancelled(call))
        return
      default:
        await finish(active, key, receipt, call, await askControl(active, key, call, true))
    }
  }

  const startCall = (active: UserLedger, toolUseId: string, task: TaskState, grant: StartGrantFacts | null): StartCall => ({
    name: 'start_purchase_task',
    toolUseId,
    taskId: task.task_id,
    executorId: active.executorId,
    spec: task.spec,
    contracts: task.contracts,
    grant,
  })

  const recoverStart = async (active: UserLedger, key: CallKey, task: TaskState): Promise<void> => {
    const record = await active.find(key)
    if (record !== null) {
      if (record.frame !== null) send(key, record.frame)
      return
    }
    const call = startCall(active, key.toolUseId, task, null)
    await finish(active, key, startReceipt(task.task_id), call, cancelled(call))
  }

  const recoverGrant = async (active: UserLedger, key: CallKey, grant: TaskStartGranted): Promise<void> => {
    const task = taskOf(key.chatId, grant.task_id)
    if (task === null || task.status !== 'created') {
      deps.log('agent_client.grant_stale', { chat_id: key.chatId, request_id: grant.request_id })
      return
    }
    await recoverStart(active, key, task)
  }

  const reconcileChat = async (active: UserLedger, chatId: string): Promise<void> => {
    for (const record of await active.open(chatId)) void serial(record.key, () => reconcile(active, record.key))
    const task = tasks.get(chatId)
    const pending = task?.pending ?? null
    const grant = task?.start_grant
    if (task === undefined || pending === null || task.status !== 'created' || pending.phase !== 'start' || grant === undefined) return
    if (task.executor === null || normalizeUuid(task.executor.executor_id) !== active.executorId) return
    const key = active.key(chatId, pending.tool_use_id)
    if (!startsOf(key).some((start) => start.requestId === normalizeUuid(grant.request_id))) void serial(key, () => recoverStart(active, key, task))
  }

  const closedStart = (active: UserLedger, chatId: string, taskId: string): boolean => {
    const task = tasks.get(chatId)
    if (task === undefined) return false
    const foreign = task.executor !== null && normalizeUuid(task.executor.executor_id) !== active.executorId
    return task.task_id !== taskId || task.status !== 'created' || foreign
  }

  const loadStart = async (active: UserLedger, chatId: string, task: TaskState, grant: TaskStartGranted): Promise<PageSnapshot | null | typeof CLOSED> => {
    const context = nativeContext(task, active.executorId, grant)
    const target = task.spec.targets.find((candidate) => candidate.targetId === grant.target_id)
    if (context === null || target === undefined) return null
    return native(async (): Promise<PageSnapshot | null | typeof CLOSED> => {
      if (!tasks.has(chatId) || closedStart(active, chatId, grant.task_id)) return CLOSED
      try {
        await deps.browser.configureTask(context)
        return (await deps.browser.loadUrl({ task_id: grant.task_id, request_id: grant.request_id, url: target.url, deadline_ms: LOAD_DEADLINE_MS })).page
      } catch (error) {
        if (error instanceof AgentBrowserError) return null
        throw error
      }
    })
  }

  const handleGrant = async (active: UserLedger, pending: PendingStart, grant: TaskStartGranted): Promise<void> => {
    const key = pending.key
    if (starts.get(pending.requestId) !== pending) {
      await recoverGrant(active, key, grant)
      return
    }
    const record = await active.find(key)
    if (record !== null && record.frame !== null) {
      send(key, record.frame)
      pending.settle(startOutcomeOf(record.frame.text))
      return
    }
    if (record !== null && record.settled !== null) {
      deps.log('agent_client.grant_settled', { chat_id: key.chatId, tool_use_id: key.toolUseId })
      pending.settle({ kind: 'cancelled' })
      return
    }
    const receipt = startReceipt(grant.task_id)
    if ((await active.claim(key, receipt, deps.now())) !== 'claimed') throw new Error('agent client claim found a Start row before the load')
    const task = taskOf(key.chatId, grant.task_id) ?? pending.task
    const page = await loadStart(active, key.chatId, task, grant)
    const call = startCall(active, key.toolUseId, task, grantFacts(grant))
    const sent = await finish(active, key, receipt, call, page === CLOSED ? CLOSED : (id) => buildResultFrame(call, { kind: 'started', grant, page }, id))
    pending.settle(sent ? { kind: 'started' } : { kind: 'cancelled' })
  }

  const onGrant = (link: AgentLink, raw: Frame): void => {
    if (phase !== 'running') return
    const parsed = parseContract('TaskStartGranted', raw)
    if (!parsed.ok) {
      deps.log('agent_client.grant_invalid', { chat_id: link.chatId })
      return
    }
    const grant = parsed.value
    withLedger((active) => {
      const pending = starts.get(normalizeUuid(grant.request_id))
      const fields = { chat_id: link.chatId, request_id: grant.request_id }
      if (normalizeUuid(grant.executor_id) !== active.executorId || normalizeUuid(grant.connection_id) !== normalizeUuid(link.connectionId)) {
        deps.log('agent_client.grant_mismatch', fields)
        return
      }
      if (pending === undefined) {
        deps.log('agent_client.grant_unknown', fields)
        const key = active.key(link.chatId, grant.tool_use_id)
        if (requested.has(normalizeUuid(grant.request_id))) void serial(key, () => recoverGrant(active, key, grant))
        return
      }
      if (link.chatId !== pending.key.chatId || grant.task_id !== pending.task.task_id || grant.tool_use_id !== pending.key.toolUseId) {
        deps.log('agent_client.grant_mismatch', fields)
        return
      }
      void serial(pending.key, () => handleGrant(active, pending, grant))
    })
  }

  const settleRow = (link: AgentLink, toolUseId: string, submissionId: string, settlement: Settlement): void => {
    withLedger((active) => {
      const key = active.key(link.chatId, toolUseId)
      void serial(key, async () => {
        if (await active.settle(key, submissionId, settlement, deps.now())) notify()
      })
    })
  }

  const onAck = (link: AgentLink, raw: Frame): void => {
    if (phase !== 'running') return
    const parsed = parseContract('ToolResultAck', raw)
    if (!parsed.ok) {
      deps.log('agent_client.ack_invalid', { chat_id: link.chatId })
      return
    }
    settleRow(link, parsed.value.tool_use_id, parsed.value.turn_id, parsed.value.disposition)
  }

  const onError = (link: AgentLink, raw: Frame): void => {
    if (phase !== 'running') return
    const parsed = parseContract('BuyingErrorFrame', raw)
    if (!parsed.ok) {
      deps.log('agent_client.error_invalid', { chat_id: link.chatId })
      return
    }
    const error = parsed.value
    if (error.request_id !== undefined) {
      const pending = starts.get(normalizeUuid(error.request_id))
      if (pending !== undefined) settleStart(pending, { kind: 'refused', code: error.code })
      return
    }
    const toolUseId = sentTool(link, error.turn_id)
    const submissionId = error.turn_id
    deps.log('agent_client.error', { chat_id: link.chatId, code: error.code, tool_use_id: toolUseId ?? null })
    if (submissionId === undefined || toolUseId === undefined) return
    withLedger((active) => {
      const key = active.key(link.chatId, toolUseId)
      void serial(key, async () => {
        const record = await active.find(key)
        const settlement = record === null ? undefined : (record.callJson === START_CALL_JSON ? START_ERROR_SETTLEMENT : ERROR_SETTLEMENT)[error.code]
        if (settlement !== undefined && (await active.settle(key, submissionId, settlement, deps.now()))) notify()
      })
    })
  }

  const handleDelivery = async (active: UserLedger, key: CallKey, delivery: DeviceDelivery, call: DeviceCall, runnable: boolean): Promise<void> => {
    const receipt: Receipt = { taskId: delivery.agent.task_id, callJson: canonicalJson({ name: delivery.block.name, input: delivery.block.input }) }
    const record = await active.find(key)
    if (record !== null && record.settled !== null) {
      deps.log('agent_client.delivery_settled', { chat_id: key.chatId, tool_use_id: key.toolUseId, settled: record.settled })
      return
    }
    if ((record === null || record.frame === null) && closedTask(key.chatId, delivery.agent.task_id)) {
      deps.log('agent_client.delivery_closed', { chat_id: key.chatId, tool_use_id: key.toolUseId })
      if (record === null) await active.claim(key, receipt, deps.now())
      await active.closeFinal(key, deps.now())
      return
    }
    const decision = decideDeliveryHandling({
      source: 'live',
      pending: delivery.pending === true,
      ledger: record === null ? null : { receipt: true, result: record.frame !== null, same_process: false, input_matches: record.callJson === receipt.callJson },
    })
    switch (decision.handling) {
      case 'resend_cached':
        if (record?.frame) send(key, record.frame)
        return
      case 'conflict':
        await active.recordConflict(key, receipt.callJson)
        if (record?.frame) send(key, record.frame)
        else await finish(active, key, receipt, call, unknownFor(call))
        return
      case 'execute':
        if ((await active.claim(key, receipt, deps.now())) !== 'claimed') throw new Error('agent client claim found a row on the execute path')
        await finish(active, key, receipt, call, runnable ? await perform(active, key, call) : mismatchFor(call))
        return
      case 'observe_unknown':
        if (record === null) await active.claim(key, receipt, deps.now())
        await finish(active, key, receipt, call, runnable ? await recover(active, key, call, decision.reason ?? 'app_restarted') : mismatchFor(call))
        return
      case 'attach':
      case 'display_only':
        throw new Error(`agent client cannot ${decision.handling} a live delivery`)
    }
  }

  const onDelivery = (link: AgentLink, raw: Frame): void => {
    if (phase !== 'running') return
    const parsed = parseContract('DeviceDelivery', raw)
    if (!parsed.ok) {
      deps.log('agent_client.delivery_invalid', { chat_id: link.chatId })
      return
    }
    const delivery = parsed.value
    withLedger((active) => {
      const fields = { chat_id: link.chatId, tool_use_id: delivery.block.id }
      const foreign = normalizeUuid(delivery.agent.executor_id) !== active.executorId || normalizeUuid(delivery.agent.connection_id) !== normalizeUuid(link.connectionId)
      if (foreign) {
        deps.log('agent_client.delivery_dropped', fields)
        return
      }
      const call = deviceCall(delivery.block.name, delivery.block.input, { toolUseId: delivery.block.id, taskId: delivery.agent.task_id, executorId: active.executorId })
      if (call === null) {
        deps.log('agent_client.delivery_invalid', fields)
        return
      }
      const key = active.key(link.chatId, delivery.block.id)
      void serial(key, () => handleDelivery(active, key, delivery, call, delivery.agent.contracts.hash === AGENT_CONTRACT.hash))
    })
  }

  const onLinkReady = (link: AgentLink, raw: Frame): void => {
    if (phase !== 'running') return
    const complete = parseContract('AgentResumeComplete', raw)
    const prior = links.get(link.chatId)
    const same = prior !== undefined && prior.link.connectionId === link.connectionId
    const sent = same ? prior.sent : new Map<string, string>()
    recovering.delete(link.chatId)
    if (!complete.ok || complete.value.agent.status !== 'ready') {
      links.set(link.chatId, { link, ready: false, sent })
      if (tasks.has(link.chatId)) setTask(link.chatId, null)
      return
    }
    links.set(link.chatId, { link, ready: true, sent })
    setTask(link.chatId, complete.value.task)
    withLedger((active) => {
      void reconcileChat(active, link.chatId).catch(halt)
    })
    for (const pending of [...starts.values()]) {
      if (pending.key.chatId !== link.chatId) continue
      if (pending.expiresAt > deps.now()) link.send(pending.text)
      else settleStart(pending, { kind: 'unavailable', reason: 'not_ready' })
    }
    if (!same && deps.lifecycle.isForeground()) sendHeartbeat(link.chatId)
  }

  const onTaskState = (link: AgentLink, raw: Frame): void => {
    if (phase !== 'running') return
    const parsed = parseContract('TaskStateFrame', raw)
    if (!parsed.ok) {
      deps.log('agent_client.task_state_invalid', { chat_id: link.chatId })
      return
    }
    setTask(link.chatId, parsed.value.task)
  }

  const receive = (link: AgentLink, frame: Frame): AgentClaim => {
    try {
      return route(link, frame)
    } catch (error) {
      halt(error)
      return 'pass'
    }
  }

  const route = (link: AgentLink, frame: Frame): AgentClaim => {
    if (phase === 'stopped') return 'pass'
    switch (frame['type']) {
      case 'resume_complete':
        onLinkReady(link, frame)
        return 'pass'
      case 'tool_use':
        if (frame['agent'] === undefined) return 'pass'
        onDelivery(link, frame)
        return 'consumed'
      case 'tool_result_ack':
        onAck(link, frame)
        return 'consumed'
      case 'task_state':
        onTaskState(link, frame)
        return 'consumed'
      case 'task_start_granted':
        onGrant(link, frame)
        return 'consumed'
      case 'cancel_step':
        deps.log('agent_client.cancel_step', { chat_id: link.chatId, tool_use_id: frame['tool_use_id'] })
        return 'consumed'
      case 'turn_end':
        return sentTool(link, frame['turn_id']) === undefined ? 'pass' : 'consumed'
      case 'error': {
        const code = frame['code']
        const heartbeat = frame['turn_id'] === undefined && typeof code === 'string' && BUYING_ONLY.has(code)
        if (typeof frame['request_id'] !== 'string' && !heartbeat && sentTool(link, frame['turn_id']) === undefined) return 'pass'
        onError(link, frame)
        return 'consumed'
      }
      default:
        return 'pass'
    }
  }

  return {
    userId: deps.userId,
    receive,
    async hello() {
      if (ui === null) return null
      const value = await within(opened, HELLO_TIMEOUT_MS)
      if (value === null || phase !== 'running' || ui === null) return null
      return { protocol: 1, contracts: AGENT_CONTRACT, executor_id: value.executorId }
    },
    holds: (chatId) => {
      if (phase !== 'running') return false
      const recent = deps.now() - RECENT_CHAT_MS
      const starting = [...starts.values()].some((pending) => pending.key.chatId === chatId && pending.expiresAt > deps.now())
      return starting || (recovering.get(chatId) ?? recent) > recent || ledger?.owes(chatId, deps.now()) === true || liveTaskOfMine(chatId)
    },
    async start(request) {
      if (phase !== 'running') return { kind: 'unavailable', reason: 'stopped' }
      const task = tasks.get(request.chatId)
      if (task === undefined || task.status !== 'created' || task.pending?.phase !== 'start' || task.pending.tool_use_id !== request.toolUseId) {
        return { kind: 'unavailable', reason: 'no_open_start' }
      }
      const active = ledger
      const state = links.get(request.chatId)
      if (active === null || state === undefined || !state.ready || !state.link.live) return { kind: 'unavailable', reason: 'not_ready' }
      const key = active.key(request.chatId, request.toolUseId)
      for (const stale of startsOf(key)) if (stale.task.task_id !== task.task_id || stale.expiresAt <= deps.now()) stale.settle({ kind: 'unavailable', reason: 'not_ready' })
      const open = startsOf(key)[0]
      const requestId = open?.requestId ?? normalizeUuid(deps.newId())
      const parsed = parseContract('TaskStartRequest', {
        type: 'task_start',
        request_id: requestId,
        task_id: task.task_id,
        tool_use_id: request.toolUseId,
        executor_id: active.executorId,
        contracts: AGENT_CONTRACT,
        target_id: request.targetId,
        settings: request.settings,
      })
      if (!parsed.ok) return { kind: 'refused', code: 'invalid_frame' }
      const text = JSON.stringify(parsed.value)
      const pending = open ?? openStart(key, requestId, task, task.pending.expires_at, text)
      pending.text = text
      requested.add(requestId)
      return new Promise<StartOutcome>((resolve) => {
        const timeout = (): void => {
          void serial(key, async () => {
            if (pending.waiters.delete(resolve)) resolve({ kind: 'unavailable', reason: 'not_ready' })
          })
        }
        pending.waiters.set(resolve, setTimeout(timeout, START_TIMEOUT_MS))
        state.link.send(text)
      })
    },
    async cancelStart(chatId, toolUseId) {
      const active = ledger
      if (phase !== 'running' || active === null) return 'unavailable'
      const key = active.key(chatId, toolUseId)
      const outcome = await serial(key, async (): Promise<CancelStartOutcome> => {
        const record = await active.find(key)
        if (record !== null && record.frame !== null) return 'already_answered'
        if (record !== null && record.settled !== null) return 'unavailable'
        const snapshot = tasks.get(chatId)
        const open = startsOf(key).length > 0 || (snapshot?.pending?.phase === 'start' && snapshot.pending.tool_use_id === toolUseId)
        const task = startsOf(key)[0]?.task ?? snapshot
        if (!open || task === undefined || closedStart(active, chatId, task.task_id)) return 'unavailable'
        for (const pending of startsOf(key)) pending.settle({ kind: 'cancelled' })
        const call = startCall(active, toolUseId, task, null)
        return (await finish(active, key, startReceipt(record?.taskId ?? task.task_id), call, cancelled(call))) ? 'cancelled' : 'unavailable'
      })
      return outcome ?? 'unavailable'
    },
    phase: () => phase,
    task: (chatId) => (phase === 'running' ? (tasks.get(chatId) ?? null) : null),
    lastStep: (chatId) => steps.get(chatId) ?? null,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    attachUi(port) {
      ui = port
      for (const waiter of [...uiWaiters]) {
        uiWaiters.delete(waiter)
        waiter(port)
      }
      offer()
      return () => {
        if (ui !== port) return
        ui = null
        offer()
      }
    },
    async stop(options) {
      if (phase !== 'stopped') {
        const live = [...tasks.entries()].flatMap(([chatId, task]) => (liveTaskOfMine(chatId) ? [task.task_id] : []))
        phase = 'stopped'
        unsubscribe()
        shutdown()
        for (const taskId of live) {
          void mutex(() => deps.browser.clearTask({ task_id: taskId })).catch((error: unknown) => deps.log('agent_client.clear_failed', { task_id: taskId, error: nameOf(error) }))
        }
      }
      if (!options.forget) return
      const value = await opened
      if (value === null) return
      try {
        await value.forget()
      } catch (error) {
        deps.log('agent_client.forget_failed', { error: nameOf(error) })
      }
    },
  }
}

function stepViewOf(call: StepCall, text: string): StepView | null {
  const result = parseContract('StepResult', payloadOf(text))
  return result.ok ? { toolUseId: call.toolUseId, statusLine: call.input.status_line, results: result.value.results } : null
}
