import {
  BuyingErrorCode,
  ChatErrorCode,
  FINAL_TASK_STATUSES,
  OBSERVATION_MAX_UNITS,
  canonicalJson,
  decideDeliveryHandling,
  normalizeUuid,
  parseContract,
  type DeviceDelivery,
  type PageSnapshot,
  type TaskState,
  type TaskStatus,
} from '../agent-contracts'
import { AgentBrowserError, type AgentBrowser } from '../browser/agentBrowser'
import type { AgentClaim, AgentLink } from '../../lib/chat/stream/ChatTransportSession'
import type { AppLifecycle } from '../../lib/chat/stream/DirectChatSession'
import type { AgentClient, AgentUiPort, ControlTool, StepView } from './api'
import { AGENT_CONTRACT } from './contract'
import { openUserLedger, type CallKey, type CallRecord, type Receipt, type Settlement, type StoredFrame, type UserLedger } from './ledger'
import { OBSERVE_DEADLINE_MS, buildResultFrame, nativeContext, stepOutcomeOf, toStepRequest, type HeldCall, type StepOutcome, type UnknownReason } from './results'
import type { SqlPort } from './sql'

export interface AgentDeps {
  readonly userId: string
  readonly sql: SqlPort
  readonly browser: AgentBrowser
  readonly lifecycle: AppLifecycle
  readonly newId: () => string
  readonly now: () => number
  readonly openChat: (chatId: string) => void
  readonly log: (event: string, fields: Record<string, unknown>) => void
}

export const HELLO_TIMEOUT_MS = 2000

const CHAT_CODES: ReadonlySet<string> = new Set(ChatErrorCode.options)
const BUYING_ONLY: ReadonlySet<string> = new Set(BuyingErrorCode.options.filter((code) => !CHAT_CODES.has(code)))

const ERROR_SETTLEMENT: Partial<Record<BuyingErrorCode, Settlement>> = {
  result_conflict: 'result_conflict',
  turn_conflict: 'turn_conflict',
  tool_pending: 'unknown_call',
}

type Frame = Readonly<Record<string, unknown>>
type FrameBuilder = (submissionId: string) => string
type StepCall = Extract<HeldCall, { name: 'browser_step' }>
type ControlCall = Extract<HeldCall, { name: ControlTool }>
type DeviceCall = StepCall | ControlCall

interface CallBase {
  readonly toolUseId: string
  readonly taskId: string
  readonly executorId: string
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

function keyId(key: CallKey): string {
  return JSON.stringify([key.chatId, key.toolUseId])
}

function nameOf(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error
}

function noop(): void {}

function isFinal(status: TaskStatus): boolean {
  return FINAL_TASK_STATUSES.includes(status)
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Reflect.get(value, key) : undefined
}

function deviceCall(name: string, input: unknown, base: CallBase): DeviceCall | null {
  switch (name) {
    case 'browser_step': {
      const parsed = parseContract('BrowserStep', input)
      return parsed.ok ? { ...base, name, input: parsed.value } : null
    }
    case 'confirm_listing': {
      const parsed = parseContract('ConfirmListingInput', input)
      return parsed.ok ? { ...base, name, input: parsed.value } : null
    }
    case 'request_handoff': {
      const parsed = parseContract('RequestHandoffInput', input)
      return parsed.ok ? { ...base, name, input: parsed.value } : null
    }
    case 'stop_at_payment': {
      const parsed = parseContract('StopAtPaymentInput', input)
      return parsed.ok ? { ...base, name, input: parsed.value } : null
    }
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
  let phase: 'running' | 'halted' | 'stopped' = 'running'
  let ledger: UserLedger | null = null
  let ui: AgentUiPort | null = null
  let nativeTail: Promise<unknown> = Promise.resolve()
  const links = new Map<string, LinkState>()
  const tasks = new Map<string, TaskState>()
  const steps = new Map<string, StepView>()
  const queues = new Map<string, Promise<unknown>>()
  const asks = new Map<string, AbortController>()
  const uiWaiters = new Set<(port: AgentUiPort) => void>()
  const listeners = new Set<() => void>()

  const opened: Promise<UserLedger | null> = openUserLedger(deps.sql, deps.userId, deps.newId, deps.now()).then(
    (value) => {
      ledger = value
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

  const halt = (error: unknown): void => {
    if (phase !== 'running') return
    phase = 'halted'
    deps.log('agent_client.halted', { error: nameOf(error) })
  }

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

  const native = <T>(work: () => Promise<T>): Promise<T> => {
    const result = nativeTail.then(() => {
      if (phase !== 'running') throw new ClientStopped()
      return work()
    })
    nativeTail = result.then(noop, noop)
    return result
  }

  const send = (key: CallKey, frame: StoredFrame): void => {
    if (phase !== 'running') return
    const state = links.get(key.chatId)
    if (state === undefined || !state.ready || !state.link.live || state.sent.has(frame.submissionId)) return
    if (state.link.send(frame.text)) state.sent.set(frame.submissionId, key.toolUseId)
  }

  const sentTool = (link: AgentLink, turnId: unknown): string | undefined => {
    if (typeof turnId !== 'string') return undefined
    const state = links.get(link.chatId)
    return state?.link.connectionId === link.connectionId ? state.sent.get(turnId) : undefined
  }

  const taskOf = (chatId: string, taskId: string): TaskState | null => {
    const task = tasks.get(chatId)
    return task !== undefined && task.task_id === taskId ? task : null
  }

  const setTask = (chatId: string, task: TaskState | null): void => {
    const stored = tasks.get(chatId)
    if (task === null) tasks.delete(chatId)
    else if (stored !== undefined && stored.task_id === task.task_id && task.revision < stored.revision) return
    else tasks.set(chatId, task)
    notify()
  }

  const finish = async (active: UserLedger, key: CallKey, receipt: Receipt, call: HeldCall, build: FrameBuilder): Promise<void> => {
    if (phase !== 'running') return
    const submissionId = deps.newId()
    const frame: StoredFrame = { submissionId, text: build(submissionId) }
    await active.storeFrame(key, receipt, frame, deps.now())
    if (call.name === 'browser_step') {
      const view = stepViewOf(call, frame.text)
      if (view !== null) {
        steps.set(key.chatId, view)
        notify()
      }
    }
    send(key, frame)
  }

  const runStep = async (active: UserLedger, chatId: string, call: StepCall): Promise<StepOutcome> => {
    const task = taskOf(chatId, call.taskId)
    if (task === null) return { kind: 'rejected', reason: 'no_running_task' }
    const request = toStepRequest(call, task.spec)
    if (request === null) return { kind: 'rejected', reason: 'invalid_call' }
    const context = nativeContext(task, active.executorId, null)
    if (context === null) return { kind: 'rejected', reason: 'no_running_task' }
    return native(async (): Promise<StepOutcome> => {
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

  const perform = async (active: UserLedger, key: CallKey, call: StepCall): Promise<FrameBuilder> => {
    const outcome = await runStep(active, key.chatId, call)
    return (id) => buildResultFrame(call, outcome, id)
  }

  const recover = async (active: UserLedger, key: CallKey, call: StepCall, reason: UnknownReason): Promise<FrameBuilder> =>
    unknownStep(call, reason, await observePage(active, key.chatId, call.taskId))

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

  const askControl = async (active: UserLedger, key: CallKey, call: ControlCall, recovered: boolean): Promise<FrameBuilder> => {
    if (phase !== 'running') throw new ClientStopped()
    const id = keyId(key)
    const controller = new AbortController()
    asks.set(id, controller)
    let answered: Answered
    try {
      answered = await askPort(ui ?? (await nextUi(controller.signal)), key.chatId, call, recovered, controller.signal)
    } catch {
      return (submissionId) => buildResultFrame(call, { kind: 'cancelled' }, submissionId)
    } finally {
      if (asks.get(id) === controller) asks.delete(id)
    }
    const page = answered.needsPage ? await observePage(active, key.chatId, call.taskId) : null
    return answered.build(page)
  }

  const callOfRow = (active: UserLedger, record: CallRecord, task: TaskState): HeldCall => {
    const stored: unknown = JSON.parse(record.callJson)
    const name = field(stored, 'name')
    const base: CallBase = { toolUseId: record.key.toolUseId, taskId: record.taskId, executorId: active.executorId }
    if (name === 'start_purchase_task') return { ...base, name, spec: task.spec, contracts: task.contracts, grant: null }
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
    if (task.task_id !== record.taskId || isFinal(task.status)) {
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
        await finish(active, key, receipt, call, (id) => buildResultFrame(call, { kind: 'cancelled' }, id))
        return
      default:
        await finish(active, key, receipt, call, await askControl(active, key, call, true))
    }
  }

  const reconcileChat = async (active: UserLedger, chatId: string): Promise<void> => {
    for (const record of await active.open(chatId)) void serial(record.key, () => reconcile(active, record.key))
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
    const toolUseId = sentTool(link, error.turn_id)
    const settlement = ERROR_SETTLEMENT[error.code]
    deps.log('agent_client.error', { chat_id: link.chatId, code: error.code, tool_use_id: toolUseId ?? null })
    if (error.turn_id !== undefined && toolUseId !== undefined && settlement !== undefined) settleRow(link, toolUseId, error.turn_id, settlement)
  }

  const handleDelivery = async (active: UserLedger, key: CallKey, delivery: DeviceDelivery, call: StepCall): Promise<void> => {
    const receipt: Receipt = { taskId: delivery.agent.task_id, callJson: canonicalJson({ name: delivery.block.name, input: delivery.block.input }) }
    const record = await active.find(key)
    if (record !== null && record.settled !== null) {
      deps.log('agent_client.delivery_settled', { chat_id: key.chatId, tool_use_id: key.toolUseId, settled: record.settled })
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
        else await finish(active, key, receipt, call, unknownStep(call, 'recovery_without_receipt', null))
        return
      case 'execute':
        if ((await active.claim(key, receipt, deps.now())) !== 'claimed') throw new Error('agent client claim found a row on the execute path')
        await finish(active, key, receipt, call, await perform(active, key, call))
        return
      case 'observe_unknown':
        if (record === null) await active.claim(key, receipt, deps.now())
        await finish(active, key, receipt, call, await recover(active, key, call, decision.reason ?? 'app_restarted'))
        return
      case 'attach':
      case 'display_only':
        throw new Error(`agent client cannot ${decision.handling} a live delivery`)
    }
  }

  const onDelivery = (link: AgentLink, raw: Frame): void => {
    const parsed = parseContract('DeviceDelivery', raw)
    if (!parsed.ok) {
      deps.log('agent_client.delivery_invalid', { chat_id: link.chatId })
      return
    }
    const delivery = parsed.value
    withLedger((active) => {
      const fields = { chat_id: link.chatId, tool_use_id: delivery.block.id }
      const foreign =
        normalizeUuid(delivery.agent.executor_id) !== active.executorId ||
        normalizeUuid(delivery.agent.connection_id) !== normalizeUuid(link.connectionId) ||
        delivery.agent.contracts.hash !== AGENT_CONTRACT.hash
      if (foreign) {
        deps.log('agent_client.delivery_dropped', fields)
        return
      }
      if (delivery.block.name !== 'browser_step') {
        deps.log('agent_client.delivery_unhandled', fields)
        return
      }
      const input = parseContract('BrowserStep', delivery.block.input)
      if (!input.ok) {
        deps.log('agent_client.delivery_invalid', fields)
        return
      }
      const call: StepCall = { name: 'browser_step', toolUseId: delivery.block.id, taskId: delivery.agent.task_id, executorId: active.executorId, input: input.value }
      const key = active.key(link.chatId, delivery.block.id)
      void serial(key, () => handleDelivery(active, key, delivery, call))
    })
  }

  const onLinkReady = (link: AgentLink, raw: Frame): void => {
    if (phase !== 'running') return
    const complete = parseContract('AgentResumeComplete', raw)
    const prior = links.get(link.chatId)
    const sent = prior !== undefined && prior.link.connectionId === link.connectionId ? prior.sent : new Map<string, string>()
    if (!complete.ok || complete.value.agent.status !== 'ready') {
      links.set(link.chatId, { link, ready: false, sent })
      return
    }
    links.set(link.chatId, { link, ready: true, sent })
    setTask(link.chatId, complete.value.task)
    withLedger((active) => {
      void reconcileChat(active, link.chatId).catch(halt)
    })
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
    if (phase === 'stopped') return 'pass'
    switch (frame['type']) {
      case 'resume_complete':
        onLinkReady(link, frame)
        return 'pass'
      case 'tool_use':
        if (frame['agent'] === undefined) return 'pass'
        if (phase === 'running') onDelivery(link, frame)
        return 'consumed'
      case 'tool_result_ack':
        onAck(link, frame)
        return 'consumed'
      case 'task_state':
        onTaskState(link, frame)
        return 'consumed'
      case 'turn_end':
        return sentTool(link, frame['turn_id']) === undefined ? 'pass' : 'consumed'
      case 'error':
        if (typeof frame['request_id'] !== 'string' && !(typeof frame['code'] === 'string' && BUYING_ONLY.has(frame['code'])) && sentTool(link, frame['turn_id']) === undefined) return 'pass'
        onError(link, frame)
        return 'consumed'
      default:
        return 'pass'
    }
  }

  return {
    userId: deps.userId,
    receive,
    async hello() {
      const value = await opened
      if (value === null || phase !== 'running') return null
      return { protocol: 1, contracts: AGENT_CONTRACT, executor_id: value.executorId }
    },
    holds: () => false,
    async start() {
      return { kind: 'unavailable', reason: 'not_ready' }
    },
    async cancelStart() {
      return 'unavailable'
    },
    task: (chatId) => tasks.get(chatId) ?? null,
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
      return () => {
        if (ui === port) ui = null
      }
    },
    async stop() {
      phase = 'stopped'
    },
  }
}

function stepViewOf(call: StepCall, text: string): StepView | null {
  const frame = parseContract('BuyingToolResultFrame', JSON.parse(text))
  if (!frame.ok) return null
  const result = parseContract('StepResult', frame.value.content[0].content[0].json)
  return result.ok ? { toolUseId: call.toolUseId, statusLine: call.input.status_line, results: result.value.results } : null
}
