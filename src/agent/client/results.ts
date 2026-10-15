import {
  OBSERVATION_MAX_UNITS,
  STATUS_REASONS,
  UNAVAILABLE_URL,
  actionEcho,
  parseContract,
  parseObservation,
  renderLastSection,
  renderObservation,
  toObservationResultLine,
  validateToolResultForCall,
  type Action,
  type ActionResult,
  type BrowserStep,
  type BuyingPhoneResult,
  type ConfirmListingInput,
  type ConfirmListingResult,
  type ContractId,
  type NativeTaskContext,
  type ObservationDoc,
  type ObservationLast,
  type PageSnapshot,
  type PersistedCall,
  type RequestHandoffInput,
  type RequestHandoffResult,
  type StartGrantFacts,
  type StartPurchaseTaskResult,
  type StepRejectReason,
  type StepReply,
  type StepRequest,
  type StepResult,
  type StepTimings,
  type StopAtPaymentInput,
  type StopAtPaymentResult,
  type TaskSpec,
  type TaskStartGranted,
  type TaskState,
} from '../agent-contracts'
import type { AgentBrowserErrorCode } from '../browser/agentBrowser'
import type { AnswerFor, ControlTool } from './api'

export const STEP_DEADLINE_MS = 30_000
export const LOAD_DEADLINE_MS = 30_000
export const OBSERVE_DEADLINE_MS = 10_000

interface CallBase {
  readonly toolUseId: string
  readonly taskId: string
  readonly executorId: string
}

export type HeldCall =
  | (CallBase & { readonly name: 'browser_step'; readonly input: BrowserStep })
  | (CallBase & { readonly name: 'confirm_listing'; readonly input: ConfirmListingInput })
  | (CallBase & { readonly name: 'request_handoff'; readonly input: RequestHandoffInput })
  | (CallBase & { readonly name: 'stop_at_payment'; readonly input: StopAtPaymentInput })
  | (CallBase & {
      readonly name: 'start_purchase_task'
      readonly spec: TaskSpec
      readonly contracts: ContractId
      readonly grant: StartGrantFacts | null
    })

type OutcomeUnknownReason = (typeof STATUS_REASONS.outcome_unknown)[number]

export const UNKNOWN_REASONS = ['invalid_result', 'no_response', 'recovery_without_receipt', 'app_restarted'] as const satisfies readonly OutcomeUnknownReason[]
export type UnknownReason = (typeof UNKNOWN_REASONS)[number]

export type StepOutcome =
  | { readonly kind: 'reply'; readonly reply: StepReply }
  | { readonly kind: 'not_run'; readonly page: PageSnapshot | null }
  | { readonly kind: 'unknown'; readonly reason: UnknownReason; readonly page: PageSnapshot | null }
  | { readonly kind: 'rejected'; readonly reason: StepRejectReason }

export type ControlOutcome<T extends ControlTool> =
  | { readonly kind: 'answer'; readonly answer: AnswerFor<T>; readonly page: PageSnapshot | null }
  | { readonly kind: 'cancelled' }

export type StartOutcomeData =
  | { readonly kind: 'started'; readonly grant: TaskStartGranted; readonly page: PageSnapshot | null }
  | { readonly kind: 'cancelled' }

export type OutcomeFor<N extends HeldCall['name']> = N extends 'browser_step'
  ? StepOutcome
  : N extends 'start_purchase_task'
    ? StartOutcomeData
    : N extends ControlTool
      ? ControlOutcome<N>
      : never


export function toStepRequest(call: Extract<HeldCall, { name: 'browser_step' }>, spec: TaskSpec): StepRequest | null {
  const actions: unknown[] = []
  for (const action of call.input.actions) {
    if ((action.type !== 'navigate' && action.type !== 'new_tab') || !('target_id' in action) || action.target_id === undefined) {
      actions.push(action)
      continue
    }
    const targetId = action.target_id
    const target = spec.targets.find((candidate) => candidate.targetId === targetId)
    if (target === undefined) return null
    actions.push({ ...action, url: target.url })
  }
  const request = parseContract('StepRequest', { task_id: call.taskId, tool_use_id: call.toolUseId, actions, deadline_ms: STEP_DEADLINE_MS })
  return request.ok ? request.value : null
}

export function stepOutcomeOf(code: AgentBrowserErrorCode): StepOutcome {
  switch (code) {
    case 'invalid_request':
    case 'invalid_call':
      return { kind: 'rejected', reason: 'invalid_call' }
    case 'no_running_task':
      return { kind: 'rejected', reason: 'no_running_task' }
    case 'busy':
    case 'no_view':
      return { kind: 'not_run', page: null }
    case 'invalid_reply':
      return { kind: 'unknown', reason: 'invalid_result', page: null }
    case 'native_unresponsive':
      return { kind: 'unknown', reason: 'no_response', page: null }
  }
}

export function nativeContext(task: TaskState, executorId: string, grant: TaskStartGranted | null): NativeTaskContext | null {
  const settings = grant?.settings ?? task.settings
  if (settings === null) return null
  const context = parseContract('NativeTaskContext', { task_id: task.task_id, contracts: task.contracts, executor_id: executorId, spec: task.spec, settings })
  return context.ok ? context.value : null
}

export function buildResultFrame<C extends HeldCall>(call: C, outcome: OutcomeFor<C['name']>, submissionId: string): string {
  const persisted = persistedCall(call)
  for (const payload of ladder(call, outcome)) {
    const frame = {
      type: 'tool_result',
      turn_id: submissionId,
      tool_use_id: call.toolUseId,
      agent: { task_id: call.taskId, executor_id: call.executorId },
      content: [{ type: 'tool_result', tool_use_id: call.toolUseId, content: [{ type: 'json', json: payload }] }],
    }
    if (parseContract('BuyingToolResultFrame', frame).ok && validateToolResultForCall(frame, persisted).ok) return JSON.stringify(frame)
  }
  throw new Error(`no result rung passes for ${call.name} ${outcome.kind}`)
}

type AnyOutcome = StepOutcome | ControlOutcome<ControlTool> | StartOutcomeData

function persistedCall(call: HeldCall): PersistedCall {
  const base = { tool_use_id: call.toolUseId, name: call.name, task_id: call.taskId, executor_id: call.executorId }
  if (call.name !== 'start_purchase_task') return { ...base, input: call.input }
  return { ...base, input: {}, spec: call.spec, contracts: call.contracts, ...(call.grant === null ? {} : { grant: call.grant }) }
}

function ladder(call: HeldCall, outcome: AnyOutcome): BuyingPhoneResult[] {
  const phone = { source: 'phone', tool_use_id: call.toolUseId } as const
  switch (call.name) {
    case 'browser_step':
      return stepLadder(call.toolUseId, call.input.actions, outcome)
    case 'confirm_listing': {
      const cancelled: ConfirmListingResult = { ...phone, decision: 'cancelled' }
      if (outcome.kind === 'cancelled') return [cancelled]
      if (outcome.kind !== 'answer' || outcome.answer.tool !== 'confirm_listing') return []
      return [{ ...phone, decision: outcome.answer.decision }, cancelled]
    }
    case 'request_handoff': {
      if (outcome.kind === 'cancelled') return [{ ...phone, outcome: 'cancelled', user_ms: 0 }]
      if (outcome.kind !== 'answer' || outcome.answer.tool !== 'request_handoff') return []
      const { user_ms, host_approved } = outcome.answer
      const answer: RequestHandoffResult = { ...phone, outcome: outcome.answer.outcome, user_ms, ...(host_approved === undefined ? {} : { host_approved }) }
      const withPage: RequestHandoffResult[] = outcome.page === null ? [] : [{ ...answer, page: outcome.page }]
      const unavailable: RequestHandoffResult[] = answer.outcome === 'resolved' ? [{ ...answer, page: unavailablePage(null) }] : []
      return [...withPage, ...unavailable, answer, { ...phone, outcome: 'cancelled', user_ms }]
    }
    case 'stop_at_payment': {
      const cancelled: StopAtPaymentResult = { ...phone, outcome: 'cancelled' }
      if (outcome.kind === 'cancelled') return [cancelled]
      if (outcome.kind !== 'answer' || outcome.answer.tool !== 'stop_at_payment') return []
      if (outcome.answer.outcome !== 'confirmation_seen') return [{ ...phone, outcome: outcome.answer.outcome }, cancelled]
      const seen: StopAtPaymentResult[] = outcome.page === null ? [] : [{ ...phone, outcome: 'confirmation_seen', confirmation: outcome.page }]
      return [...seen, { ...phone, outcome: 'user_says_ordered' }, cancelled]
    }
    case 'start_purchase_task': {
      const cancelled: StartPurchaseTaskResult = { ...phone, status: 'cancelled', contracts: call.contracts }
      if (outcome.kind === 'cancelled') return [cancelled]
      if (outcome.kind !== 'started') return []
      const { contracts, settings, target_id } = outcome.grant
      const started = (page: PageSnapshot): StartPurchaseTaskResult => ({ ...phone, status: 'started', contracts, settings, target_id, page })
      const observed = outcome.page === null ? [] : [started(outcome.page)]
      return [...observed, started(unavailablePage(null)), cancelled]
    }
  }
}

const NO_TIMINGS: StepTimings = { act_ms: 0, settle_ms: 0, observe_ms: 0 }

function stepLadder(toolUseId: string, actions: readonly Action[], outcome: AnyOutcome): StepResult[] {
  const result = (page: PageSnapshot | null, results: ActionResult[], timings: StepTimings): StepResult => {
    const last: ObservationLast = { kind: 'actions', actions: results.length, took_ms: timings.act_ms, results: results.map(toObservationResultLine) }
    return { ...withLast(page, last), source: 'phone', tool_use_id: toolUseId, results, timings }
  }
  const unknown = (reason: UnknownReason, page: PageSnapshot | null) =>
    result(page, actions.map((action, index) => ({ index, type: action.type, status: 'outcome_unknown', reason, ...actionEcho(action) })), NO_TIMINGS)
  switch (outcome.kind) {
    case 'reply': {
      const results = outcome.reply.results.map((reply, index) => echoed(reply, actions[index]))
      return [result(outcome.reply.page, results, outcome.reply.timings), unknown('invalid_result', null)]
    }
    case 'not_run': {
      const results = actions.map((action, index): ActionResult => ({ index, type: action.type, status: 'not_run', reason: index === 0 ? 'not_sent' : 'after_failure', ...actionEcho(action) }))
      return [result(outcome.page, results, NO_TIMINGS), unknown('invalid_result', null)]
    }
    case 'unknown':
      return [unknown(outcome.reason, outcome.page), unknown(outcome.reason, null)]
    case 'rejected': {
      const page = unavailablePage({ kind: 'rejected', reason: outcome.reason, results: [] })
      return [{ ...page, source: 'phone', tool_use_id: toolUseId, results: [], rejected: { reason: outcome.reason }, timings: NO_TIMINGS }]
    }
    default:
      return []
  }
}

function echoed(result: ActionResult, action: Action | undefined): ActionResult {
  const { ref: _ref, target_id: _targetId, ...rest } = result
  return action === undefined ? rest : { ...rest, ...actionEcho(action) }
}

function withLast(page: PageSnapshot | null, last: ObservationLast): PageSnapshot {
  if (page === null) return unavailablePage(last)
  if (page.withheld === 'user_control') return page
  const observation = `${page.observation}\n${renderLastSection(last)}`
  if (observation.length <= OBSERVATION_MAX_UNITS || page.observation.length > OBSERVATION_MAX_UNITS) return { ...page, observation }
  return trimmed(page, last) ?? { ...page, observation }
}

function trimmed(page: PageSnapshot, last: ObservationLast): PageSnapshot | null {
  const parsed = parseObservation(page.observation)
  if (!parsed.ok) return null
  const doc = parsed.value
  const content = 'items' in doc.content ? doc.content : null
  const items = content?.items ?? []
  const indexes = [...items.keys()].reverse()
  const order = [...indexes.filter((i) => items[i]?.kind !== 'element'), ...indexes.filter((i) => items[i]?.kind === 'element')]
  const landmarks = doc.offscreen?.landmarks_below ?? []
  const readLines = doc.reads.reduce((sum, read) => sum + read.texts.length, 0)
  const units = (texts: readonly string[]) => texts.reduce((sum, value) => sum + value.length, 0)
  for (let cut = 1; cut <= items.length + landmarks.length + readLines; cut += 1) {
    const contentCut = Math.min(cut, items.length)
    const landmarkCut = Math.min(cut - contentCut, landmarks.length)
    let readsLeft = readLines - (cut - contentCut - landmarkCut)
    const dropped = new Set(order.slice(0, contentCut))
    const kept = items.filter((_, i) => !dropped.has(i))
    const cutItems = (content?.truncated ?? 0) + contentCut
    const below = landmarks.slice(0, landmarks.length - landmarkCut)
    const reads = doc.reads.map((read) => {
      const texts = read.texts.slice(0, Math.min(Math.max(readsLeft, 0), read.texts.length))
      readsLeft -= read.texts.length
      const cutUnits = (read.truncated ?? 0) + units(read.texts.slice(texts.length))
      return { index: read.index, kind: read.kind, chars: units(texts), texts, ...(cutUnits > 0 ? { truncated: cutUnits } : {}) }
    })
    const observation = renderObservation({
      ...doc,
      content: content === null ? doc.content : { count: kept.length, items: kept, ...(cutItems > 0 ? { truncated: cutItems } : {}) },
      offscreen: doc.offscreen === undefined ? undefined : { above: doc.offscreen.above, below: doc.offscreen.below, ...(below.length > 0 ? { landmarks_below: below } : {}) },
      reads,
      last,
    })
    if (observation.length > OBSERVATION_MAX_UNITS) continue
    const meta = page.observation_meta
    return { ...page, observation, observation_meta: { ...meta, truncated: true, omitted_items: meta.omitted_items + contentCut } }
  }
  return null
}

const UNAVAILABLE = new URL(UNAVAILABLE_URL)

function unavailablePage(last: ObservationLast | null): PageSnapshot {
  const observation = renderObservation({
    page: { host: UNAVAILABLE.host, path: UNAVAILABLE.pathname, stage: 'unknown', tab: 0, tabs: 1, title: '' },
    blocking: [],
    content: { unavailable: 'loading' },
    reads: [],
    signals: {},
    ...(last === null ? {} : { last }),
  })
  return {
    observation,
    stage: 'unknown',
    url: UNAVAILABLE_URL,
    tab: { index: 0, count: 1 },
    signals: {},
    observation_meta: { format: 2, truncated: false, omitted_items: 0, fallback: 'loading' },
  }
}
