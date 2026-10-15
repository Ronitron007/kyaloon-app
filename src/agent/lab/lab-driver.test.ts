import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { isEligibleTarget, parseContract, type StepRequest, type TaskState } from '../agent-contracts'
import { createAgentBrowser } from '../browser/agentBrowser'
import { buildLabContext } from '../browser/lab'
import { AGENT_CONTRACT, type ControlRequest } from '../client'
import { createFakeNative } from '../client/testing/fake-native'
import { createSharedLog } from '../client/testing/log'
import { LAB_ANSWERS, autoStart, describeLedgerRows, labUiPort, loggedBrowser } from './lab-driver'

const CHAT = 'a9e1c3f0-21d4-4b7e-9c58-2f6e0d4b7a21'
const TASK = 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F'
const EXEC = '7c9e6679-7425-40de-944b-e07fc1f90ae7'

function createdTask(): TaskState {
  const context = buildLabContext('https://example.com/', { taskId: TASK, executorId: EXEC })
  if (context === null) throw new Error('the lab context did not build')
  const task = parseContract('TaskState', {
    task_id: TASK,
    revision: 1,
    contracts: AGENT_CONTRACT,
    status: 'created',
    spec: context.spec,
    settings: null,
    step_count: 0,
    active_run_id: null,
    executor: null,
    pending: { tool_use_id: 'toolu_lab_start', name: 'start_purchase_task', phase: 'start', expires_at: 1_760_000_600_000 },
  })
  if (!task.ok) throw new Error(`the lab task fails its schema: ${JSON.stringify(task.errors)}`)
  return task.value
}

describe('the agent lab auto-start', () => {
  it('answers the open Start once with the first target and settings that the Worker grant check admits', () => {
    const task = createdTask()
    const request = autoStart(CHAT, task, new Set())
    const target = task.spec.targets[0]
    expect(request).toEqual({ chatId: CHAT, toolUseId: task.pending?.tool_use_id, targetId: target?.targetId, settings: expect.anything() })
    if (request === null || target === undefined) throw new Error('no start request')
    expect(isEligibleTarget(target)).toBe(true)
    expect(request.settings.max_total_inr).toBeLessThanOrEqual(task.spec.caps.max_total_inr)
    const frame = { type: 'task_start', request_id: randomUUID(), task_id: task.task_id, tool_use_id: request.toolUseId, executor_id: EXEC, contracts: AGENT_CONTRACT, target_id: request.targetId, settings: request.settings }
    const parsed = parseContract('TaskStartRequest', frame)
    expect(parsed.ok ? [] : parsed.errors).toEqual([])
  })

  it('does not answer a Start twice, a granted Start, or a task that left created', () => {
    const task = createdTask()
    const toolUseId = task.pending?.tool_use_id ?? ''
    expect(autoStart(CHAT, task, new Set([toolUseId]))).toBeNull()
    expect(autoStart(CHAT, { ...task, start_grant: { request_id: randomUUID(), target_id: 't1', expires_at: 1_760_000_060_000 } }, new Set())).toBeNull()
    expect(autoStart(CHAT, { ...task, status: 'running', pending: null }, new Set())).toBeNull()
    expect(autoStart(CHAT, null, new Set())).toBeNull()
  })
})

describe('the agent lab UI port', () => {
  const requests: readonly ControlRequest[] = [
    { tool: 'confirm_listing', chatId: CHAT, toolUseId: 'toolu_confirm', recovered: false, input: { status_line: 'Check the listing', verdict: 'exact', evidence: 'Same pack' } },
    { tool: 'request_handoff', chatId: CHAT, toolUseId: 'toolu_handoff', recovered: true, input: { status_line: 'Sign in', kind: 'login', reason: 'The site asks for a sign-in' } },
    { tool: 'stop_at_payment', chatId: CHAT, toolUseId: 'toolu_pay', recovered: false, input: { summary_line: 'Ready to pay', lines: [{ title: 'Whey 1 kg', quantity: 1, unit_price_inr: 2499, line_total_inr: 2499 }], total_inr: 2499 } },
  ]

  it('answers each control tool at once with a contract-valid answer of that tool and logs it', async () => {
    const lines: string[] = []
    const port = labUiPort((line) => lines.push(line))
    const answers = await Promise.all(requests.map((request) => port.answer(request, new AbortController().signal)))
    expect(answers.map((answer) => answer.tool)).toEqual(['confirm_listing', 'request_handoff', 'stop_at_payment'])
    const base = { source: 'phone', tool_use_id: 'toolu_check' }
    const confirm = parseContract('ConfirmListingResult', { ...base, decision: LAB_ANSWERS.confirm_listing.decision })
    const handoff = parseContract('RequestHandoffResult', { ...base, outcome: LAB_ANSWERS.request_handoff.outcome, user_ms: LAB_ANSWERS.request_handoff.user_ms })
    const payment = parseContract('StopAtPaymentResult', { ...base, outcome: LAB_ANSWERS.stop_at_payment.outcome })
    expect([confirm.ok, handoff.ok, payment.ok]).toEqual([true, true, true])
    expect(LAB_ANSWERS.confirm_listing.decision).not.toBe('cancelled')
    expect(LAB_ANSWERS.stop_at_payment.outcome).not.toBe('cancelled')
    expect(lines).toEqual([
      expect.stringContaining('ui confirm_listing toolu_confirm ->'),
      expect.stringContaining('ui request_handoff toolu_handoff recovered ->'),
      expect.stringContaining('ui stop_at_payment toolu_pay ->'),
    ])
  })
})

describe('the agent lab native log', () => {
  const request: StepRequest = { task_id: TASK, tool_use_id: 'toolu_lab_step', actions: [{ type: 'get_page_info' }, { type: 'scroll', direction: 'down' }], deadline_ms: 30_000 }

  it('logs each native step with its tool use ID and its result, and passes the reply through', async () => {
    const fake = createFakeNative(createSharedLog())
    const lines: string[] = []
    const browser = loggedBrowser(createAgentBrowser(fake.forProcess(1)), (line) => lines.push(line))
    const pending = browser.step(request)
    fake.release()
    const reply = await pending
    expect(fake.steps('toolu_lab_step')).toBe(1)
    expect(lines).toEqual(['native step toolu_lab_step get_page_info,scroll', `native step toolu_lab_step get_page_info,scroll -> ${reply.results.map((result) => result.status).join(',')} ${reply.page.url}`])
  })

  it('logs a native failure by its code and rethrows it', async () => {
    const fake = createFakeNative(createSharedLog())
    const lines: string[] = []
    const browser = loggedBrowser(createAgentBrowser(fake.forProcess(1)), (line) => lines.push(line))
    fake.failNext('busy')
    await expect(browser.step(request)).rejects.toMatchObject({ code: 'busy' })
    expect(lines.at(-1)).toBe('native step toolu_lab_step get_page_info,scroll -> failed busy')
  })
})

describe('the agent lab ledger panel', () => {
  it('shows a receipt row as open and a stored and acked row as settled', () => {
    expect(
      describeLedgerRows([
        { tool_use_id: 'toolu_a', task_id: TASK, submission_id: null, settled: null, received_at: 1 },
        { tool_use_id: 'toolu_b', task_id: TASK, submission_id: 'sub-1', settled: 'accepted', received_at: 2 },
      ]),
    ).toEqual([`toolu_a ${TASK} receipt open`, `toolu_b ${TASK} frame sub-1 settled accepted`])
  })
})
