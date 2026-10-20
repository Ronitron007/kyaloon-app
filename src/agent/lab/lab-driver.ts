import type { TaskSettings, TaskSpec, TaskState } from '../agent-contracts'
import { AgentBrowserError, type AgentBrowser } from '../browser/agentBrowser'
import type { AgentUiPort, AnswerFor, ControlRequest, ControlTool, StartRequest } from '../client'

export const AGENT_LAB_DATA_STORE_KEY = 'agent_browser_data_store_id.agent_lab'

export const LAB_LEDGER_SQL =
  'SELECT tool_use_id, task_id, submission_id, settled, received_at FROM agent_call WHERE user_id = ? ORDER BY received_at, tool_use_id'

type LabAnswers = { readonly [T in ControlTool]: AnswerFor<T> }

export const LAB_ANSWERS: LabAnswers = {
  confirm_listing: { tool: 'confirm_listing', decision: 'user_accepted' },
  request_handoff: { tool: 'request_handoff', outcome: 'resolved', user_ms: 0 },
  stop_at_payment: { tool: 'stop_at_payment', outcome: 'user_says_not_ordered' },
}

function labSettings(spec: TaskSpec): TaskSettings {
  return { max_total_inr: spec.caps.max_total_inr, auto_pick_address: false, auto_apply_coupon: false }
}

export function openStart(chatId: string, task: TaskState | null): StartRequest | null {
  if (task === null || task.status !== 'created' || task.start_grant !== undefined || task.pending?.phase !== 'start') return null
  const target = task.spec.targets[0]
  if (target === undefined) return null
  return { chatId, toolUseId: task.pending.tool_use_id, targetId: target.targetId, settings: labSettings(task.spec) }
}

export function autoStart(chatId: string, task: TaskState | null, answered: ReadonlySet<string>): StartRequest | null {
  const request = openStart(chatId, task)
  return request === null || answered.has(request.toolUseId) ? null : request
}

export function labUiPort(log: (line: string) => void): AgentUiPort {
  function answer<R extends ControlRequest>(request: R): Promise<AnswerFor<R['tool']>> {
    const tool: R['tool'] = request.tool
    const reply: LabAnswers[R['tool']] = LAB_ANSWERS[tool]
    log(`ui ${tool} ${request.toolUseId}${request.recovered ? ' recovered' : ''} -> ${JSON.stringify(reply)}`)
    return Promise.resolve(reply)
  }
  return { answer }
}

function failureOf(error: unknown): string {
  return error instanceof AgentBrowserError ? error.code : String(error)
}

export function loggedBrowser(browser: AgentBrowser, log: (line: string) => void): AgentBrowser {
  async function traced<T>(call: string, work: () => Promise<T>, detail: (value: T) => string): Promise<T> {
    log(`native ${call}`)
    try {
      const value = await work()
      log(`native ${call} -> ${detail(value)}`)
      return value
    } catch (error) {
      log(`native ${call} -> failed ${failureOf(error)}`)
      throw error
    }
  }
  return {
    configureTask: (request) => traced(`configureTask ${request.task_id}`, () => browser.configureTask(request), () => 'ok'),
    loadUrl: (request) => traced(`loadUrl ${request.request_id} ${request.url}`, () => browser.loadUrl(request), (reply) => `${reply.ok ? 'ok' : 'error'} ${reply.page.url}`),
    observe: (request) => traced(`observe ${request.task_id}`, () => browser.observe(request), (page) => `ok ${page.url}`),
    step: (request) =>
      traced(
        `step ${request.tool_use_id} ${request.actions.map((action) => action.type).join(',')}`,
        () => browser.step(request),
        (reply) => `${reply.results.map((result) => result.status).join(',')} ${reply.page.url}`,
      ),
    cancel: (request) => traced(`cancel ${request.tool_use_id}`, () => browser.cancel(request), (reply) => reply.state),
    clearTask: (request) => traced(`clearTask ${request.task_id}`, () => browser.clearTask(request), () => 'ok'),
    getMode: () => traced('getMode', () => browser.getMode(), (mode) => mode),
  }
}

export function describeLedgerRows(rows: ReadonlyArray<Readonly<Record<string, unknown>>>): readonly string[] {
  return rows.map((row) => {
    const frame = row['submission_id'] === null ? 'receipt' : `frame ${String(row['submission_id'])}`
    const settled = row['settled'] === null ? 'open' : `settled ${String(row['settled'])}`
    return `${String(row['tool_use_id'])} ${String(row['task_id'])} ${frame} ${settled}`
  })
}
