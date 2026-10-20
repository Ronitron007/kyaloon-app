import { describe, expect, it } from 'vitest'
import {
  ConfirmListingResult,
  MAX_DEVICE_RESULT_BYTES,
  OBSERVATION_MAX_UNITS,
  RequestHandoffResult,
  StepRejectReason,
  StopAtPaymentResult,
  UNAVAILABLE_URL,
  parseContract,
  parseObservation,
  renderObservation,
  validateToolResultForCall,
  type BrowserStep,
  type ContractType,
  type ObservationDoc,
  type PageSnapshot,
  type PersistedCall,
  type SchemaName,
  type Stage,
  type StepReply,
  type StepRequest,
  type TaskSpec,
  type TaskStartGranted,
  type TaskState,
} from '../agent-contracts'
import { buildLabContext } from '../browser/lab'
import type { AnswerFor, ControlTool } from './api'
import { AGENT_CONTRACT } from './contract'
import { UNKNOWN_REASONS, buildResultFrame, nativeContext, stepOutcomeOf, toStepRequest, type HeldCall, type OutcomeFor } from './results'

const golden = import.meta.glob<string>('../../../modules/agent-browser/golden/*.json', { eager: true, import: 'default', query: '?raw' })
const GOLDEN_DIR = '../../../modules/agent-browser/golden/'

const TASK = 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F'
const EXEC = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
const TARGET_URL = 'https://blinkit.com/prn/whey/prid/1'
const SETTINGS = { max_total_inr: 3000, auto_pick_address: true, auto_apply_coupon: false }

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
}

const SUB = uuid(1)

function goldenValue<N extends SchemaName>(schema: N, file: string): ContractType<N> {
  const text = golden[`${GOLDEN_DIR}${file}`]
  if (text === undefined) throw new Error(`modules/agent-browser/golden has no ${file}`)
  const parsed = parseContract(schema, JSON.parse(text))
  if (!parsed.ok) throw new Error(`${file} fails ${schema}`)
  return parsed.value
}

function labSpec(): TaskSpec {
  const context = buildLabContext(TARGET_URL, { taskId: TASK, executorId: EXEC })
  if (context === null) throw new Error('the lab context did not build')
  return context.spec
}

const SPEC = labSpec()
const BASIC = goldenValue('PageSnapshot', 'PageSnapshot.basic.json')
const TIMINGS = goldenValue('StepReply', 'StepReply.navigate-ok.json').timings

function snapshot(url: string, stage: Stage): PageSnapshot {
  const parsedUrl = new URL(url)
  const observation = renderObservation({
    page: { host: parsedUrl.host, path: parsedUrl.pathname, stage, tab: 0, tabs: 1, title: 'Page' },
    blocking: [],
    content: { count: 0, items: [] },
    reads: [],
    signals: {},
  })
  const parsed = parseContract('PageSnapshot', {
    observation,
    stage,
    url,
    tab: { index: 0, count: 1 },
    signals: {},
    observation_meta: { format: 2, truncated: false, omitted_items: 0 },
  })
  if (!parsed.ok) throw new Error('the test snapshot fails PageSnapshot')
  return parsed.value
}

const BROKEN: PageSnapshot = { ...BASIC, observation: 'not an observation' }

function paddedPage(page: PageSnapshot, units: number, keepReads: boolean): PageSnapshot {
  const parsed = parseObservation(page.observation)
  if (!parsed.ok || !('items' in parsed.value.content)) throw new Error('the golden page has no content items')
  const items = [...parsed.value.content.items]
  const doc = (): ObservationDoc => ({ ...parsed.value, content: { count: items.length, items }, reads: keepReads ? parsed.value.reads : [] })
  while (renderObservation(doc()).length < units - 250) items.push({ kind: 'text', text: 'n'.repeat(100) })
  items.push({ kind: 'text', text: 'n' })
  items[items.length - 1] = { kind: 'text', text: 'n'.repeat(1 + units - renderObservation(doc()).length) }
  const observation = renderObservation(doc())
  if (observation.length !== units) throw new Error(`the padded page has ${observation.length} units, not ${units}`)
  return { ...page, observation }
}

function step(actions: BrowserStep['actions'], toolUseId = 'tu_1'): Extract<HeldCall, { name: 'browser_step' }> {
  const input = parseContract('BrowserStep', { status_line: 'Work on the product page', actions })
  if (!input.ok) throw new Error('the test call fails BrowserStep')
  return { name: 'browser_step', toolUseId, taskId: TASK, executorId: EXEC, input: input.value }
}

function modelStep(request: StepRequest): Extract<HeldCall, { name: 'browser_step' }> {
  const actions = request.actions.map((action) => {
    if (!('target_id' in action) || action.target_id === undefined) return action
    const { url: _url, ...model } = action
    return model
  })
  const input = parseContract('BrowserStep', { status_line: 'Golden step', actions })
  if (!input.ok) throw new Error('a golden request does not give a model BrowserStep')
  return { name: 'browser_step', toolUseId: request.tool_use_id, taskId: TASK, executorId: EXEC, input: input.value }
}

const CLICK_CLICK_READ = step([
  { type: 'click', ref: 3 },
  { type: 'click', ref: 4 },
  { type: 'get_text' },
])

function grant(): TaskStartGranted {
  const parsed = parseContract('TaskStartGranted', {
    type: 'task_start_granted',
    request_id: uuid(10),
    task_id: TASK,
    tool_use_id: 'tu_start',
    executor_id: EXEC,
    connection_id: uuid(11),
    contracts: AGENT_CONTRACT,
    target_id: 't1',
    settings: SETTINGS,
    expires_at: 1_800_000_000_000,
    replayed: false,
  })
  if (!parsed.ok) throw new Error('the test grant fails TaskStartGranted')
  return parsed.value
}

const GRANT = grant()

function startCall(withGrant: boolean): Extract<HeldCall, { name: 'start_purchase_task' }> {
  return {
    name: 'start_purchase_task',
    toolUseId: 'tu_start',
    taskId: TASK,
    executorId: EXEC,
    spec: SPEC,
    contracts: AGENT_CONTRACT,
    grant: withGrant
      ? { request_id: GRANT.request_id, executor_id: GRANT.executor_id, target_id: GRANT.target_id, settings: GRANT.settings, contracts: GRANT.contracts }
      : null,
  }
}

const CONFIRM: Extract<HeldCall, { name: 'confirm_listing' }> = {
  name: 'confirm_listing',
  toolUseId: 'tu_confirm',
  taskId: TASK,
  executorId: EXEC,
  input: { status_line: 'Check the listing', verdict: 'exact', evidence: 'Same brand, pack and strength' },
}

const HANDOFF: Extract<HeldCall, { name: 'request_handoff' }> = {
  name: 'request_handoff',
  toolUseId: 'tu_handoff',
  taskId: TASK,
  executorId: EXEC,
  input: { status_line: 'Sign in to continue', kind: 'login', reason: 'The site asks for a sign-in' },
}

const PAYMENT: Extract<HeldCall, { name: 'stop_at_payment' }> = {
  name: 'stop_at_payment',
  toolUseId: 'tu_pay',
  taskId: TASK,
  executorId: EXEC,
  input: { summary_line: 'Ready to pay', lines: [{ title: 'Whey 1 kg', quantity: 1, unit_price_inr: 2499, line_total_inr: 2499 }], total_inr: 2499 },
}

function persistedFor(call: HeldCall): PersistedCall {
  const base = { tool_use_id: call.toolUseId, name: call.name, task_id: call.taskId, executor_id: call.executorId }
  if (call.name !== 'start_purchase_task') return { ...base, input: call.input }
  return { ...base, input: {}, spec: call.spec, contracts: call.contracts, ...(call.grant === null ? {} : { grant: call.grant }) }
}

function admit<N extends SchemaName>(schema: N, text: string, call: HeldCall): ContractType<N> {
  expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(MAX_DEVICE_RESULT_BYTES)
  const raw: unknown = JSON.parse(text)
  const frame = parseContract('BuyingToolResultFrame', raw)
  expect(frame.ok ? [] : frame.errors).toEqual([])
  const admission = validateToolResultForCall(raw, persistedFor(call))
  expect(admission.ok ? [] : admission.errors).toEqual([])
  if (!frame.ok) throw new Error('the frame fails BuyingToolResultFrame')
  const payload = parseContract(schema, frame.value.content[0].content[0].json)
  if (!payload.ok) throw new Error(`the payload fails ${schema}`)
  return payload.value
}

function build<C extends HeldCall>(call: C, outcome: OutcomeFor<C['name']>, submissionId = SUB): string {
  return buildResultFrame(call, outcome, submissionId)
}

function statuses(results: readonly { status: string; reason?: string }[]): string[] {
  return results.map((result) => `${result.status}/${result.reason ?? ''}`)
}

const stepPairs = Object.keys(golden)
  .map((path) => path.slice(GOLDEN_DIR.length))
  .filter((file) => file.startsWith('StepReply.'))
  .map((file) => [file, goldenValue('StepReply', file), goldenValue('StepRequest', file.replace(/^StepReply\./, 'StepRequest.'))] as const)

describe('buildResultFrame for browser_step (N21-D3, N21-D21)', () => {
  it('has the golden step pairs', () => {
    expect(stepPairs.length).toBeGreaterThanOrEqual(11)
  })

  it.each(stepPairs)('every golden StepReply pair gives a frame that passes the frame schema and validateToolResultForCall: %s', (_file, reply, request) => {
    const call = modelStep(request)
    const result = admit('StepResult', build(call, { kind: 'reply', reply }), call)
    expect(statuses(result.results)).toEqual(statuses(reply.results))
    expect(result.url).toBe(reply.page.url)
    expect(result.timings).toEqual(reply.timings)
    if (reply.page.observation !== '') expect(result.observation.startsWith(`${reply.page.observation}\n[last] actions=${reply.results.length} took_ms=`)).toBe(true)
  })

  it('the take-over pair gives ok, ok, refused_user_control, refused_user_control, a withheld page and no [last]', () => {
    const reply = goldenValue('StepReply', 'StepReply.takeover.json')
    const call = modelStep(goldenValue('StepRequest', 'StepRequest.takeover.json'))
    const result = admit('StepResult', build(call, { kind: 'reply', reply }), call)
    expect(result.results.map((r) => r.status)).toEqual(['ok', 'ok', 'refused_user_control', 'refused_user_control'])
    expect(result.withheld).toBe('user_control')
    expect(result.observation).toBe('')
  })

  it.each(['invalid_request', 'invalid_call'] as const)('%s gives rejected invalid_call with [last] rejected=invalid_call', (code) => {
    const result = admit('StepResult', build(CLICK_CLICK_READ, stepOutcomeOf(code)), CLICK_CLICK_READ)
    expect(result.rejected).toEqual({ reason: 'invalid_call' })
    expect(result.results).toEqual([])
    expect(result.observation.endsWith('\n[last] rejected=invalid_call')).toBe(true)
  })

  it('no_running_task gives rejected no_running_task', () => {
    const result = admit('StepResult', build(CLICK_CLICK_READ, stepOutcomeOf('no_running_task')), CLICK_CLICK_READ)
    expect(result.rejected).toEqual({ reason: 'no_running_task' })
    expect(result.observation.endsWith('\n[last] rejected=no_running_task')).toBe(true)
  })

  it.each(['busy', 'no_view'] as const)('%s gives not_sent at index 0 and after_failure after it', (code) => {
    const result = admit('StepResult', build(CLICK_CLICK_READ, stepOutcomeOf(code)), CLICK_CLICK_READ)
    expect(statuses(result.results)).toEqual(['not_run/not_sent', 'not_run/after_failure', 'not_run/after_failure'])
    expect(result.results.map((r) => r.ref)).toEqual([3, 4, undefined])
  })

  it('invalid_reply gives every action outcome_unknown invalid_result', () => {
    const result = admit('StepResult', build(CLICK_CLICK_READ, stepOutcomeOf('invalid_reply')), CLICK_CLICK_READ)
    expect(statuses(result.results)).toEqual(['outcome_unknown/invalid_result', 'outcome_unknown/invalid_result', 'outcome_unknown/invalid_result'])
  })

  it('no_runtime gives every action outcome_unknown invalid_result, as before the code had a name', () => {
    const result = admit('StepResult', build(CLICK_CLICK_READ, stepOutcomeOf('no_runtime')), CLICK_CLICK_READ)
    expect(statuses(result.results)).toEqual(['outcome_unknown/invalid_result', 'outcome_unknown/invalid_result', 'outcome_unknown/invalid_result'])
  })

    it('native_unresponsive gives every action outcome_unknown no_response', () => {
    const result = admit('StepResult', build(CLICK_CLICK_READ, stepOutcomeOf('native_unresponsive')), CLICK_CLICK_READ)
    expect(statuses(result.results)).toEqual(['outcome_unknown/no_response', 'outcome_unknown/no_response', 'outcome_unknown/no_response'])
  })

  it('a new_tab with target_id gets its echo from the call', () => {
    const call = step([{ type: 'new_tab', target_id: 't1' }])
    const reply: StepReply = {
      results: [{ index: 0, type: 'new_tab', status: 'not_run', reason: 'not_sent', detail: 'phase_unavailable', ms: 0 }],
      page: BASIC,
      timings: TIMINGS,
    }
    const result = admit('StepResult', build(call, { kind: 'reply', reply }), call)
    expect(result.results).toEqual([{ index: 0, type: 'new_tab', status: 'not_run', reason: 'not_sent', detail: 'phase_unavailable', ms: 0, target_id: 't1' }])
    expect(result.observation).toContain('\n  0 new_tab target="t1" not_run reason=not_sent')
  })

  it('an oversize reply falls back to unknown invalid_result with a short page', () => {
    const call = step([{ type: 'click', ref: 3 }])
    const items = Array.from({ length: 100 }, () => ({ kind: 'text' as const, text: '中'.repeat(250) }))
    const observation = renderObservation({
      page: { host: 'blinkit.com', path: '/prn/whey/prid/1', stage: 'product', tab: 0, tabs: 1, title: 'Whey' },
      blocking: [],
      content: { count: items.length, items },
      reads: [],
      signals: {},
    })
    const reply: StepReply = {
      results: [{ index: 0, type: 'click', ref: 3, status: 'ok', ms: 5 }],
      page: { ...BASIC, observation, stage: 'product' },
      timings: TIMINGS,
    }
    expect(new TextEncoder().encode(JSON.stringify(reply)).length).toBeGreaterThan(MAX_DEVICE_RESULT_BYTES)
    const result = admit('StepResult', build(call, { kind: 'reply', reply }), call)
    expect(statuses(result.results)).toEqual(['outcome_unknown/invalid_result'])
    expect(result.url).toBe(UNAVAILABLE_URL)
  })

  it.each([15_957, 15_990, 15_995, 16_000])('a valid native click reply of %i units keeps its ok status, its page and a [last] section under the unit cap', (units) => {
    const call = step([{ type: 'click', ref: 3 }])
    const golden = goldenValue('StepReply', 'StepReply.read-text.json')
    const page = paddedPage(golden.page, units, false)
    const reply = parseContract('StepReply', { results: [{ index: 0, type: 'click', ref: 3, status: 'ok', ms: 5 }], page, timings: TIMINGS })
    if (!reply.ok) throw new Error('the padded click reply fails StepReply')
    const result = admit('StepResult', build(call, { kind: 'reply', reply: reply.value }), call)
    expect([statuses(result.results), result.url, result.observation.length <= OBSERVATION_MAX_UNITS]).toEqual([['ok/'], page.url, true])
    expect(result.observation.endsWith(`[last] actions=1 took_ms=${TIMINGS.act_ms}\n  0 click ref=3 ok`)).toBe(true)
  })

  it('the read-text golden padded to 15,995 units keeps ok, ok and its [read] block under the unit cap', () => {
    const call = modelStep(goldenValue('StepRequest', 'StepRequest.read-text.json'))
    const golden = goldenValue('StepReply', 'StepReply.read-text.json')
    const reply = parseContract('StepReply', { ...golden, page: paddedPage(golden.page, 15_995, true) })
    if (!reply.ok) throw new Error('the padded read-text reply fails StepReply')
    const result = admit('StepResult', build(call, { kind: 'reply', reply: reply.value }), call)
    expect([statuses(result.results), result.url, result.observation.length <= OBSERVATION_MAX_UNITS]).toEqual([['ok/', 'ok/'], golden.page.url, true])
    expect(result.observation).toContain('\n[read] index=0 kind=text chars=251\n')
  })

  it('with no content item and no landmark to cut, the trim cuts [read] lines and keeps chars equal to the kept text', () => {
    const call = modelStep(goldenValue('StepRequest', 'StepRequest.read-text.json'))
    const golden = goldenValue('StepReply', 'StepReply.read-text.json')
    const parsed = parseObservation(golden.page.observation)
    if (!parsed.ok || parsed.value.offscreen === undefined) throw new Error('the read-text golden does not parse')
    const layer = { kind: 'app_wall' as const, label: 'Get the blinkit app', covers: 38, items: Array.from({ length: 30 }, () => ({ kind: 'text' as const, text: 'b'.repeat(290) })) }
    const texts = [...(parsed.value.reads[0]?.texts ?? [])]
    const doc = (): ObservationDoc => ({
      ...parsed.value,
      blocking: [layer],
      content: { count: 0, items: [] },
      offscreen: { above: 0, below: 64 },
      reads: [{ index: 0, kind: 'text', chars: texts.reduce((sum, text) => sum + text.length, 0), texts }],
    })
    while (renderObservation(doc()).length < 16_000 - 250) texts.push('r'.repeat(100))
    texts.push('r')
    texts[texts.length - 1] = 'r'.repeat(1 + 16_000 - renderObservation(doc()).length)
    const reply = parseContract('StepReply', { ...golden, page: { ...golden.page, observation: renderObservation(doc()) } })
    if (!reply.ok) throw new Error('the padded read reply fails StepReply')
    const result = admit('StepResult', build(call, { kind: 'reply', reply: reply.value }), call)
    const read = parseObservation(result.observation)
    if (!read.ok) throw new Error('the trimmed observation does not parse')
    const block = read.value.reads[0]
    expect([statuses(result.results), result.observation.length <= OBSERVATION_MAX_UNITS, result.observation_meta.truncated, (block?.truncated ?? 0) > 0]).toEqual([['ok/', 'ok/'], true, true, true])
    expect(block?.chars).toBe(block?.texts.reduce((sum, text) => sum + text.length, 0))
  })

  it.each(['recovery_without_receipt', 'app_restarted'] as const)('%s gives every action outcome_unknown and passes I05', (reason) => {
    const call = step([
      { type: 'click', ref: 3 },
      { type: 'input_text', ref: 5, text: 'whey' },
      { type: 'get_text' },
      { type: 'click', ref: 6 },
    ])
    const result = admit('StepResult', build(call, { kind: 'unknown', reason, page: BASIC }), call)
    expect(statuses(result.results)).toEqual(Array.from({ length: 4 }, () => `outcome_unknown/${reason}`))
    expect(result.url).toBe(BASIC.url)
  })

  it('the frame turn_id equals the submission ID', () => {
    const one: unknown = JSON.parse(build(CLICK_CLICK_READ, { kind: 'not_run', page: null }, uuid(21)))
    const two: unknown = JSON.parse(build(startCall(false), { kind: 'cancelled' }, uuid(22)))
    const turnOf = (frame: unknown) => (typeof frame === 'object' && frame !== null && 'turn_id' in frame ? frame.turn_id : null)
    expect([turnOf(one), turnOf(two)]).toEqual([uuid(21), uuid(22)])
  })
})

describe('toStepRequest', () => {
  it('toStepRequest resolves a navigate target_id to the target URL and sets deadline_ms 30000', () => {
    const call = step([{ type: 'click', ref: 3 }, { type: 'navigate', target_id: 't1' }], 'tu_9')
    expect(toStepRequest(call, SPEC)).toEqual({
      task_id: TASK,
      tool_use_id: 'tu_9',
      actions: [{ type: 'click', ref: 3 }, { type: 'navigate', target_id: 't1', url: TARGET_URL }],
      deadline_ms: 30000,
    })
  })

  it('toStepRequest returns null for an unknown target_id', () => {
    expect(toStepRequest(step([{ type: 'navigate', target_id: 't9' }]), SPEC)).toBeNull()
  })
})

describe('the last rung of each ladder passes for each tool', () => {
  const goldenCalls = stepPairs.map(([file, , request]) => [file, modelStep(request)] as const)

  it.each(goldenCalls)('browser_step unknown with no page passes for every reason: %s', (_file, call) => {
    for (const reason of UNKNOWN_REASONS) {
      const result = admit('StepResult', build(call, { kind: 'unknown', reason, page: null }), call)
      expect(statuses(result.results)).toEqual(call.input.actions.map(() => `outcome_unknown/${reason}`))
      expect(result.url).toBe(UNAVAILABLE_URL)
    }
  })

  it.each(StepRejectReason.options)('browser_step rejected %s passes', (reason) => {
    const result = admit('StepResult', build(CLICK_CLICK_READ, { kind: 'rejected', reason }), CLICK_CLICK_READ)
    expect(result.rejected).toEqual({ reason })
    expect(result.url).toBe(UNAVAILABLE_URL)
  })

  it('browser_step reply, not_run and unknown with a broken page fall to the unavailable page', () => {
    const reply: StepReply = { results: [{ index: 0, type: 'click', ref: 3, status: 'ok' }, { index: 1, type: 'click', ref: 4, status: 'ok' }, { index: 2, type: 'get_text', status: 'ok' }], page: BROKEN, timings: TIMINGS }
    const fromReply = admit('StepResult', build(CLICK_CLICK_READ, { kind: 'reply', reply }), CLICK_CLICK_READ)
    const notRun = admit('StepResult', build(CLICK_CLICK_READ, { kind: 'not_run', page: BROKEN }), CLICK_CLICK_READ)
    const unknown = admit('StepResult', build(CLICK_CLICK_READ, { kind: 'unknown', reason: 'no_response', page: BROKEN }), CLICK_CLICK_READ)
    expect([fromReply, notRun, unknown].map((result) => [result.url, ...statuses(result.results)])).toEqual([
      [UNAVAILABLE_URL, 'outcome_unknown/invalid_result', 'outcome_unknown/invalid_result', 'outcome_unknown/invalid_result'],
      [UNAVAILABLE_URL, 'outcome_unknown/invalid_result', 'outcome_unknown/invalid_result', 'outcome_unknown/invalid_result'],
      [UNAVAILABLE_URL, 'outcome_unknown/no_response', 'outcome_unknown/no_response', 'outcome_unknown/no_response'],
    ])
  })

  it('confirm_listing cancelled passes, and an auto_accepted answer for an unsure verdict falls to cancelled', () => {
    const unsure: typeof CONFIRM = { ...CONFIRM, input: { ...CONFIRM.input, verdict: 'unsure' } }
    const answer: AnswerFor<'confirm_listing'> = { tool: 'confirm_listing', decision: 'auto_accepted' }
    expect(admit('ConfirmListingResult', build(CONFIRM, { kind: 'cancelled' }), CONFIRM).decision).toBe('cancelled')
    expect(admit('ConfirmListingResult', build(unsure, { kind: 'answer', answer, page: null }), unsure).decision).toBe('cancelled')
  })

  it('request_handoff cancelled passes, and an approved answer for a login handoff falls to cancelled', () => {
    const answer: AnswerFor<'request_handoff'> = { tool: 'request_handoff', outcome: 'approved', user_ms: 1200 }
    expect(admit('RequestHandoffResult', build(HANDOFF, { kind: 'cancelled' }), HANDOFF).outcome).toBe('cancelled')
    expect(admit('RequestHandoffResult', build(HANDOFF, { kind: 'answer', answer, page: BASIC }), HANDOFF).outcome).toBe('cancelled')
  })

  it('stop_at_payment cancelled passes', () => {
    expect(admit('StopAtPaymentResult', build(PAYMENT, { kind: 'cancelled' }), PAYMENT).outcome).toBe('cancelled')
  })

  it('start_purchase_task started without a persisted grant falls to cancelled, and cancelled passes', () => {
    const ungranted = startCall(false)
    const fallback = admit('StartPurchaseTaskResult', build(ungranted, { kind: 'started', grant: GRANT, page: BASIC }), ungranted)
    const cancelled = admit('StartPurchaseTaskResult', build(ungranted, { kind: 'cancelled' }), ungranted)
    expect([fallback.status, cancelled.status]).toEqual(['cancelled', 'cancelled'])
  })
})

describe('buildResultFrame for the Start (N21-D24)', () => {
  it('a started result with an out-of-scope page uses the unavailable snapshot', () => {
    const call = startCall(true)
    const result = admit('StartPurchaseTaskResult', build(call, { kind: 'started', grant: GRANT, page: snapshot('https://example.org/item', 'product') }), call)
    expect(result.status).toBe('started')
    expect(result.status === 'started' ? result.page.url : null).toBe(UNAVAILABLE_URL)
  })

  it('a started result with a null page uses the unavailable snapshot', () => {
    const call = startCall(true)
    const result = admit('StartPurchaseTaskResult', build(call, { kind: 'started', grant: GRANT, page: null }), call)
    expect(result.status === 'started' ? result.page.url : result.status).toBe(UNAVAILABLE_URL)
  })

  it('a started result carries the grant settings, target and contracts', () => {
    const call = startCall(true)
    const result = admit('StartPurchaseTaskResult', build(call, { kind: 'started', grant: GRANT, page: BASIC }), call)
    expect(result).toEqual({ source: 'phone', tool_use_id: 'tu_start', status: 'started', contracts: AGENT_CONTRACT, settings: SETTINGS, target_id: 't1', page: BASIC })
  })

  it('a cancelled Start result passes with the contracts of the task', () => {
    for (const call of [startCall(false), startCall(true)]) {
      expect(admit('StartPurchaseTaskResult', build(call, { kind: 'cancelled' }), call)).toEqual({ source: 'phone', tool_use_id: 'tu_start', status: 'cancelled', contracts: AGENT_CONTRACT })
    }
  })
})

describe('buildResultFrame for the control tools (N21-D22, N21-D49)', () => {
  it.each(ConfirmListingResult.shape.decision.options)('each confirm_listing decision gives a valid frame: %s', (decision) => {
    const result = admit('ConfirmListingResult', build(CONFIRM, { kind: 'answer', answer: { tool: 'confirm_listing', decision }, page: null }), CONFIRM)
    expect(result).toEqual({ source: 'phone', tool_use_id: 'tu_confirm', decision })
  })

  it('request_handoff resolved passes with a page and without a page', () => {
    const answer: AnswerFor<'request_handoff'> = { tool: 'request_handoff', outcome: 'resolved', user_ms: 4200 }
    const withPage = admit('RequestHandoffResult', build(HANDOFF, { kind: 'answer', answer, page: BASIC }), HANDOFF)
    const withoutPage = admit('RequestHandoffResult', build(HANDOFF, { kind: 'answer', answer, page: null }), HANDOFF)
    expect(withPage).toEqual({ source: 'phone', tool_use_id: 'tu_handoff', outcome: 'resolved', user_ms: 4200, page: BASIC })
    expect(withoutPage).toMatchObject({ source: 'phone', tool_use_id: 'tu_handoff', outcome: 'resolved', user_ms: 4200, page: { url: UNAVAILABLE_URL } })
  })

  it('request_handoff gives each outcome that its kind allows', () => {
    const outside: typeof HANDOFF = { ...HANDOFF, input: { status_line: 'Leave the store', kind: 'outside_host', reason: 'The payment page is on a bank host', host: 'bank.example.com' } }
    const approved = admit('RequestHandoffResult', build(outside, { kind: 'answer', answer: { tool: 'request_handoff', outcome: 'approved', user_ms: 900, host_approved: 'bank.example.com' }, page: null }), outside)
    expect(approved).toEqual({ source: 'phone', tool_use_id: 'tu_handoff', outcome: 'approved', user_ms: 900, host_approved: 'bank.example.com' })
    const outcomes = RequestHandoffResult.shape.outcome.options.filter((outcome) => outcome !== 'approved' && outcome !== 'resolved')
    for (const outcome of outcomes) {
      expect(admit('RequestHandoffResult', build(HANDOFF, { kind: 'answer', answer: { tool: 'request_handoff', outcome, user_ms: 10 }, page: null }), HANDOFF).outcome).toBe(outcome)
    }
  })

  it('stop_at_payment confirmation_seen with a non-confirmation page falls back to user_says_ordered', () => {
    const answer: AnswerFor<'stop_at_payment'> = { tool: 'stop_at_payment', outcome: 'confirmation_seen' }
    const confirmation = snapshot('https://blinkit.com/order/1', 'confirmation')
    const seen = admit('StopAtPaymentResult', build(PAYMENT, { kind: 'answer', answer, page: confirmation }), PAYMENT)
    const wrongStage = admit('StopAtPaymentResult', build(PAYMENT, { kind: 'answer', answer, page: BASIC }), PAYMENT)
    const noPage = admit('StopAtPaymentResult', build(PAYMENT, { kind: 'answer', answer, page: null }), PAYMENT)
    expect(seen).toEqual({ source: 'phone', tool_use_id: 'tu_pay', outcome: 'confirmation_seen', confirmation })
    expect([wrongStage, noPage]).toEqual([
      { source: 'phone', tool_use_id: 'tu_pay', outcome: 'user_says_ordered' },
      { source: 'phone', tool_use_id: 'tu_pay', outcome: 'user_says_ordered' },
    ])
  })

  it('stop_at_payment gives each other outcome unchanged', () => {
    const outcomes = StopAtPaymentResult.shape.outcome.options.filter((outcome) => outcome !== 'confirmation_seen')
    for (const outcome of outcomes) {
      expect(admit('StopAtPaymentResult', build(PAYMENT, { kind: 'answer', answer: { tool: 'stop_at_payment', outcome }, page: BASIC }), PAYMENT)).toEqual({ source: 'phone', tool_use_id: 'tu_pay', outcome })
    }
  })

  it('every control tool has a cancelled rung that passes', () => {
    const calls: { readonly [T in ControlTool]: Extract<HeldCall, { name: T }> } = { confirm_listing: CONFIRM, request_handoff: HANDOFF, stop_at_payment: PAYMENT }
    const frames = [build(calls.confirm_listing, { kind: 'cancelled' }), build(calls.request_handoff, { kind: 'cancelled' }), build(calls.stop_at_payment, { kind: 'cancelled' })]
    expect([
      admit('ConfirmListingResult', frames[0] ?? '', CONFIRM).decision,
      admit('RequestHandoffResult', frames[1] ?? '', HANDOFF).outcome,
      admit('StopAtPaymentResult', frames[2] ?? '', PAYMENT).outcome,
    ]).toEqual(['cancelled', 'cancelled', 'cancelled'])
  })
})

describe('nativeContext', () => {
  function task(settings: TaskState['settings']): TaskState {
    const parsed = parseContract('TaskState', {
      task_id: TASK,
      revision: 3,
      contracts: AGENT_CONTRACT,
      status: 'created',
      spec: SPEC,
      settings,
      step_count: 0,
      active_run_id: null,
      executor: null,
      pending: { tool_use_id: 'tu_start', name: 'start_purchase_task', phase: 'start', expires_at: 1_800_000_000_000 },
    })
    if (!parsed.ok) throw new Error('the test task fails TaskState')
    return parsed.value
  }

  it('nativeContext builds a NativeTaskContext that parses, and returns null with no settings and no grant', () => {
    const fromGrant = nativeContext(task(null), EXEC, GRANT)
    const fromTask = nativeContext(task({ max_total_inr: 4000, auto_pick_address: false, auto_apply_coupon: true }), EXEC, null)
    expect(parseContract('NativeTaskContext', fromGrant).ok).toBe(true)
    expect(parseContract('NativeTaskContext', fromTask).ok).toBe(true)
    expect(fromGrant).toEqual({ task_id: TASK, contracts: AGENT_CONTRACT, executor_id: EXEC, spec: SPEC, settings: SETTINGS })
    expect(fromTask?.settings).toEqual({ max_total_inr: 4000, auto_pick_address: false, auto_apply_coupon: true })
    expect(nativeContext(task(null), EXEC, null)).toBeNull()
  })
})
