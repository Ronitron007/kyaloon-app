import { describe, expect, it } from 'vitest'
import {
  parseContract,
  renderLastSection,
  toObservationResultLine,
  type SchemaName,
  type StepReply,
  type StepResult,
} from '../../agent-contracts'
import { createAgentBrowser } from '../../browser/agentBrowser'
import { goldenText } from '../../browser/testSupport'
import { AGENT_CONTRACT } from '../contract'
import { APPROVAL_SEEDS, HANDOFF_SEEDS, LISTING_SEEDS, PAYMENT_SEEDS, TALL_SEEDS } from './control-seeds'
import { createFakeNative } from './fake-native'
import type { WorkerOut } from './fake-worker'
import { LAB_USAGE_LINES, createLabWorker, type LabWorker } from './lab-worker'
import { createSharedLog } from './log'

const CHAT = '5b1c7e0a-8d2f-4c3b-9a1e-0f6d2c4b8a10'
const EXEC = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
const SETTINGS = { max_total_inr: 3000, auto_pick_address: false, auto_apply_coupon: false }

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
}

function uuids(start: number): () => string {
  let next = start
  return () => uuid(next++)
}

interface LogLine {
  readonly command?: string
  readonly url?: string
  readonly error?: string
  readonly tool?: string
  readonly dir?: 'in' | 'out'
  readonly connection_id?: string
  readonly frame?: Record<string, unknown>
  readonly digest?: string
  readonly dropped?: boolean
}

interface Phone {
  readonly lab: LabWorker
  readonly frames: WorkerOut[]
  readonly lines: () => LogLine[]
  connect(): string
  send(connectionId: string, frame: unknown): readonly WorkerOut[]
  command(line: string): readonly WorkerOut[]
}

function phone(): Phone {
  const text: string[] = []
  const lab = createLabWorker({ chatId: CHAT, newId: uuids(1), now: () => 1_760_000_000_000, random: () => 0.5, log: (line) => text.push(line) })
  const frames: WorkerOut[] = []
  const keep = (out: readonly WorkerOut[]) => {
    frames.push(...out)
    return out
  }
  const send = (connectionId: string, frame: unknown) => keep(lab.receive(connectionId, JSON.stringify(frame)))
  const connect = () => {
    const ready = lab.connect()
    frames.push(ready)
    send(ready.connectionId, { type: 'resume', last_seq: 0, agent: { protocol: 1, contracts: AGENT_CONTRACT, executor_id: EXEC } })
    return ready.connectionId
  }
  return { lab, frames, lines: () => text.map((line): LogLine => JSON.parse(line)), connect, send, command: (line) => keep(lab.command(line)) }
}

function only(out: readonly WorkerOut[], type: string): Record<string, unknown> {
  const found = out.filter((item) => item.frame['type'] === type)
  if (found.length !== 1) throw new Error(`expected one ${type} frame, got ${found.length}`)
  const frame = found[0]?.frame
  if (frame === undefined) throw new Error(`no ${type} frame`)
  return frame
}

function deliveryIn(out: readonly WorkerOut[]) {
  const frame = out.find((item) => item.frame['type'] === 'tool_use' && 'agent' in item.frame)?.frame
  const parsed = parseContract('DeviceDelivery', frame)
  if (!parsed.ok) throw new Error('no valid device delivery')
  return parsed.value
}

function resultFrame(turnId: string, toolUseId: string, taskId: string, json: unknown): Record<string, unknown> {
  return {
    type: 'tool_result',
    turn_id: turnId,
    tool_use_id: toolUseId,
    agent: { task_id: taskId, executor_id: EXEC },
    content: [{ type: 'tool_result', tool_use_id: toolUseId, content: [{ type: 'json', json }] }],
  }
}

function startedPayload(toolUseId: string): Record<string, unknown> {
  const loaded = parseContract('LoadUrlReply', JSON.parse(goldenText('LoadUrlReply.ok.json')))
  if (!loaded.ok) throw new Error('the LoadUrlReply golden fails its schema')
  const golden = loaded.value.page
  const page = { ...golden, url: 'https://example.com/', observation: golden.observation.replace('host="blinkit.com" path="/prn/whey/prid/1"', 'host="example.com" path="/"') }
  return { source: 'phone', tool_use_id: toolUseId, status: 'started', contracts: AGENT_CONTRACT, settings: SETTINGS, target_id: 't1', page }
}

function phoneResult(reply: StepReply, toolUseId: string): StepResult {
  const last = renderLastSection({ kind: 'actions', actions: reply.results.length, took_ms: reply.timings.act_ms, results: reply.results.map(toObservationResultLine) })
  const observation = reply.page.observation === '' ? '' : `${reply.page.observation}\n${last}`
  return { ...reply.page, observation, source: 'phone', tool_use_id: toolUseId, results: reply.results, timings: reply.timings }
}

async function stepResult(out: readonly WorkerOut[], turnId: string): Promise<{ readonly toolUseId: string; readonly frame: Record<string, unknown> }> {
  const delivery = deliveryIn(out)
  const request = parseContract('StepRequest', { task_id: delivery.agent.task_id, tool_use_id: delivery.block.id, actions: delivery.block.input['actions'], deadline_ms: 30_000 })
  if (!request.ok) throw new Error('the delivery input is not a native step')
  const native = createFakeNative(createSharedLog())
  const reply = createAgentBrowser(native.forProcess(1)).step(request.value)
  native.release()
  const payload = phoneResult(await reply, delivery.block.id)
  return { toolUseId: delivery.block.id, frame: resultFrame(turnId, delivery.block.id, delivery.agent.task_id, payload) }
}

function started(p: Phone): { readonly conn: string; readonly taskId: string } {
  const conn = p.connect()
  const state = parseContract('TaskStateFrame', only(p.command('task'), 'task_state'))
  if (!state.ok || state.value.task === null || state.value.task.pending === null) throw new Error('the task command sent no open Start')
  const task = state.value.task
  const pending = task.pending
  if (pending === null) throw new Error('no open Start')
  p.send(conn, { type: 'task_start', request_id: uuid(100), task_id: task.task_id, tool_use_id: pending.tool_use_id, executor_id: EXEC, contracts: AGENT_CONTRACT, target_id: 't1', settings: SETTINGS })
  p.send(conn, resultFrame(uuid(101), pending.tool_use_id, task.task_id, startedPayload(pending.tool_use_id)))
  return { conn, taskId: task.task_id }
}

function schemaOf(frame: Record<string, unknown>): SchemaName {
  switch (frame['type']) {
    case 'session_ready':
      return 'SessionReady'
    case 'resume_begin':
      return 'ResumeBegin'
    case 'resume_complete':
      return 'agent' in frame ? 'AgentResumeComplete' : 'ResumeComplete'
    case 'tool_use':
      return 'agent' in frame ? 'DeviceDelivery' : 'AgentToolUseFrame'
    case 'agent_activity':
      return 'AgentActivityFrame'
    case 'turn_begin':
      return 'TurnBeginFrame'
    case 'turn_end':
      return 'reason' in frame ? 'AgentTurnEndFrame' : 'TurnEndFrame'
    case 'tool_result_ack':
      return 'ToolResultAck'
    case 'task_state':
      return 'TaskStateFrame'
    case 'task_start_granted':
      return 'TaskStartGranted'
    case 'error':
      return 'BuyingErrorFrame'
    default:
      return 'AgentServerFrame'
  }
}

function digestsOf(p: Phone, toolUseId: string): string[] {
  return p.lines().flatMap((line) => (line.dir === 'in' && line.frame?.['tool_use_id'] === toolUseId && typeof line.digest === 'string' ? [line.digest] : []))
}

describe('the scripted lab Worker (N21-D43)', () => {
  it('every frame of the scenario passes parseContract for its schema', async () => {
    const p = phone()
    const { conn, taskId } = started(p)
    const first = await stepResult(p.command('step'), uuid(200))
    p.send(conn, first.frame)
    const second = await stepResult(p.command('step-drop-ack'), uuid(201))
    p.send(conn, second.frame)
    p.send(conn, { type: 'heartbeat', task_id: taskId })
    p.lab.disconnect(conn)
    const next = p.connect()
    p.send(next, second.frame)
    p.send(next, second.frame)
    p.command('status')
    expect(new Set(p.frames.map((item) => item.frame['type']))).toEqual(
      new Set(['session_ready', 'resume_begin', 'resume_complete', 'task_state', 'tool_use', 'task_start_granted', 'tool_result_ack', 'turn_begin', 'agent_activity', 'turn_end']),
    )
    const failures = p.frames.flatMap((item) => {
      const schema = schemaOf(item.frame)
      return parseContract(schema, item.frame).ok && parseContract('AgentServerFrame', item.frame).ok ? [] : [`${schema}: ${JSON.stringify(item.frame)}`]
    })
    expect(failures).toEqual([])
    expect(p.lines().filter((line) => line.dir === 'out').map((line) => line.frame)).toEqual(p.frames.map((item) => item.frame))
  })

  it('the scenario grants a valid task_start and acks a valid started result accepted', () => {
    const p = phone()
    const conn = p.connect()
    const created = p.command('task')
    const state = parseContract('TaskStateFrame', only(created, 'task_state'))
    if (!state.ok || state.value.task === null || state.value.task.pending === null) throw new Error('no open Start')
    const task = state.value.task
    const startId = task.pending?.tool_use_id ?? ''
    expect(task.spec.targets.map((target) => target.url)).toEqual(['https://example.com/'])
    expect(task.contracts).toEqual(AGENT_CONTRACT)
    const granted = p.send(conn, { type: 'task_start', request_id: uuid(100), task_id: task.task_id, tool_use_id: startId, executor_id: EXEC, contracts: AGENT_CONTRACT, target_id: 't1', settings: SETTINGS })
    expect(only(granted, 'task_start_granted')).toMatchObject({ request_id: uuid(100), task_id: task.task_id, tool_use_id: startId, connection_id: conn, replayed: false })
    const acked = p.send(conn, resultFrame(uuid(101), startId, task.task_id, startedPayload(startId)))
    expect(only(acked, 'tool_result_ack')).toMatchObject({ turn_id: uuid(101), tool_use_id: startId, disposition: 'accepted' })
    const running = parseContract('TaskStateFrame', only(acked, 'task_state'))
    expect(running.ok && running.value.task?.status).toBe('running')
  })

  it('step-drop-ack drops the ack and the next resume redispatches the call with pending: true', async () => {
    const p = phone()
    const { conn } = started(p)
    const issued = p.command('step-drop-ack')
    const live = deliveryIn(issued)
    expect(live.pending).toBeUndefined()
    const result = await stepResult(issued, uuid(200))
    expect(p.send(conn, result.frame)).toEqual([])
    expect(p.lines().filter((line) => line.dropped === true).map((line) => line.frame?.['turn_id'])).toEqual([uuid(200)])
    p.lab.disconnect(conn)
    const before = p.frames.length
    const next = p.connect()
    const redispatch = deliveryIn(p.frames.slice(before))
    expect([redispatch.block.id, redispatch.pending, redispatch.agent.connection_id]).toEqual([result.toolUseId, true, next])
    expect(only(p.send(next, result.frame), 'tool_result_ack')).toMatchObject({ turn_id: uuid(200), tool_use_id: result.toolUseId, disposition: 'accepted' })
  })

  it('a resend of the stored frame gets duplicate with the same digest', async () => {
    const p = phone()
    const { conn } = started(p)
    const result = await stepResult(p.command('step'), uuid(200))
    const first = only(p.send(conn, result.frame), 'tool_result_ack')
    const again = only(p.send(conn, result.frame), 'tool_result_ack')
    expect([first['disposition'], again['disposition']]).toEqual(['accepted', 'duplicate'])
    expect(again['result_seq']).toBe(first['result_seq'])
    const digests = digestsOf(p, result.toolUseId)
    expect(digests).toHaveLength(2)
    expect(digests[0]).toBe(digests[1])
    const other = await stepResult(p.command('step'), uuid(201))
    p.send(conn, other.frame)
    expect(digestsOf(p, other.toolUseId)[0]).not.toBe(digests[0])
  })
})

function issuedCall(out: readonly WorkerOut[]): { readonly name: string; readonly input: unknown } {
  const delivery = deliveryIn(out)
  return { name: delivery.block.name, input: delivery.block.input }
}

describe('the lab Worker control commands (N22-D14, N22-D53)', () => {
  it.each(Object.entries(LISTING_SEEDS))('listing %s issues confirm_listing with the seed of that verdict', (verdict, seed) => {
    const p = phone()
    started(p)
    expect(issuedCall(p.command(`listing ${verdict}`))).toEqual({ name: 'confirm_listing', input: seed })
  })

  it.each(Object.entries(HANDOFF_SEEDS))('handoff %s issues request_handoff with the seed of that kind', (kind, seed) => {
    const p = phone()
    started(p)
    expect(issuedCall(p.command(`handoff ${kind}`))).toEqual({ name: 'request_handoff', input: seed })
  })

  it.each(Object.entries(APPROVAL_SEEDS))('approval %s issues kind approval with that approval', (approval, seed) => {
    const p = phone()
    started(p)
    expect(issuedCall(p.command(`approval ${approval}`))).toEqual({ name: 'request_handoff', input: { ...seed, kind: 'approval', approval } })
  })

  it('pay and pay flagged issue stop_at_payment with the two payment seeds', () => {
    const plain = phone()
    started(plain)
    const flagged = phone()
    started(flagged)
    expect([issuedCall(plain.command('pay')), issuedCall(flagged.command('  pay   flagged '))]).toEqual([
      { name: 'stop_at_payment', input: PAYMENT_SEEDS.plain },
      { name: 'stop_at_payment', input: PAYMENT_SEEDS.flagged },
    ])
  })

  it('listing tall and pay tall issue the seeds at the contract maximum, and the Worker lists both at start (B3-1)', () => {
    const listing = phone()
    started(listing)
    const pay = phone()
    started(pay)
    expect({ issued: [issuedCall(listing.command('listing tall')), issuedCall(pay.command('pay tall'))], listed: LAB_USAGE_LINES.filter((line) => line.endsWith(' tall')) }).toEqual({
      issued: [
        { name: 'confirm_listing', input: TALL_SEEDS.listing },
        { name: 'stop_at_payment', input: TALL_SEEDS.payment },
      ],
      listed: ['listing tall', 'pay tall'],
    })
  })

  it.each([
    ['listing nope', ['listing exact', 'listing different_pack', 'listing different_product', 'listing unsure']],
    ['listing', ['listing exact', 'listing unsure']],
    ['handoff approve', ['handoff login', 'handoff outside_host', 'handoff stuck']],
    ['approval login', ['approval unit_price_over_cap', 'approval commit_method_selected']],
    ['pay now', ['pay', 'pay flagged']],
    ['pay flagged twice', ['pay', 'pay flagged']],
    ['task now', ['task']],
    ['shop', ['task', 'listing', 'pay']],
  ])('a bad argument writes one error line with the allowed values and issues nothing (%s)', (line, allowed) => {
    const p = phone()
    started(p)
    const framesBefore = p.frames.length
    const linesBefore = p.lines().length
    expect(p.command(line)).toEqual([])
    const written = p.lines().slice(linesBefore)
    expect(written).toHaveLength(1)
    expect(written[0]?.command).toBe(line.trim())
    for (const value of allowed) expect(written[0]?.error).toContain(value)
    expect(p.frames).toHaveLength(framesBefore)
    expect(issuedCall(p.command('listing exact'))).toEqual({ name: 'confirm_listing', input: LISTING_SEEDS.exact })
  })

  it('task with an https URL creates a task for that page with its host in scope, and lists the URL form in the usage', () => {
    const p = phone()
    p.connect()
    const linesBefore = p.lines().length
    const state = parseContract('TaskStateFrame', only(p.command('task https://blinkit.com/cn/whey'), 'task_state'))
    const target = state.ok ? state.value.task?.spec.targets[0] : undefined
    expect([target?.url, target?.domain, target?.scopeHosts]).toEqual(['https://blinkit.com/cn/whey', 'blinkit.com', ['blinkit.com']])
    expect(p.lines().slice(linesBefore).flatMap((line) => (line.command === undefined ? [] : [[line.command, line.url]]))).toEqual([['task', 'https://blinkit.com/cn/whey']])
    expect(LAB_USAGE_LINES.slice(0, 2)).toEqual(['task', 'task <https url>'])
  })

  it.each(['task http://blinkit.com/', 'task blinkit.com', 'task https://blinkit.com/ now'])('%s writes one error line that names the URL form and issues nothing', (line) => {
    const p = phone()
    p.connect()
    const framesBefore = p.frames.length
    const linesBefore = p.lines().length
    expect(p.command(line)).toEqual([])
    const written = p.lines().slice(linesBefore)
    expect(written.map((entry) => entry.error)).toEqual([expect.stringContaining('task <https url>')])
    expect(p.frames).toHaveLength(framesBefore)
  })

  it('the old commands task, step, step-drop-ack and status work as before', async () => {
    const p = phone()
    const conn = p.connect()
    const state = parseContract('TaskStateFrame', only(p.command(' task '), 'task_state'))
    expect(state.ok && state.value.task?.status).toBe('created')
    if (!state.ok || state.value.task === null || state.value.task.pending === null) throw new Error('no open Start')
    const task = state.value.task
    const startId = task.pending?.tool_use_id ?? ''
    p.send(conn, { type: 'task_start', request_id: uuid(100), task_id: task.task_id, tool_use_id: startId, executor_id: EXEC, contracts: AGENT_CONTRACT, target_id: 't1', settings: SETTINGS })
    p.send(conn, resultFrame(uuid(101), startId, task.task_id, startedPayload(startId)))
    const stepOut = p.command('step')
    expect(issuedCall(stepOut).name).toBe('browser_step')
    p.send(conn, (await stepResult(stepOut, uuid(200))).frame)
    const dropOut = p.command('step-drop-ack')
    expect(issuedCall(dropOut).name).toBe('browser_step')
    const dropped = await stepResult(dropOut, uuid(201))
    expect(p.send(conn, dropped.frame)).toEqual([])
    const linesBefore = p.lines().length
    expect(p.command('status')).toEqual([])
    const status = p.lines().slice(linesBefore)
    expect(status.map((line) => [line.command, line.error])).toEqual([['status', undefined]])
  })
})
