import { afterEach, describe, expect, it } from 'vitest'
import { canonicalJson, parseContract, type JsonObject } from '../agent-contracts'
import { buildResultFrame } from './results'
import {
  RIG_CHAT,
  RIG_TASK,
  createRig,
  rigPayload,
  rigPort,
  rigResumeComplete,
  rigTask,
  rigUuid,
  type Rig,
  type RigLink,
  type RigProcess,
} from './testing/client-rig'

const CLICK: JsonObject = { status_line: 'Open the product', actions: [{ type: 'click', ref: 3 }] }
const OTHER_EXECUTOR = '99999999-9999-4999-8999-999999999999'
const HANDOFF: JsonObject = { status_line: 'Log in to continue', kind: 'login', reason: 'The store asks for a login.' }

const rigs: Rig[] = []

function track(rig: Rig): Rig {
  rigs.push(rig)
  return rig
}

afterEach(() => {
  for (const rig of rigs.splice(0)) rig.dispose()
})

async function row(process: RigProcess, toolUseId: string): Promise<Readonly<Record<string, unknown>> | null> {
  const [found] = await process.sql.all('SELECT frame_json, submission_id, settled FROM agent_call WHERE chat_id = ? AND tool_use_id = ?', [RIG_CHAT, toolUseId])
  return found ?? null
}

async function wired(rig: Rig): Promise<{ readonly process: RigProcess; readonly link: RigLink }> {
  const process = rig.process()
  const link = await process.connect()
  if (link === null) throw new Error('the client gave no link')
  await rig.serverStart(process, link)
  return { process, link }
}

function nativeOps(rig: Rig, process: number): string[] {
  return rig.log.entries.flatMap((entry) => (entry.kind === 'native' && entry.process === process ? [`${entry.op}:${entry.id}`] : []))
}

function resultTexts(link: RigLink): string[] {
  return link.sent.filter((text) => JSON.parse(text).type === 'tool_result')
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined
}

function statuses(text: string | undefined): Array<[string, string | null]> {
  const parsed = parseContract('StepResult', rigPayload(text ?? ''))
  if (!parsed.ok) throw new Error('the payload is not a StepResult')
  return parsed.value.results.map((result) => [result.status, result.reason ?? null])
}

function seededFrame(executorId: string, toolUseId: string, submissionId: string): string {
  const input = parseContract('BrowserStep', CLICK)
  if (!input.ok) throw new Error('CLICK fails BrowserStep')
  return buildResultFrame({ name: 'browser_step', toolUseId, taskId: RIG_TASK, executorId, input: input.value }, { kind: 'unknown', reason: 'app_restarted', page: null }, submissionId)
}

describe('the ready-link reconcile (N21-D23, N21-D14)', () => {
  it('a ready link sends each owed frame once, and a second resume_complete on the same link sends nothing', async () => {
    const rig = track(createRig())
    const seed = await rig.seed()
    const receipt = { taskId: RIG_TASK, callJson: canonicalJson({ name: 'browser_step', input: CLICK }) }
    const texts = ['tu_1_0', 'tu_2_0'].map((id, n) => seededFrame(seed.executorId, id, rigUuid(600_000 + n)))
    for (const [n, id] of ['tu_1_0', 'tu_2_0'].entries()) {
      await seed.claim(seed.key(RIG_CHAT, id), receipt, rig.now())
      await seed.storeFrame(seed.key(RIG_CHAT, id), receipt, { submissionId: rigUuid(600_000 + n), text: texts[n] ?? '' }, rig.now())
    }
    const process = rig.process()
    const executorId = (await process.hello()).executor_id
    const link = process.link(rigUuid(700_000))
    const complete = rigResumeComplete(rigTask({ executorId, connectionId: link.connectionId }))
    process.receive(link, complete)
    await rig.heal()
    expect(resultTexts(link)).toEqual(texts)
    process.receive(link, complete)
    await rig.heal()
    expect(resultTexts(link)).toEqual(texts)
  })

  it('a receipt-only browser_step row of a live task observes and sends app_restarted (new process)', async () => {
    const rig = track(createRig())
    const { process: first } = await wired(rig)
    const id = rig.issue('browser_step', CLICK)
    await rig.settle()
    expect((await row(first, id))?.['frame_json']).toBeNull()
    rig.kill(first)
    const second = rig.process()
    await second.connect()
    await rig.heal()
    const sent = rig.results(id)
    expect(sent.map((send) => send.process)).toEqual([2])
    expect(statuses(sent[0]?.text)).toEqual([['outcome_unknown', 'app_restarted']])
    expect([rig.native.steps(id), nativeOps(rig, 2)]).toEqual([1, [`configureTask:${RIG_TASK}`, `observe:${RIG_TASK}`]])
    expect(rig.worker.dispositions(id)).toEqual(['accepted'])
  })

  it('a receipt-only control row of a live task asks the UI again with recovered: true', async () => {
    const rig = track(createRig())
    const { link } = await wired(rig)
    rig.drop(link)
    const id = rig.issue('request_handoff', HANDOFF)
    const seed = await rig.seed()
    await seed.claim(seed.key(RIG_CHAT, id), { taskId: RIG_TASK, callJson: canonicalJson({ name: 'request_handoff', input: HANDOFF }) }, rig.now())
    const second = rig.process()
    const { port, asks } = rigPort({ request_handoff: async () => ({ tool: 'request_handoff', outcome: 'resolved', user_ms: 1200 }) })
    second.client.attachUi(port)
    await second.connect()
    await rig.heal()
    expect(asks.map((ask) => [ask.request.tool, ask.request.toolUseId, ask.request.recovered])).toEqual([['request_handoff', id, true]])
    const payload = rigPayload(rig.results(id)[0]?.text ?? '')
    expect([field(payload, 'outcome'), field(field(payload, 'page'), 'url')]).toEqual(['resolved', 'https://blinkit.com/prn/whey/prid/1'])
    expect(rig.worker.dispositions(id)).toEqual(['accepted'])
  })

  it('a receipt-only Start row of a live task sends cancelled', async () => {
    const rig = track(createRig())
    const first = rig.process()
    const link = await first.connect()
    if (link === null) throw new Error('the client gave no link')
    const start = await rig.serverGrant(first, link)
    rig.drop(link)
    const seed = await rig.seed()
    await seed.claim(seed.key(RIG_CHAT, start), { taskId: RIG_TASK, callJson: canonicalJson({ name: 'start_purchase_task', input: {} }) }, rig.now())
    const second = rig.process()
    await second.connect()
    await rig.heal()
    const sent = rig.results(start)
    expect(sent.map((send) => [send.process, field(rigPayload(send.text), 'status')])).toEqual([[2, 'cancelled']])
    expect([rig.worker.dispositions(start), rig.worker.taskState()?.status, nativeOps(rig, 2)]).toEqual([['accepted'], 'abandoned', []])
  })

  it('a receipt-only row of a final task settles task_final and sends nothing', async () => {
    const rig = track(createRig())
    const { process: first } = await wired(rig)
    const id = rig.issue('browser_step', CLICK)
    await rig.settle()
    rig.kill(first)
    rig.pump(rig.worker.expire(id))
    const second = rig.process()
    await second.connect()
    await rig.heal()
    expect([(await row(second, id))?.['settled'], (await row(second, id))?.['frame_json']]).toEqual(['task_final', null])
    expect([rig.results(id), nativeOps(rig, 2)]).toEqual([[], []])
  })

  it('a receipt-only row of a live task that another executor runs settles task_final and sends nothing', async () => {
    const rig = track(createRig())
    const seed = await rig.seed()
    await seed.claim(seed.key(RIG_CHAT, 'tu_1_0'), { taskId: RIG_TASK, callJson: canonicalJson({ name: 'browser_step', input: CLICK }) }, rig.now())
    const process = rig.process()
    const link = process.link(rigUuid(700_000))
    process.receive(link, rigResumeComplete(rigTask({ executorId: OTHER_EXECUTOR, connectionId: link.connectionId })))
    await rig.heal()
    expect([(await row(process, 'tu_1_0'))?.['settled'], (await row(process, 'tu_1_0'))?.['frame_json']]).toEqual(['task_final', null])
    expect([resultTexts(link), nativeOps(rig, 1)]).toEqual([[], []])
  })

  it('a receipt-only row with a null task snapshot stays open', async () => {
    const rig = track(createRig())
    const seed = await rig.seed()
    await seed.claim(seed.key(RIG_CHAT, 'tu_1_0'), { taskId: RIG_TASK, callJson: canonicalJson({ name: 'browser_step', input: CLICK }) }, rig.now())
    const process = rig.process()
    const link = process.link(rigUuid(700_000))
    process.receive(link, rigResumeComplete(null))
    await rig.heal()
    expect([(await row(process, 'tu_1_0'))?.['settled'], (await row(process, 'tu_1_0'))?.['frame_json']]).toEqual([null, null])
    expect([link.sent, nativeOps(rig, 1)]).toEqual([[], []])
  })

  it('the reconcile of a key waits for the in-flight handler of that key and then sends its frame once', async () => {
    const rig = track(createRig())
    const { process } = await wired(rig)
    const id = rig.issue('browser_step', CLICK)
    await rig.settle()
    const next = await process.connect()
    await rig.settle()
    expect(rig.results(id)).toEqual([])
    await rig.heal()
    const sent = rig.results(id)
    expect(sent.map((send) => send.connectionId)).toEqual([next?.connectionId])
    expect([rig.native.steps(id), nativeOps(rig, 1).filter((op) => op.startsWith('observe'))]).toEqual([1, []])
    expect([rig.worker.dispositions(id), (await row(process, id))?.['settled']]).toEqual([['accepted'], 'accepted'])
    expect(process.events.map((event) => event.event)).not.toContain('agent_client.halted')
  })

  it('a contract mismatch resume_complete opens no ready link', async () => {
    const rig = track(createRig())
    const seed = await rig.seed()
    const receipt = { taskId: RIG_TASK, callJson: canonicalJson({ name: 'browser_step', input: CLICK }) }
    const key = seed.key(RIG_CHAT, 'tu_1_0')
    await seed.claim(key, receipt, rig.now())
    await seed.storeFrame(key, receipt, { submissionId: rigUuid(600_000), text: seededFrame(seed.executorId, 'tu_1_0', rigUuid(600_000)) }, rig.now())
    const process = rig.process()
    const link = process.link(rigUuid(700_000))
    expect(process.receive(link, rigResumeComplete(null, 'contract_mismatch'))).toBe('pass')
    await rig.heal()
    expect(link.sent).toEqual([])
  })
})
