import { afterEach, describe, expect, it, vi } from 'vitest'
import { canonicalJson, parseContract, type JsonObject, type StepResult } from '../agent-contracts'
import { buildResultFrame } from './results'
import {
  RIG_CHAT,
  RIG_TASK,
  createRig,
  rigDelivery,
  rigPayload,
  rigPort,
  rigResumeComplete,
  rigTask,
  rigUuid,
  type Rig,
  type RigLink,
  type RigProcess,
} from './testing/client-rig'

const examples = import.meta.glob<string>('../contracts/examples/negotiation.json', { eager: true, import: 'default', query: '?raw' })

const CLICK: JsonObject = { status_line: 'Open the product', actions: [{ type: 'click', ref: 3 }] }
const SCROLL: JsonObject = { status_line: 'Scroll down', actions: [{ type: 'scroll', direction: 'down' }] }
const LISTING: JsonObject = { status_line: 'Check the pack size', verdict: 'different_pack', evidence: 'The page shows a 2 kg pack.' }
const OTHER_EXEC = '1f0e2d3c-4b5a-4968-8778-695a4b3c2d1e'

const rigs: Rig[] = []

function track(rig: Rig): Rig {
  rigs.push(rig)
  return rig
}

afterEach(() => {
  for (const rig of rigs.splice(0)) rig.dispose()
})

interface DeliveryFixture {
  readonly fixture_id: string
  readonly source: 'history' | 'live'
  readonly pending: boolean
  readonly ledger: { readonly receipt: boolean; readonly result: boolean; readonly same_process: boolean; readonly input_matches: boolean } | null
  readonly handling: string
  readonly reason: string | null
}

function deliveryFixtures(): DeliveryFixture[] {
  const text = Object.values(examples)[0]
  if (text === undefined) throw new Error('negotiation.json is missing')
  const fixtures: unknown = JSON.parse(text)
  if (!Array.isArray(fixtures)) throw new Error('negotiation.json is not a list')
  return fixtures.flatMap((fixture: unknown) => {
    if (typeof fixture !== 'object' || fixture === null) return []
    const id = Reflect.get(fixture, 'fixture_id')
    if (typeof id !== 'string' || !id.startsWith('neg-delivery-') || Reflect.get(fixture, 'valid') !== true) return []
    const parsed = parseContract('DeliveryCase', Reflect.get(fixture, 'input'))
    if (!parsed.ok) return []
    const { source, pending, ledger, decision } = parsed.value
    return [{ fixture_id: id, source, pending, ledger, handling: decision.handling, reason: decision.reason }]
  })
}

async function row(process: RigProcess, toolUseId: string): Promise<Readonly<Record<string, unknown>> | null> {
  const [found] = await process.sql.all('SELECT call_json, frame_json, submission_id, settled, conflict_json FROM agent_call WHERE chat_id = ? AND tool_use_id = ?', [RIG_CHAT, toolUseId])
  return found ?? null
}

function nativeOps(rig: Rig): string[] {
  return rig.log.entries.flatMap((entry) => (entry.kind === 'native' ? [`${entry.process}:${entry.op}:${entry.id}`] : []))
}

function stepPayload(text: string): StepResult {
  const parsed = parseContract('StepResult', rigPayload(text))
  if (!parsed.ok) throw new Error('the payload is not a StepResult')
  return parsed.value
}

function statuses(text: string | undefined): Array<[string, string | null]> {
  if (text === undefined) throw new Error('no frame was sent')
  return stepPayload(text).results.map((result) => [result.status, result.reason ?? null])
}

function callJson(input: JsonObject): string {
  return canonicalJson({ name: 'browser_step', input })
}

function resultTexts(link: RigLink): string[] {
  return link.sent.filter((text) => JSON.parse(text).type === 'tool_result')
}

async function wired(rig: Rig): Promise<{ readonly process: RigProcess; readonly link: RigLink }> {
  const process = rig.process()
  const link = await process.connect()
  if (link === null) throw new Error('the client gave no link')
  await rig.serverStart(process, link)
  return { process, link }
}

async function manual(rig: Rig, process: RigProcess): Promise<{ readonly link: RigLink; readonly executorId: string }> {
  const executorId = (await process.hello()).executor_id
  const link = process.link(rigUuid(700_000))
  process.receive(link, rigResumeComplete(null))
  await rig.settle()
  process.receive(link, { type: 'task_state', task: rigTask({ executorId, connectionId: link.connectionId }) })
  await rig.settle()
  return { link, executorId }
}

function seededFrame(executorId: string, toolUseId: string, submissionId: string): string {
  const input = parseContract('BrowserStep', CLICK)
  if (!input.ok) throw new Error('CLICK fails BrowserStep')
  return buildResultFrame({ name: 'browser_step', toolUseId, taskId: RIG_TASK, executorId, input: input.value }, { kind: 'unknown', reason: 'app_restarted', page: null }, submissionId)
}

describe('the delivery matrix (I14, N21-D47)', () => {
  const fixtures = deliveryFixtures()

  it('negotiation.json has a valid case for each delivery handling', () => {
    expect(new Set(fixtures.map((fixture) => fixture.handling))).toEqual(new Set(['display_only', 'execute', 'attach', 'resend_cached', 'observe_unknown', 'conflict']))
  })

  it.each(fixtures)('each neg-delivery case of negotiation.json gives its handling ($fixture_id)', async (fixture) => {
    const rig = track(createRig())
    const id = 'tu_9_0'
    const seed = fixture.ledger !== null && fixture.ledger.receipt && !(fixture.ledger.same_process && fixture.ledger.input_matches && !fixture.ledger.result)
    let seededText: string | null = null
    if (seed && fixture.ledger !== null) {
      const ledger = await rig.seed()
      const key = ledger.key(RIG_CHAT, id)
      const receipt = { taskId: RIG_TASK, callJson: callJson(fixture.ledger.input_matches ? CLICK : SCROLL) }
      await ledger.claim(key, receipt, rig.now())
      if (fixture.ledger.result) {
        seededText = seededFrame(ledger.executorId, id, rigUuid(600_000))
        await ledger.storeFrame(key, receipt, { submissionId: rigUuid(600_000), text: seededText }, rig.now())
      }
    }
    const process = rig.process()
    const { link, executorId } = await manual(rig, process)
    const delivered = rigDelivery({ link, executorId, toolUseId: id, input: CLICK, pending: fixture.pending })

    if (fixture.source === 'history') {
      const { agent: _agent, ...history } = delivered
      expect(process.receive(link, history)).toBe('pass')
      await rig.heal()
      expect([nativeOps(rig), resultTexts(link), await row(process, id)]).toEqual([[], [], null])
      return
    }

    expect(process.receive(link, delivered)).toBe('consumed')
    if (fixture.handling === 'attach') {
      await rig.settle()
      process.receive(link, delivered)
    }
    await rig.heal()
    const stored = await row(process, id)
    const sent = resultTexts(link)
    const observes = nativeOps(rig).filter((op) => op.includes(':observe:'))

    switch (fixture.handling) {
      case 'execute':
      case 'attach':
        expect([rig.native.steps(id), observes.length, sent]).toEqual([1, 0, [stored?.['frame_json']]])
        return
      case 'observe_unknown':
        expect([rig.native.steps(id), observes.length, sent]).toEqual([0, 1, [stored?.['frame_json']]])
        expect(statuses(sent[0])).toEqual([['outcome_unknown', fixture.reason ?? 'app_restarted']])
        return
      case 'resend_cached':
        expect([rig.native.steps(id), observes.length, sent, stored?.['frame_json']]).toEqual([0, 0, [seededText], seededText])
        return
      case 'conflict':
        expect([rig.native.steps(id), observes.length, stored?.['conflict_json']]).toEqual([0, 0, callJson(CLICK)])
        expect(sent).toEqual([stored?.['frame_json']])
        expect(statuses(sent[0])).toEqual([['outcome_unknown', 'recovery_without_receipt']])
        return
      default:
        throw new Error(`no check for ${fixture.handling}`)
    }
  })
})

describe('a live delivery (N21-D15, N21-D17, N21-D18, N21-D19, N21-D20)', () => {
  it('a live delivery with no receipt claims, steps once, stores and sends one frame', async () => {
    const rig = track(createRig())
    const { process } = await wired(rig)
    const id = rig.issue('browser_step', CLICK)
    await rig.settle()
    expect([rig.native.steps(id), rig.results(id)]).toEqual([1, []])
    expect((await row(process, id))?.['frame_json']).toBeNull()
    await rig.release()
    const stored = await row(process, id)
    const sent = rig.results(id)
    expect(sent.map((send) => send.text)).toEqual([stored?.['frame_json']])
    expect(JSON.parse(sent[0]?.text ?? '{}').turn_id).toBe(stored?.['submission_id'])
    expect(statuses(sent[0]?.text)).toEqual([['ok', null]])
    expect([rig.native.steps(id), rig.worker.dispositions(id)]).toEqual([1, ['accepted']])
  })

  it('the claim write comes before configureTask and step in the shared log', async () => {
    const rig = track(createRig())
    await wired(rig)
    const id = rig.issue('browser_step', CLICK)
    await rig.heal()
    const entries = rig.log.entries
    const claimAt = entries.findIndex((entry) => entry.kind === 'sql' && entry.sql.startsWith('INSERT INTO agent_call') && entry.sql.endsWith('ON CONFLICT DO NOTHING') && entry.params.includes(id))
    const nativeAt = entries.flatMap((entry, index) => (entry.kind === 'native' ? [index] : []))
    expect(claimAt).toBeGreaterThanOrEqual(0)
    expect(nativeOps(rig)).toEqual([`1:configureTask:${RIG_TASK}`, `1:step:${id}`])
    expect(nativeAt.every((index) => index > claimAt)).toBe(true)
  })

  it('the store write comes before the send in the shared log', async () => {
    const rig = track(createRig())
    await wired(rig)
    const id = rig.issue('browser_step', CLICK)
    await rig.heal()
    const [sent] = rig.results(id)
    const entries = rig.log.entries
    const storeAt = entries.findIndex((entry) => entry.kind === 'sql' && entry.sql.includes('frame_json = excluded.frame_json') && entry.params.includes(sent?.text ?? null))
    const sendAt = entries.findIndex((entry) => entry.kind === 'send' && entry.text === sent?.text)
    expect(storeAt).toBeGreaterThanOrEqual(0)
    expect(sendAt).toBeGreaterThan(storeAt)
  })

  it('a pending delivery with no receipt never steps and sends recovery_without_receipt', async () => {
    const rig = track(createRig())
    const { process, link } = await wired(rig)
    rig.drop(link)
    const id = rig.issue('browser_step', CLICK)
    await rig.settle()
    expect([rig.results(id), await row(process, id)]).toEqual([[], null])
    await process.connect()
    await rig.heal()
    expect(rig.native.steps(id)).toBe(0)
    expect(nativeOps(rig)).toEqual([`1:configureTask:${RIG_TASK}`, `1:observe:${RIG_TASK}`])
    expect(statuses(rig.results(id)[0]?.text)).toEqual([['outcome_unknown', 'recovery_without_receipt']])
    expect(rig.worker.dispositions(id)).toEqual(['accepted'])
  })

  it('a second live delivery while the step runs waits and resends the stored frame', async () => {
    const rig = track(createRig())
    const { process, link } = await wired(rig)
    const issued = rig.worker.issue('browser_step', CLICK)
    rig.pump(issued.out)
    await rig.settle()
    const delivery = issued.out.find((item) => item.frame['type'] === 'tool_use' && 'agent' in item.frame)
    if (delivery === undefined) throw new Error('the fake Worker sent no delivery')
    expect(process.receive(link, delivery.frame)).toBe('consumed')
    await rig.settle()
    expect([rig.native.steps(issued.toolUseId), rig.native.held()]).toEqual([1, 1])
    await rig.heal()
    const stored = await row(process, issued.toolUseId)
    expect(rig.native.steps(issued.toolUseId)).toBe(1)
    expect(rig.results(issued.toolUseId).map((send) => send.text)).toEqual([stored?.['frame_json']])
    expect(rig.worker.dispositions(issued.toolUseId)).toEqual(['accepted'])
  })

  it('a conflict with no stored frame records the conflict and sends unknown for the new input', async () => {
    const rig = track(createRig())
    const seed = await rig.seed()
    await seed.claim(seed.key(RIG_CHAT, 'tu_9_0'), { taskId: RIG_TASK, callJson: callJson(CLICK) }, rig.now())
    const process = rig.process()
    const { link, executorId } = await manual(rig, process)
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_9_0', input: SCROLL }))
    await rig.heal()
    const stored = await row(process, 'tu_9_0')
    expect([stored?.['call_json'], stored?.['conflict_json']]).toEqual([callJson(CLICK), callJson(SCROLL)])
    expect(nativeOps(rig)).toEqual([])
    expect(resultTexts(link)).toEqual([stored?.['frame_json']])
    expect(stepPayload(String(stored?.['frame_json'])).results.map((result) => [result.type, result.status, result.reason])).toEqual([['scroll', 'outcome_unknown', 'recovery_without_receipt']])
  })

  it('a conflict with a stored frame resends the stored frame and stores nothing new', async () => {
    const rig = track(createRig())
    const seed = await rig.seed()
    const key = seed.key(RIG_CHAT, 'tu_9_0')
    const receipt = { taskId: RIG_TASK, callJson: callJson(CLICK) }
    const text = seededFrame(seed.executorId, 'tu_9_0', rigUuid(600_000))
    await seed.claim(key, receipt, rig.now())
    await seed.storeFrame(key, receipt, { submissionId: rigUuid(600_000), text }, rig.now())
    const process = rig.process()
    const { link, executorId } = await manual(rig, process)
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_9_0', input: SCROLL, pending: true }))
    await rig.heal()
    const stored = await row(process, 'tu_9_0')
    expect([stored?.['frame_json'], stored?.['submission_id'], stored?.['conflict_json']]).toEqual([text, rigUuid(600_000), callJson(SCROLL)])
    expect(resultTexts(link)).toEqual([text])
    expect(nativeOps(rig)).toEqual([])
    expect(process.events.map((event) => event.event)).not.toContain('agent_client.halted')
  })

  it.each([
    ['busy', [['not_run', 'not_sent']]],
    ['invalid_reply', [['outcome_unknown', 'invalid_result']]],
    ['native_unresponsive', [['outcome_unknown', 'no_response']]],
  ] as const)('busy, invalid_reply and native_unresponsive each keep step at one call (%s)', async (code, expected) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      const rig = track(createRig())
      let armed = false
      const process = rig.process({
        wrapNative: (native) => ({
          ...native,
          configureTask: async (json) => {
            const reply = await native.configureTask(json)
            if (armed) rig.native.failNext(code)
            return reply
          },
        }),
      })
      const link = await process.connect()
      if (link === null) throw new Error('the client gave no link')
      await rig.serverStart(process, link)
      armed = true
      const id = rig.issue('browser_step', CLICK)
      await rig.settle()
      await vi.advanceTimersByTimeAsync(100_000)
      await rig.heal()
      armed = false
      await vi.advanceTimersByTimeAsync(100_000)
      await rig.heal()
      expect(rig.native.steps(id)).toBe(1)
      expect(statuses(rig.results(id)[0]?.text)).toEqual(expected)
      expect(rig.worker.dispositions(id)).toEqual(['accepted'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('a delivery for another executor or connection is dropped with a log line', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const { link, executorId } = await manual(rig, process)
    const frames = [
      rigDelivery({ link, executorId: OTHER_EXEC, toolUseId: 'tu_9_0', input: CLICK }),
      rigDelivery({ link: process.link(rigUuid(700_001)), executorId, toolUseId: 'tu_9_0', input: CLICK }),
    ]
    expect(frames.map((frame) => process.receive(link, frame))).toEqual(['consumed', 'consumed'])
    await rig.heal()
    expect([nativeOps(rig), link.sent, await row(process, 'tu_9_0')]).toEqual([[], [], null])
    expect(process.events.filter((event) => event.event === 'agent_client.delivery_dropped').map((event) => event.fields['tool_use_id'])).toEqual(['tu_9_0', 'tu_9_0'])
  })

  it('a delivery for this executor and connection with another contract hash gets rejected contract_mismatch, or cancelled for a control tool, so the Worker wait ends', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const { port, asks } = rigPort({ confirm_listing: async () => ({ tool: 'confirm_listing', decision: 'user_accepted' }) })
    process.client.attachUi(port)
    const { link, executorId } = await manual(rig, process)
    const hash = `sha256:${'b'.repeat(64)}`
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_8_0', input: CLICK, hash }))
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_9_0', name: 'confirm_listing', input: LISTING, hash }))
    await rig.heal()
    const sent = resultTexts(link)
    expect([nativeOps(rig), asks.length, sent.map((text) => JSON.parse(text).tool_use_id)]).toEqual([[], 0, ['tu_8_0', 'tu_9_0']])
    const step = stepPayload(sent[0] ?? '')
    expect([step.rejected, step.results, Reflect.get(Object(rigPayload(sent[1] ?? '')), 'decision')]).toEqual([{ reason: 'contract_mismatch' }, [], 'cancelled'])
    expect([(await row(process, 'tu_8_0'))?.['frame_json'], (await row(process, 'tu_9_0'))?.['frame_json']]).toEqual(sent)
  })

  it('a recovery observe of key B waits for the step of key A', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const { link, executorId } = await manual(rig, process)
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_1_0', input: CLICK }))
    await rig.settle()
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_2_0', input: SCROLL, pending: true }))
    await rig.settle()
    expect(nativeOps(rig)).toEqual([`1:configureTask:${RIG_TASK}`, '1:step:tu_1_0'])
    await rig.release('tu_1_0')
    expect(nativeOps(rig)).toEqual([`1:configureTask:${RIG_TASK}`, '1:step:tu_1_0', `1:configureTask:${RIG_TASK}`, `1:observe:${RIG_TASK}`])
    await rig.heal()
    const sent = resultTexts(link)
    expect(sent.map((text) => JSON.parse(text).tool_use_id)).toEqual(['tu_1_0', 'tu_2_0'])
    expect(statuses(sent[1])).toEqual([['outcome_unknown', 'recovery_without_receipt']])
  })

  it('a live delivery that the client handles after a final task_state runs no native step and settles its row task_final', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const { link, executorId } = await manual(rig, process)
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_9_0', input: CLICK }))
    process.receive(link, { type: 'task_state', task: rigTask({ executorId, connectionId: link.connectionId, revision: 4, status: 'expired' }) })
    await rig.heal()
    expect([nativeOps(rig), resultTexts(link), (await row(process, 'tu_9_0'))?.['settled']]).toEqual([[], [], 'task_final'])
  })

  it('a pending redispatch with no receipt for a final task runs no native observe, sends nothing and settles its row task_final', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const executorId = (await process.hello()).executor_id
    const link = process.link(rigUuid(700_000))
    process.receive(link, rigResumeComplete(rigTask({ executorId, connectionId: link.connectionId, status: 'abandoned', pending: null })))
    await rig.settle()
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_9_0', input: CLICK, pending: true }))
    await rig.heal()
    expect([nativeOps(rig), resultTexts(link), (await row(process, 'tu_9_0'))?.['settled']]).toEqual([[], [], 'task_final'])
  })

  it('a live delivery for a task that another executor now runs runs no native step', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const { link, executorId } = await manual(rig, process)
    process.receive(link, { type: 'task_state', task: rigTask({ executorId: OTHER_EXEC, connectionId: rigUuid(700_005), revision: 4 }) })
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_9_0', input: CLICK }))
    await rig.heal()
    expect([nativeOps(rig), resultTexts(link), (await row(process, 'tu_9_0'))?.['settled']]).toEqual([[], [], 'task_final'])
  })

  it('a step that waits on the native mutex runs no native step when its task turns final meanwhile', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const { link, executorId } = await manual(rig, process)
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_1_0', input: CLICK }))
    await rig.settle()
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_2_0', input: SCROLL }))
    await rig.settle()
    process.receive(link, { type: 'task_state', task: rigTask({ executorId, connectionId: link.connectionId, revision: 4, status: 'expired' }) })
    await rig.heal()
    expect(nativeOps(rig)).toEqual([`1:configureTask:${RIG_TASK}`, '1:step:tu_1_0'])
    expect([resultTexts(link).map((text) => JSON.parse(text).tool_use_id), (await row(process, 'tu_2_0'))?.['settled']]).toEqual([['tu_1_0'], 'task_final'])
  })

  it('a control call that the client handles after a final task_state asks no UI', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const { port, asks } = rigPort({ confirm_listing: async () => ({ tool: 'confirm_listing', decision: 'user_accepted' }) })
    process.client.attachUi(port)
    const { link, executorId } = await manual(rig, process)
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_9_0', name: 'confirm_listing', input: LISTING }))
    process.receive(link, { type: 'task_state', task: rigTask({ executorId, connectionId: link.connectionId, revision: 4, status: 'expired' }) })
    await rig.heal()
    expect([asks.length, resultTexts(link), (await row(process, 'tu_9_0'))?.['settled']]).toEqual([0, [], 'task_final'])
  })

  it('a control call whose task turns final while its claim is written asks no UI, sends nothing and settles its row task_final', async () => {
    const rig = track(createRig())
    let onClaim: (() => void) | null = null
    const process = rig.process({
      wrapSql: (port) => ({
        run: async (sql, params) => {
          const out = await port.run(sql, params)
          if (sql.startsWith('INSERT INTO agent_call') && sql.endsWith('ON CONFLICT DO NOTHING')) onClaim?.()
          return out
        },
        all: (sql, params) => port.all(sql, params),
      }),
    })
    const { port, asks } = rigPort({ confirm_listing: async () => ({ tool: 'confirm_listing', decision: 'user_accepted' }) })
    process.client.attachUi(port)
    const { link, executorId } = await manual(rig, process)
    onClaim = () => {
      onClaim = null
      process.receive(link, { type: 'task_state', task: rigTask({ executorId, connectionId: link.connectionId, revision: 4, status: 'abandoned' }) })
    }
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_9_0', name: 'confirm_listing', input: LISTING }))
    await rig.heal()
    expect([asks.length, resultTexts(link), (await row(process, 'tu_9_0'))?.['settled']]).toEqual([0, [], 'task_final'])
  })

  it('a step with an unknown target_id sends rejected invalid_call and makes no native call', async () => {
    const rig = track(createRig())
    await wired(rig)
    const id = rig.issue('browser_step', { status_line: 'Open another store', actions: [{ type: 'navigate', target_id: 'zz' }] })
    await rig.heal()
    expect(nativeOps(rig)).toEqual([])
    const payload = stepPayload(rig.results(id)[0]?.text ?? '')
    expect([payload.rejected, payload.results]).toEqual([{ reason: 'invalid_call' }, []])
    expect(rig.worker.dispositions(id)).toEqual(['accepted'])
  })

  it('a delivery for a settled row stores nothing, sends nothing and does not halt the client', async () => {
    const rig = track(createRig())
    const seed = await rig.seed()
    const acked = seed.key(RIG_CHAT, 'tu_1_0')
    const closed = seed.key(RIG_CHAT, 'tu_2_0')
    const receipt = { taskId: RIG_TASK, callJson: callJson(CLICK) }
    const text = seededFrame(seed.executorId, 'tu_1_0', rigUuid(600_000))
    await seed.claim(acked, receipt, rig.now())
    await seed.storeFrame(acked, receipt, { submissionId: rigUuid(600_000), text }, rig.now())
    await seed.settle(acked, rigUuid(600_000), 'accepted', rig.now())
    await seed.claim(closed, receipt, rig.now())
    await seed.closeFinal(closed, rig.now())
    const process = rig.process()
    const { link, executorId } = await manual(rig, process)
    const writes = rig.log.entries.filter((entry) => entry.kind === 'sql').length
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_1_0', input: CLICK, pending: true }))
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_2_0', input: CLICK, pending: true }))
    await rig.heal()
    expect([link.sent, nativeOps(rig), rig.log.entries.filter((entry) => entry.kind === 'sql').length]).toEqual([[], [], writes])
    expect([(await row(process, 'tu_1_0'))?.['settled'], (await row(process, 'tu_2_0'))?.['settled']]).toEqual(['accepted', 'task_final'])
    expect(process.events.filter((event) => event.event === 'agent_client.delivery_settled')).toHaveLength(2)
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_3_0', input: CLICK }))
    await rig.heal()
    expect([rig.native.steps('tu_3_0'), resultTexts(link).map((sent) => JSON.parse(sent).tool_use_id)]).toEqual([1, ['tu_3_0']])
    expect(process.events.map((event) => event.event)).not.toContain('agent_client.halted')
  })
})
