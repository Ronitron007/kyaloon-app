import { afterEach, describe, expect, it, vi } from 'vitest'
import { UNAVAILABLE_URL, parseContract, type StartPurchaseTaskResult } from '../agent-contracts'
import { START_TIMEOUT_MS } from './agentClient'
import type { StartOutcome } from './api'
import { AGENT_CONTRACT } from './contract'
import {
  RIG_CHAT,
  RIG_SETTINGS,
  RIG_TASK,
  createRig,
  rigDelivery,
  rigPayload,
  rigResumeComplete,
  rigSpec,
  rigTask,
  rigUuid,
  type Rig,
  type RigLink,
  type RigProcess,
} from './testing/client-rig'

const CHAT_B = '6c2d8f1b-9e3a-4d4c-8b2f-1a7e3d5c9b20'
const TASK_B = 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E3G'
const OTHER_EXECUTOR = '99999999-9999-4999-8999-999999999999'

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

function startResult(text: string | undefined): StartPurchaseTaskResult {
  const parsed = parseContract('StartPurchaseTaskResult', rigPayload(text ?? ''))
  if (!parsed.ok) throw new Error('the payload is not a StartPurchaseTaskResult')
  return parsed.value
}

function requestIdOf(text: string | undefined): string {
  const parsed = parseContract('TaskStartRequest', JSON.parse(text ?? '{}'))
  if (!parsed.ok) throw new Error('the frame is not a TaskStartRequest')
  return parsed.value.request_id
}

async function created(rig: Rig): Promise<{ readonly process: RigProcess; readonly link: RigLink; readonly start: string }> {
  const process = rig.process()
  const link = await process.connect()
  if (link === null) throw new Error('the client gave no link')
  rig.pump(rig.worker.createTask(rigSpec()))
  await rig.settle()
  const start = rig.worker.taskState()?.pending?.tool_use_id
  if (start === undefined) throw new Error('the fake Worker has no pending Start')
  return { process, link, start }
}

function startFor(process: RigProcess, start: string, settings = RIG_SETTINGS): Promise<StartOutcome> {
  return process.client.start({ chatId: RIG_CHAT, toolUseId: start, targetId: 't1', settings })
}

describe('the Start (N21-D24)', () => {
  it('start sends a task_start that parses as TaskStartRequest with AGENT_CONTRACT', async () => {
    const rig = track(createRig())
    const { process, start } = await created(rig)
    const outcome = startFor(process, start)
    await rig.settle()
    const [sent] = rig.sends('task_start')
    const parsed = parseContract('TaskStartRequest', JSON.parse(sent?.text ?? '{}'))
    if (!parsed.ok) throw new Error('the task_start fails TaskStartRequest')
    expect(parsed.value).toMatchObject({ tool_use_id: start, executor_id: (await process.hello()).executor_id, contracts: AGENT_CONTRACT, target_id: 't1', settings: RIG_SETTINGS })
    expect(await rig.drive(outcome)).toEqual({ kind: 'started' })
  })

  it('start without a ready link returns unavailable not_ready and sends nothing', async () => {
    const rig = track(createRig())
    const { process, link, start } = await created(rig)
    rig.drop(link)
    expect(await startFor(process, start)).toEqual({ kind: 'unavailable', reason: 'not_ready' })
    expect(await process.client.start({ chatId: RIG_CHAT, toolUseId: 'tu_404_0', targetId: 't1', settings: RIG_SETTINGS })).toEqual({ kind: 'unavailable', reason: 'no_open_start' })
    expect(rig.sends('task_start')).toEqual([])
  })

  it('a reconnect before the grant resends the same task_start text', async () => {
    const rig = track(createRig())
    const { process, link, start } = await created(rig)
    const outcome = startFor(process, start)
    rig.drop(link)
    await rig.settle()
    const next = await process.connect()
    const result = await rig.drive(outcome)
    const sent = rig.sends('task_start')
    expect(sent.map((send) => send.connectionId)).toEqual([link.connectionId, next?.connectionId])
    expect(sent[1]?.text).toBe(sent[0]?.text)
    expect([result, rig.native.loads(requestIdOf(sent[0]?.text))]).toEqual([{ kind: 'started' }, 1])
  })

  it('the grant claims the Start row before configureTask and loadUrl in the shared log', async () => {
    const rig = track(createRig())
    const { process, start } = await created(rig)
    await rig.drive(startFor(process, start))
    const entries = rig.log.entries
    const claimAt = entries.findIndex((entry) => entry.kind === 'sql' && entry.sql.endsWith('ON CONFLICT DO NOTHING') && entry.params.includes(start))
    const nativeAt = entries.flatMap((entry, index) => (entry.kind === 'native' ? [index] : []))
    expect(claimAt).toBeGreaterThanOrEqual(0)
    expect(entries.flatMap((entry) => (entry.kind === 'native' ? [entry.op] : []))).toEqual(['configureTask', 'loadUrl'])
    expect(nativeAt.every((index) => index > claimAt)).toBe(true)
  })

  it('a granted Start loads once, stores started and resolves start with started', async () => {
    const rig = track(createRig())
    const { process, start } = await created(rig)
    expect(await rig.drive(startFor(process, start))).toEqual({ kind: 'started' })
    await rig.heal()
    const stored = await row(process, start)
    const sent = rig.results(start)
    expect(sent.map((send) => send.text)).toEqual([stored?.['frame_json']])
    expect(startResult(sent[0]?.text)).toMatchObject({ status: 'started', target_id: 't1', settings: RIG_SETTINGS, contracts: AGENT_CONTRACT })
    expect(rig.native.loads(requestIdOf(rig.sends('task_start')[0]?.text))).toBe(1)
    expect([rig.worker.dispositions(start), stored?.['settled'], rig.worker.taskState()?.status]).toEqual([['accepted'], 'accepted', 'running'])
  })

  it('a loadUrl error after the receipt sends started with the unavailable page', async () => {
    const rig = track(createRig())
    const process = rig.process({
      wrapNative: (native) => ({
        ...native,
        configureTask: async (json) => {
          const reply = await native.configureTask(json)
          rig.native.failNext('no_view')
          return reply
        },
      }),
    })
    const link = await process.connect()
    if (link === null) throw new Error('the client gave no link')
    rig.pump(rig.worker.createTask(rigSpec()))
    await rig.settle()
    const start = rig.worker.taskState()?.pending?.tool_use_id ?? ''
    expect(await rig.drive(startFor(process, start))).toEqual({ kind: 'started' })
    await rig.heal()
    const result = startResult(rig.results(start)[0]?.text)
    expect([result.status, result.status === 'started' ? result.page.url : null]).toEqual(['started', UNAVAILABLE_URL])
    expect(rig.worker.dispositions(start)).toEqual(['accepted'])
  })

  it('a grant error frame resolves start with refused and its code', async () => {
    const rig = track(createRig())
    const { process, start } = await created(rig)
    const outcome = startFor(process, start, { ...RIG_SETTINGS, max_total_inr: 9000 })
    await rig.settle()
    expect(await outcome).toEqual({ kind: 'refused', code: 'invalid_frame' })
    expect([rig.native.loads(requestIdOf(rig.sends('task_start')[0]?.text)), await row(process, start)]).toEqual([0, null])
  })

  it('cancel before the grant stores and sends one cancelled frame and gets an ack', async () => {
    const rig = track(createRig())
    const { process, start } = await created(rig)
    expect(await process.client.cancelStart(RIG_CHAT, start)).toBe('cancelled')
    await rig.heal()
    const sent = rig.results(start)
    expect(sent.map((send) => startResult(send.text).status)).toEqual(['cancelled'])
    expect([rig.worker.dispositions(start), (await row(process, start))?.['settled'], rig.worker.taskState()?.status]).toEqual([['accepted'], 'accepted', 'abandoned'])
    expect(await process.client.cancelStart(RIG_CHAT, start)).toBe('already_answered')
  })

  it('a stale Cancel for a call that is not the open Start returns unavailable and stores nothing, so the Worker does not close the socket', async () => {
    const rig = track(createRig())
    const { process, link, start } = await created(rig)
    const device = rig.issue('browser_step', { status_line: 'Open the product', actions: [{ type: 'click', ref: 3 }] })
    expect([await process.client.cancelStart(RIG_CHAT, 'tu_404_0'), await process.client.cancelStart(RIG_CHAT, device)]).toEqual(['unavailable', 'unavailable'])
    await rig.settle()
    expect([await row(process, 'tu_404_0'), await row(process, device), rig.results('tu_404_0'), rig.results(device), link.live]).toEqual([null, null, [], [], true])
    expect(await process.client.cancelStart(RIG_CHAT, start)).toBe('cancelled')
  })

  it('a Cancel for a Start that the Worker granted to another executor returns unavailable and stores and sends nothing, so it cannot loop on executor_mismatch', async () => {
    const rig = track(createRig())
    const process = rig.process()
    await process.hello()
    const link = process.link(rigUuid(700_000))
    const pending = { tool_use_id: 'tu_1_0', name: 'start_purchase_task', phase: 'start', expires_at: rig.now() + 600_000 } as const
    const granted = rigTask({
      executorId: OTHER_EXECUTOR,
      connectionId: rigUuid(5),
      status: 'created',
      active_run_id: null,
      pending,
      start_grant: { request_id: rigUuid(6), target_id: 't1', expires_at: rig.now() + 600_000 },
    })
    process.receive(link, rigResumeComplete(granted))
    await rig.settle()
    expect(await process.client.cancelStart(RIG_CHAT, 'tu_1_0')).toBe('unavailable')
    await rig.settle()
    expect([await row(process, 'tu_1_0'), link.sent.filter((text) => JSON.parse(text).type === 'tool_result'), process.client.holds(RIG_CHAT)]).toEqual([null, [], false])
  })

  it('cancel before the grant, then a late grant, loads nothing', async () => {
    const rig = track(createRig())
    const { process, start } = await created(rig)
    const outcome = startFor(process, start)
    let early: StartOutcome | null = null
    void outcome.then((value) => {
      early = value
    })
    expect(await process.client.cancelStart(RIG_CHAT, start)).toBe('cancelled')
    await Promise.resolve()
    expect(early).toEqual({ kind: 'cancelled' })
    await rig.heal()
    expect(rig.native.loads(requestIdOf(rig.sends('task_start')[0]?.text))).toBe(0)
    expect(rig.log.entries.filter((entry) => entry.kind === 'native')).toEqual([])
    expect(rig.results(start).map((send) => startResult(send.text).status)).toEqual(['cancelled'])
    expect(rig.worker.dispositions(start)).toEqual(['accepted'])
  })

  it('a replayed grant during the load waits and then resends the stored frame', async () => {
    const rig = track(createRig())
    const { process, link, start } = await created(rig)
    const outcome = startFor(process, start)
    await rig.settle()
    expect(rig.native.held()).toBe(1)
    rig.drop(link)
    const next = await process.connect()
    await rig.settle()
    expect(rig.sends('task_start').map((send) => send.connectionId)).toEqual([link.connectionId, next?.connectionId])
    expect(await rig.drive(outcome)).toEqual({ kind: 'started' })
    await rig.heal()
    const sent = rig.results(start)
    expect(sent.map((send) => send.connectionId)).toEqual([next?.connectionId])
    expect(rig.native.loads(requestIdOf(rig.sends('task_start')[0]?.text))).toBe(1)
    expect(rig.worker.dispositions(start)).toEqual(['accepted'])
    expect(process.events.map((event) => event.event)).not.toContain('agent_client.halted')
  })

  it('a restart with a granted Start and no row sends cancelled', async () => {
    const rig = track(createRig())
    const first = rig.process()
    const link = await first.connect()
    if (link === null) throw new Error('the client gave no link')
    const start = await rig.serverGrant(first, link)
    rig.kill(first)
    const second = rig.process()
    await second.connect()
    await rig.heal()
    const sent = rig.results(start)
    expect(sent.map((send) => [send.process, startResult(send.text).status])).toEqual([[2, 'cancelled']])
    expect([rig.worker.dispositions(start), rig.worker.taskState()?.status, rig.log.entries.filter((entry) => entry.kind === 'native')]).toEqual([['accepted'], 'abandoned', []])
  })

  it('a chat with a pending Start stays held until the Start resolves, so a drop before the grant reconnects', async () => {
    const rig = track(createRig())
    const { process, start } = await created(rig)
    expect(process.client.holds(RIG_CHAT)).toBe(false)
    const outcome = startFor(process, start, { ...RIG_SETTINGS, max_total_inr: 9000 })
    expect(process.client.holds(RIG_CHAT)).toBe(true)
    await rig.settle()
    expect([await outcome, process.client.holds(RIG_CHAT)]).toEqual([{ kind: 'refused', code: 'invalid_frame' }, false])
  })

  it('a refused resend of a Start whose grant is loading does not report refused, and start resolves started like the ledger', async () => {
    const rig = track(createRig())
    const { process, link, start } = await created(rig)
    const outcome = startFor(process, start)
    await rig.settle()
    expect(rig.native.held()).toBe(1)
    const requestId = requestIdOf(rig.sends('task_start')[0]?.text)
    expect(process.receive(link, { type: 'error', code: 'task_not_running', message: 'This task is not running.', request_id: requestId })).toBe('consumed')
    await rig.settle()
    expect(await rig.drive(outcome)).toEqual({ kind: 'started' })
    await rig.heal()
    expect([startResult(rig.results(start)[0]?.text).status, (await row(process, start))?.['settled']]).toEqual(['started', 'accepted'])
  })

  it('start resolves unavailable not_ready after START_TIMEOUT_MS with no answer, and a late grant before expires_at still loads and sends started', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      const rig = track(createRig())
      const process = rig.process()
      const executorId = (await process.hello()).executor_id
      const link = process.link(rigUuid(700_000))
      const pending = { tool_use_id: 'tu_1_0', name: 'start_purchase_task', phase: 'start', expires_at: rig.now() + 600_000 } as const
      process.receive(link, rigResumeComplete(rigTask({ executorId, connectionId: link.connectionId, status: 'created', settings: null, active_run_id: null, executor: null, pending })))
      await rig.settle()
      let outcome: StartOutcome | null = null
      void startFor(process, 'tu_1_0').then((value) => {
        outcome = value
      })
      await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS - 1)
      expect([outcome, process.client.holds(RIG_CHAT)]).toEqual([null, true])
      await vi.advanceTimersByTimeAsync(1)
      expect([outcome, process.client.holds(RIG_CHAT)]).toEqual([{ kind: 'unavailable', reason: 'not_ready' }, true])
      const requestId = requestIdOf(link.sent[0])
      const grant = { type: 'task_start_granted', request_id: requestId, task_id: RIG_TASK, tool_use_id: 'tu_1_0', executor_id: executorId, connection_id: link.connectionId, contracts: AGENT_CONTRACT, target_id: 't1', settings: RIG_SETTINGS, expires_at: rig.now() + 600_000, replayed: false }
      expect(process.receive(link, grant)).toBe('consumed')
      await rig.heal()
      const results = link.sent.filter((text) => JSON.parse(text).type === 'tool_result')
      expect([results.map((text) => startResult(text).status), rig.native.loads(requestId)]).toEqual([['started'], 1])
    } finally {
      vi.useRealTimers()
    }
  })

  it('a Start keeps one request_id across a timeout, a retry and a reconnect, and stops the resend at expires_at', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      const rig = track(createRig())
      const process = rig.process()
      const executorId = (await process.hello()).executor_id
      const expiresAt = rig.now() + 2 * START_TIMEOUT_MS + 10_000
      const pending = { tool_use_id: 'tu_1_0', name: 'start_purchase_task', phase: 'start', expires_at: expiresAt } as const
      const created = (connectionId: string) => rigTask({ executorId, connectionId, status: 'created', settings: null, active_run_id: null, executor: null, pending })
      const first = process.link(rigUuid(700_000))
      process.receive(first, rigResumeComplete(created(first.connectionId)))
      await rig.settle()
      const timedOut = startFor(process, 'tu_1_0')
      await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS)
      expect(await timedOut).toEqual({ kind: 'unavailable', reason: 'not_ready' })
      const retried = startFor(process, 'tu_1_0')
      await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS)
      expect(await retried).toEqual({ kind: 'unavailable', reason: 'not_ready' })
      const second = process.link(rigUuid(700_001))
      process.receive(second, rigResumeComplete(created(second.connectionId)))
      await rig.settle()
      const ids = [...first.sent, ...second.sent].filter((text) => JSON.parse(text).type === 'task_start').map(requestIdOf)
      expect([ids.length, new Set(ids).size, process.client.holds(RIG_CHAT)]).toEqual([3, 1, true])
      rig.advance(expiresAt - rig.now())
      const third = process.link(rigUuid(700_002))
      process.receive(third, rigResumeComplete(created(third.connectionId)))
      await rig.settle()
      expect([third.sent.filter((text) => JSON.parse(text).type === 'task_start'), process.client.holds(RIG_CHAT)]).toEqual([[], false])
    } finally {
      vi.useRealTimers()
    }
  })

  it('a Start load that waits on the native mutex loads nothing when its task turns final meanwhile, and its row settles task_final', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const executorId = (await process.hello()).executor_id
    const linkA = process.link(rigUuid(700_000))
    process.receive(linkA, rigResumeComplete(rigTask({ executorId, connectionId: linkA.connectionId })))
    await rig.settle()
    process.receive(linkA, rigDelivery({ link: linkA, executorId, toolUseId: 'tu_a', input: { status_line: 'Open the product', actions: [{ type: 'click', ref: 3 }] } }))
    await rig.settle()
    expect(rig.native.held()).toBe(1)
    const linkB = process.link(rigUuid(700_100), CHAT_B)
    const pending = { tool_use_id: 'tu_b', name: 'start_purchase_task', phase: 'start', expires_at: rig.now() + 600_000 } as const
    const base = { executorId, connectionId: linkB.connectionId, task_id: TASK_B, spec: rigSpec(TASK_B), active_run_id: null, executor: null }
    process.receive(linkB, rigResumeComplete(rigTask({ ...base, status: 'created', settings: null, pending })))
    await rig.settle()
    const outcome = process.client.start({ chatId: CHAT_B, toolUseId: 'tu_b', targetId: 't1', settings: RIG_SETTINGS })
    await rig.settle()
    const requestId = requestIdOf(linkB.sent[0])
    const grant = { type: 'task_start_granted', request_id: requestId, task_id: TASK_B, tool_use_id: 'tu_b', executor_id: executorId, connection_id: linkB.connectionId, contracts: AGENT_CONTRACT, target_id: 't1', settings: RIG_SETTINGS, expires_at: rig.now() + 600_000, replayed: false }
    expect(process.receive(linkB, grant)).toBe('consumed')
    await rig.settle()
    process.receive(linkB, { type: 'task_state', task: rigTask({ ...base, status: 'abandoned', settings: RIG_SETTINGS, pending: null, revision: 9 }) })
    await rig.heal()
    const [startRow] = await process.sql.all('SELECT frame_json, settled FROM agent_call WHERE chat_id = ? AND tool_use_id = ?', [CHAT_B, 'tu_b'])
    expect([rig.native.loads(requestId), await outcome, startRow, linkB.sent.filter((text) => JSON.parse(text).type === 'tool_result')]).toEqual([
      0,
      { kind: 'cancelled' },
      { frame_json: null, settled: 'task_final' },
      [],
    ])
  })

  it('a Start load that waits on the native mutex loads nothing when a resume_complete with no task arrives meanwhile', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const executorId = (await process.hello()).executor_id
    const linkA = process.link(rigUuid(700_000))
    process.receive(linkA, rigResumeComplete(rigTask({ executorId, connectionId: linkA.connectionId })))
    await rig.settle()
    process.receive(linkA, rigDelivery({ link: linkA, executorId, toolUseId: 'tu_a', input: { status_line: 'Open the product', actions: [{ type: 'click', ref: 3 }] } }))
    await rig.settle()
    expect(rig.native.held()).toBe(1)
    const linkB = process.link(rigUuid(700_100), CHAT_B)
    const pending = { tool_use_id: 'tu_b', name: 'start_purchase_task', phase: 'start', expires_at: rig.now() + 600_000 } as const
    process.receive(linkB, rigResumeComplete(rigTask({ executorId, connectionId: linkB.connectionId, task_id: TASK_B, spec: rigSpec(TASK_B), status: 'created', settings: null, active_run_id: null, executor: null, pending })))
    await rig.settle()
    const outcome = process.client.start({ chatId: CHAT_B, toolUseId: 'tu_b', targetId: 't1', settings: RIG_SETTINGS })
    await rig.settle()
    const requestId = requestIdOf(linkB.sent[0])
    const grant = { type: 'task_start_granted', request_id: requestId, task_id: TASK_B, tool_use_id: 'tu_b', executor_id: executorId, connection_id: linkB.connectionId, contracts: AGENT_CONTRACT, target_id: 't1', settings: RIG_SETTINGS, expires_at: rig.now() + 600_000, replayed: false }
    expect(process.receive(linkB, grant)).toBe('consumed')
    await rig.settle()
    process.receive(process.link(rigUuid(700_101), CHAT_B), rigResumeComplete(null))
    await rig.heal()
    const [startRow] = await process.sql.all('SELECT frame_json, settled FROM agent_call WHERE chat_id = ? AND tool_use_id = ?', [CHAT_B, 'tu_b'])
    expect([rig.native.loads(requestId), await outcome, startRow]).toEqual([0, { kind: 'cancelled' }, { frame_json: null, settled: 'task_final' }])
  })

  it('a final task_state settles pending starts cancelled', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const executorId = (await process.hello()).executor_id
    const link = process.link(rigUuid(700_000))
    const pending = { tool_use_id: 'tu_1_0', name: 'start_purchase_task', phase: 'start', expires_at: rig.now() + 600_000 } as const
    const base = { executorId, connectionId: link.connectionId, settings: null, active_run_id: null, executor: null }
    process.receive(link, rigResumeComplete(rigTask({ ...base, status: 'created', pending })))
    await rig.settle()
    const outcome = startFor(process, 'tu_1_0')
    await rig.settle()
    expect(link.sent.map((text) => JSON.parse(text).type)).toEqual(['task_start'])
    process.receive(link, { type: 'task_state', task: rigTask({ ...base, status: 'expired', revision: 4, pending: null }) })
    expect(await outcome).toEqual({ kind: 'cancelled' })
  })
})
