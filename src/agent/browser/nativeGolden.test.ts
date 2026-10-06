import { describe, expect, it } from 'vitest'
import {
  parseContract,
  renderLastSection,
  schemaNames,
  toObservationResultLine,
  validateStepResultForCall,
  type BrowserStep,
  type StepReply,
  type StepResult,
} from '../agent-contracts'

// modules/agent-browser/golden/ holds replies that the Swift logic writes (`swift run logic-checks`).
// The file name starts with the node 06 schema name. Every file must pass that schema.
const raw = import.meta.glob<string>('../../../modules/agent-browser/golden/*.json', { eager: true, import: 'default', query: '?raw' })
const files = Object.entries(raw).map(([path, text]) => [path.split('/').pop() ?? path, text] as const)
const schemas = schemaNames()

describe('node 12 golden replies (Swift output against agent-contracts@1)', () => {
  it('has the golden files', () => {
    expect(files.length).toBeGreaterThanOrEqual(19)
  })

  it.each(files)('%s passes its schema', (file, text) => {
    const schema = schemas.find((name) => name === file.split('.')[0])
    expect(schema, `${file} names an unknown schema`).toBeDefined()
    if (schema === undefined) return
    const result = parseContract(schema, JSON.parse(text))
    expect(result.ok ? [] : result.errors).toEqual([])
  })
})

// Contract I04 to I07: a step reply must also match the call that made it. The Swift logic writes
// StepRequest.<case>.json next to each StepReply.<case>.json for this check.
const byName = new Map<string, string>(files)
const stepPairs = files
  .filter(([file]) => file.startsWith('StepReply.'))
  .map(([file, text]) => [file, text, byName.get(file.replace(/^StepReply\./, 'StepRequest.'))] as const)

/** The phone StepResult that node 21 sends for a reply: the page with its [last] section, and the results. */
function phoneResult(reply: StepReply, toolUseId: string): StepResult {
  const last = renderLastSection({
    kind: 'actions',
    actions: reply.results.length,
    took_ms: reply.timings.act_ms,
    results: reply.results.map(toObservationResultLine),
  })
  const observation = reply.page.observation === '' ? '' : `${reply.page.observation}\n${last}`
  return { ...reply.page, observation, source: 'phone', tool_use_id: toolUseId, results: reply.results, timings: reply.timings }
}

describe('node 12 golden step replies against their calls (contract I04 to I07)', () => {
  it('has a request for every step reply', () => {
    expect(stepPairs.length).toBeGreaterThanOrEqual(11)
    expect(stepPairs.filter(([, , request]) => request === undefined).map(([file]) => file)).toEqual([])
  })

  it.each(stepPairs)('%s matches its call', (file, replyText, requestText) => {
    const reply = parseContract('StepReply', JSON.parse(replyText))
    const request = parseContract('StepRequest', JSON.parse(requestText ?? 'null'))
    expect(reply.ok && request.ok, `${file} or its request fails its schema`).toBe(true)
    if (!reply.ok || !request.ok) return
    const call: BrowserStep = { status_line: 'Golden step', actions: request.value.actions }
    expect(validateStepResultForCall(call, phoneResult(reply.value, request.value.tool_use_id))).toEqual([])
  })
})
