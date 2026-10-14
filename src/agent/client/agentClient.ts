import {
  BuyingErrorCode,
  ChatErrorCode,
  OBSERVATION_MAX_UNITS,
  canonicalJson,
  decideDeliveryHandling,
  normalizeUuid,
  parseContract,
  type DeviceDelivery,
  type PageSnapshot,
  type TaskState,
} from '../agent-contracts'
import { AgentBrowserError, type AgentBrowser } from '../browser/agentBrowser'
import type { AgentClaim, AgentLink } from '../../lib/chat/stream/ChatTransportSession'
import type { AppLifecycle } from '../../lib/chat/stream/DirectChatSession'
import type { AgentClient, AgentUiPort, StepView } from './api'
import { AGENT_CONTRACT } from './contract'
import { openUserLedger, type CallKey, type Receipt, type StoredFrame, type UserLedger } from './ledger'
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

type Frame = Readonly<Record<string, unknown>>
type FrameBuilder = (submissionId: string) => string
type StepCall = Extract<HeldCall, { name: 'browser_step' }>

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

export function createAgentClient(deps: AgentDeps): AgentClient {
  let phase: 'running' | 'halted' | 'stopped' = 'running'
  let ledger: UserLedger | null = null
  let nativeTail: Promise<unknown> = Promise.resolve()
  const links = new Map<string, LinkState>()
  const tasks = new Map<string, TaskState>()
  const steps = new Map<string, StepView>()
  const queues = new Map<string, Promise<unknown>>()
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
      case 'task_state':
        onTaskState(link, frame)
        return 'consumed'
      case 'turn_end':
        return sentTool(link, frame['turn_id']) === undefined ? 'pass' : 'consumed'
      case 'error':
        return typeof frame['request_id'] === 'string' || (typeof frame['code'] === 'string' && BUYING_ONLY.has(frame['code'])) || sentTool(link, frame['turn_id']) !== undefined
          ? 'consumed'
          : 'pass'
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
    attachUi(_port: AgentUiPort) {
      return noop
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
