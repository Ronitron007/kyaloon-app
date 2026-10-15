import { afterEach, describe, expect, it, vi } from 'vitest'
import { canonicalJson, parseContract, type JsonObject } from '../agent-contracts'
import { HELLO_TIMEOUT_MS } from './agentClient'
import { AGENT_CONTRACT } from './contract'
import { RECENT_CHAT_MS } from './ledger'
import { buildResultFrame } from './results'
import { createSharedLog } from './testing/log'
import { nodeSqlPort, type NodeSqlPort } from './testing/sql-node'
import {
  RIG_CHAT,
  RIG_SETTINGS,
  RIG_TASK,
  createRig,
  rigDelivery,
  rigPort,
  rigResumeComplete,
  rigTask,
  rigUuid,
  type Rig,
  type RigLink,
  type RigProcess,
} from './testing/client-rig'
import type { SqlPort } from './sql'

const CLICK: JsonObject = { status_line: 'Open the product', actions: [{ type: 'click', ref: 3 }] }
const TWO: JsonObject = { status_line: 'Open the product and scroll', actions: [{ type: 'click', ref: 3 }, { type: 'scroll', direction: 'down' }] }
const OTHER_EXEC = '1f0e2d3c-4b5a-4968-8778-695a4b3c2d1e'
const CHAT_A = '0b1c7e0a-8d2f-4c3b-9a1e-0f6d2c4b8a1a'
const CHAT_B = '0b1c7e0a-8d2f-4c3b-9a1e-0f6d2c4b8a1b'
const CHAT_C = '0b1c7e0a-8d2f-4c3b-9a1e-0f6d2c4b8a1c'

const rigs: Rig[] = []

function track(rig: Rig): Rig {
  rigs.push(rig)
  return rig
}

afterEach(() => {
  vi.useRealTimers()
  for (const rig of rigs.splice(0)) rig.dispose()
})

function fakeTimers(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
}

async function wired(rig: Rig): Promise<{ readonly process: RigProcess; readonly link: RigLink }> {
  const process = rig.process()
  const link = await process.connect()
  if (link === null) throw new Error('the client gave no link')
  await rig.serverStart(process, link)
  return { process, link }
}

async function count(process: RigProcess, table: 'agent_call' | 'agent_executor'): Promise<unknown> {
  const [found] = await process.sql.all(`SELECT count(*) AS n FROM ${table}`)
  return found?.['n']
}

function heartbeats(rig: Rig): string[] {
  return rig.sends('heartbeat').map((send) => send.connectionId)
}

function nativeAfter(rig: Rig, index: number): string[] {
  return rig.log.entries.slice(index).flatMap((entry) => (entry.kind === 'native' ? [entry.op] : []))
}

function refusing(port: NodeSqlPort, match: (sql: string) => boolean, answer: () => Promise<{ readonly changes: number }>): SqlPort {
  return { run: (sql, params) => (match(sql) ? answer() : port.run(sql, params)), all: (sql, params) => port.all(sql, params) }
}

function frameFor(executorId: string, toolUseId: string, submissionId: string): string {
  const input = parseContract('BrowserStep', CLICK)
  if (!input.ok) throw new Error('CLICK fails BrowserStep')
  return buildResultFrame({ name: 'browser_step', toolUseId, taskId: RIG_TASK, executorId, input: input.value }, { kind: 'unknown', reason: 'app_restarted', page: null }, submissionId)
}

describe('holds (N21-D31)', () => {
  it('holds covers a recovering chat until its first ready link, an owed frame, and a live task of this executor', async () => {
    const rig = track(createRig())
    const seed = await rig.seed()
    const receipt = { taskId: RIG_TASK, callJson: canonicalJson({ name: 'browser_step', input: CLICK }) }
    await seed.claim(seed.key(CHAT_A, 'tu_1_0'), receipt, rig.now())
    await seed.claim(seed.key(CHAT_B, 'tu_1_0'), receipt, rig.now())
    await seed.storeFrame(seed.key(CHAT_B, 'tu_1_0'), receipt, { submissionId: rigUuid(600_000), text: frameFor(seed.executorId, 'tu_1_0', rigUuid(600_000)) }, rig.now())
    const process = rig.process()
    const executorId = (await process.hello()).executor_id
    expect([process.opened, [CHAT_A, CHAT_B, CHAT_C].map((chat) => process.client.holds(chat))]).toEqual([[CHAT_A, CHAT_B], [true, true, false]])
    const linkA = process.link(rigUuid(700_001), CHAT_A)
    const linkB = process.link(rigUuid(700_002), CHAT_B)
    const linkC = process.link(rigUuid(700_003), CHAT_C)
    process.receive(linkA, rigResumeComplete(null))
    process.receive(linkB, rigResumeComplete(null))
    process.receive(linkC, rigResumeComplete(null))
    await rig.heal()
    expect([CHAT_A, CHAT_B, CHAT_C].map((chat) => process.client.holds(chat))).toEqual([false, true, false])
    process.receive(linkB, { type: 'tool_result_ack', turn_id: rigUuid(600_000), tool_use_id: 'tu_1_0', disposition: 'accepted', result_seq: 4 })
    process.receive(linkC, { type: 'task_state', task: rigTask({ executorId, connectionId: linkC.connectionId }) })
    await rig.heal()
    expect([CHAT_A, CHAT_B, CHAT_C].map((chat) => process.client.holds(chat))).toEqual([false, false, true])
    process.receive(linkC, { type: 'task_state', task: rigTask({ executorId, connectionId: linkC.connectionId, revision: 9, status: 'expired' }) })
    expect(process.client.holds(CHAT_C)).toBe(false)
  })

  it('a recovering chat and an owed row stop holding their chats 2 hours after the row, so a chat that cannot settle is not held forever', async () => {
    const rig = track(createRig())
    const seed = await rig.seed()
    const receipt = { taskId: RIG_TASK, callJson: canonicalJson({ name: 'browser_step', input: CLICK }) }
    await seed.claim(seed.key(CHAT_A, 'tu_1_0'), receipt, rig.now())
    await seed.storeFrame(seed.key(CHAT_B, 'tu_1_0'), receipt, { submissionId: rigUuid(600_000), text: frameFor(seed.executorId, 'tu_1_0', rigUuid(600_000)) }, rig.now())
    const process = rig.process()
    await process.hello()
    const linkB = process.link(rigUuid(700_002), CHAT_B)
    process.receive(linkB, rigResumeComplete(null))
    await rig.heal()
    rig.advance(RECENT_CHAT_MS - 1)
    expect([CHAT_A, CHAT_B].map((chat) => process.client.holds(chat))).toEqual([true, true])
    rig.advance(1)
    expect([CHAT_A, CHAT_B].map((chat) => process.client.holds(chat))).toEqual([false, false])
  })

  it.each([
    ['a v1 resume_complete', { type: 'resume_complete', replayed_through: 0, resume_seq: 0, turn: null }],
    ['a contract_mismatch agreement', rigResumeComplete(null, 'contract_mismatch')],
  ])('%s clears the task snapshot, so a stale live task no longer holds the chat', async (_name, complete) => {
    const rig = track(createRig())
    const process = rig.process()
    const executorId = (await process.hello()).executor_id
    const first = process.link(rigUuid(700_000))
    process.receive(first, rigResumeComplete(rigTask({ executorId, connectionId: first.connectionId })))
    await rig.heal()
    expect([process.client.holds(RIG_CHAT), process.client.task(RIG_CHAT)?.status]).toEqual([true, 'running'])
    process.receive(process.link(rigUuid(700_001)), complete)
    await rig.heal()
    expect([process.client.holds(RIG_CHAT), process.client.task(RIG_CHAT)]).toEqual([false, null])
  })

  it('a v1 resume_complete clears recovering and keeps the link not ready, so no result, heartbeat or task_start goes out on it', async () => {
    const rig = track(createRig())
    const seed = await rig.seed()
    const receipt = { taskId: RIG_TASK, callJson: canonicalJson({ name: 'browser_step', input: CLICK }) }
    await seed.claim(seed.key(CHAT_A, 'tu_1_0'), receipt, rig.now())
    await seed.storeFrame(seed.key(RIG_CHAT, 'tu_2_0'), receipt, { submissionId: rigUuid(600_000), text: frameFor(seed.executorId, 'tu_2_0', rigUuid(600_000)) }, rig.now())
    const process = rig.process()
    const executorId = (await process.hello()).executor_id
    const ready = process.link(rigUuid(700_000))
    const pending = { tool_use_id: 'tu_3_0', name: 'start_purchase_task', phase: 'start', expires_at: rig.now() + 600_000 } as const
    process.receive(ready, rigResumeComplete(rigTask({ executorId, connectionId: ready.connectionId, status: 'created', pending })))
    await rig.heal()
    void process.client.start({ chatId: RIG_CHAT, toolUseId: 'tu_3_0', targetId: 't1', settings: RIG_SETTINGS })
    await rig.settle()
    expect(ready.sent.map((text) => JSON.parse(text).type).sort()).toEqual(['heartbeat', 'task_start', 'tool_result'])
    const v1 = { type: 'resume_complete', replayed_through: 0, resume_seq: 0, turn: null }
    const plain = process.link(rigUuid(700_001))
    const plainA = process.link(rigUuid(700_002), CHAT_A)
    expect([process.receive(plain, v1), process.receive(plainA, v1)]).toEqual(['pass', 'pass'])
    await rig.heal()
    expect([plain.sent, plainA.sent, process.client.holds(CHAT_A)]).toEqual([[], [], false])
  })

  it('a step result that finishes while the chat link has no agreement is not sent on that link', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const executorId = (await process.hello()).executor_id
    const first = process.link(rigUuid(700_000))
    process.receive(first, rigResumeComplete(rigTask({ executorId, connectionId: first.connectionId })))
    await rig.settle()
    process.receive(first, rigDelivery({ link: first, executorId, toolUseId: 'tu_1_0', input: CLICK }))
    await rig.settle()
    expect(rig.native.held()).toBe(1)
    first.live = false
    const plain = process.link(rigUuid(700_001))
    process.receive(plain, { type: 'resume_complete', replayed_through: 0, resume_seq: 0, turn: null })
    await rig.heal()
    expect([rig.native.steps('tu_1_0'), plain.sent.filter((text) => JSON.parse(text).type === 'tool_result')]).toEqual([1, []])
  })

  it('holds is false for a live task of another executor', async () => {
    const rig = track(createRig())
    const process = rig.process()
    await process.hello()
    const link = process.link(rigUuid(700_000))
    process.receive(link, rigResumeComplete(rigTask({ executorId: OTHER_EXEC, connectionId: link.connectionId })))
    await rig.heal()
    expect([process.client.task(RIG_CHAT)?.status, process.client.holds(RIG_CHAT)]).toEqual(['running', false])
  })
})

describe('heartbeats (N21-D30)', () => {
  it('a heartbeat goes every 60 s in the foreground for a live task, and one goes at each ready link (fake timers)', async () => {
    fakeTimers()
    const rig = track(createRig())
    const { process, link } = await wired(rig)
    expect(heartbeats(rig)).toEqual([])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(heartbeats(rig)).toEqual([link.connectionId])
    rig.drop(link)
    const next = await process.connect()
    expect(heartbeats(rig)).toEqual([link.connectionId, next?.connectionId])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(heartbeats(rig)).toEqual([link.connectionId, next?.connectionId, next?.connectionId])
    expect(JSON.parse(rig.sends('heartbeat')[0]?.text ?? '{}')).toEqual({ type: 'heartbeat', task_id: RIG_TASK })
  })

  it('no heartbeat goes in the background', async () => {
    fakeTimers()
    const rig = track(createRig())
    const { process, link } = await wired(rig)
    rig.setForeground(false)
    await vi.advanceTimersByTimeAsync(180_000)
    rig.drop(link)
    const next = await process.connect()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(heartbeats(rig)).toEqual([])
    rig.setForeground(true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(heartbeats(rig)).toEqual([next?.connectionId])
  })
})

describe('hello (N21-D52)', () => {
  it('hello returns null when the ledger fails to open or is too new', async () => {
    const rig = track(createRig())
    const broken = rig.process({ wrapSql: (port) => refusing(port, (sql) => sql.startsWith('PRAGMA foreign_keys'), () => Promise.reject(new Error('disk I/O error'))) })
    expect(await broken.client.hello()).toBeNull()
    const marker = nodeSqlPort(rig.path, createSharedLog(), 99)
    await marker.run('PRAGMA user_version = 2')
    marker.close()
    const newer = rig.process()
    expect(await newer.client.hello()).toBeNull()
    expect([broken.events, newer.events].map((events) => events.map((event) => [event.event, event.fields['error']]))).toEqual([
      [['agent_client.ledger_failed', 'Error']],
      [['agent_client.ledger_failed', 'LedgerTooNew']],
    ])
  })

  it('hello returns null at once while no UI port is attached, so the phone does not advertise an executor that cannot answer', async () => {
    fakeTimers()
    const rig = track(createRig())
    const stuck = rig.process({ ui: false, wrapSql: () => ({ run: () => new Promise(() => {}), all: () => new Promise(() => {}) }) })
    let early: unknown = 'open'
    void stuck.client.hello().then((value) => {
      early = value
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(early).toBeNull()
    vi.useRealTimers()
    const process = rig.process({ ui: false })
    await rig.settle()
    expect(await process.client.hello()).toBeNull()
    const detach = process.client.attachUi(rigPort({}).port)
    expect(await process.client.hello()).toMatchObject({ protocol: 1, contracts: AGENT_CONTRACT })
    detach()
    expect(await process.client.hello()).toBeNull()
  })

  it('refresh runs once each time the hello turns available, when the UI port attaches after the ledger opens or before it', async () => {
    const rig = track(createRig())
    const late = rig.process({ ui: false })
    await rig.settle()
    expect(late.refreshes).toHaveLength(0)
    const detach = late.client.attachUi(rigPort({}).port)
    late.client.attachUi(rigPort({}).port)
    await rig.settle()
    expect(late.refreshes).toHaveLength(1)
    detach()
    late.client.attachUi(rigPort({}).port)
    await rig.settle()
    expect(late.refreshes).toHaveLength(1)
    const early = rig.process()
    expect(early.refreshes).toHaveLength(0)
    await rig.settle()
    expect(early.refreshes).toHaveLength(1)
    early.detachUi()
    early.client.attachUi(rigPort({}).port)
    await rig.settle()
    expect(early.refreshes).toHaveLength(2)
  })

  it('hello resolves null after HELLO_TIMEOUT_MS when the ledger does not open in time', async () => {
    fakeTimers()
    const rig = track(createRig())
    const stuck = rig.process({ wrapSql: () => ({ run: () => new Promise(() => {}), all: () => new Promise(() => {}) }) })
    let hello: unknown = 'open'
    void stuck.client.hello().then((value) => {
      hello = value
    })
    await vi.advanceTimersByTimeAsync(HELLO_TIMEOUT_MS - 1)
    expect(hello).toBe('open')
    await vi.advanceTimersByTimeAsync(1)
    expect([HELLO_TIMEOUT_MS, hello]).toEqual([2000, null])
  })
})

describe('stop and fail-stop (N21-D6, N21-D15)', () => {
  it('stop with forget deletes the rows, and a step that ends after stop writes and sends nothing', async () => {
    const rig = track(createRig())
    const { process, link } = await wired(rig)
    const id = rig.issue('browser_step', CLICK)
    await rig.settle()
    expect([await count(process, 'agent_call'), await count(process, 'agent_executor')]).toEqual([1, 1])
    await process.client.stop({ forget: true })
    expect([await count(process, 'agent_call'), await count(process, 'agent_executor')]).toEqual([0, 0])
    const writes = rig.log.entries.filter((entry) => entry.kind === 'sql').length
    await rig.heal()
    expect([await count(process, 'agent_call'), rig.log.entries.filter((entry) => entry.kind === 'sql').length, rig.results(id)]).toEqual([0, writes, []])
    expect(rig.log.entries.flatMap((entry) => (entry.kind === 'native' ? [entry.op] : []))).toEqual(['configureTask', 'step', 'clearTask'])
    expect([process.receive(link, { type: 'task_state', task: rig.worker.taskState() }), await process.client.hello(), process.client.holds(RIG_CHAT)]).toEqual(['pass', null, false])
  })

  it('a step that ends after stop without forget writes and sends nothing', async () => {
    const rig = track(createRig())
    const { process } = await wired(rig)
    const id = rig.issue('browser_step', CLICK)
    await rig.settle()
    await process.client.stop({ forget: false })
    const writes = rig.log.entries.filter((entry) => entry.kind === 'sql').length
    await rig.heal()
    const [found] = await process.sql.all('SELECT frame_json FROM agent_call WHERE tool_use_id = ?', [id])
    expect([found?.['frame_json'], rig.log.entries.filter((entry) => entry.kind === 'sql').length, rig.results(id)]).toEqual([null, writes, []])
  })

  it('a native call that waits on the mutex does not start after a halt', async () => {
    const rig = track(createRig())
    const process = rig.process({ wrapSql: (port) => ({ run: (sql, params) => (params?.includes('tu_3_0') ? Promise.reject(new Error('disk I/O error')) : port.run(sql, params)), all: (sql, params) => port.all(sql, params) }) })
    const executorId = (await process.hello()).executor_id
    const link = process.link(rigUuid(700_000))
    process.receive(link, rigResumeComplete(rigTask({ executorId, connectionId: link.connectionId })))
    await rig.settle()
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_1_0', input: CLICK }))
    await rig.settle()
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_2_0', input: CLICK, pending: true }))
    await rig.settle()
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_3_0', input: CLICK }))
    await rig.settle()
    expect(process.events.filter((event) => event.event === 'agent_client.halted')).toHaveLength(1)
    const mark = rig.log.entries.length
    await rig.heal()
    expect([nativeAfter(rig, mark), link.sent.filter((text) => JSON.parse(text).type === 'tool_result')]).toEqual([[], []])
    expect(rig.log.entries.flatMap((entry) => (entry.kind === 'native' ? [`${entry.op}:${entry.id}`] : []))).toEqual([`configureTask:${RIG_TASK}`, 'step:tu_1_0'])
  })

  it('a step that waits on the native mutex does not run when a resume_complete with no task arrives meanwhile, and its row settles task_final', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const executorId = (await process.hello()).executor_id
    const link = process.link(rigUuid(700_000))
    process.receive(link, rigResumeComplete(rigTask({ executorId, connectionId: link.connectionId })))
    await rig.settle()
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_1_0', input: CLICK }))
    await rig.settle()
    expect(rig.native.held()).toBe(1)
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_2_0', input: CLICK }))
    await rig.settle()
    const next = process.link(rigUuid(700_001))
    process.receive(next, rigResumeComplete(null))
    await rig.heal()
    const [waiting] = await process.sql.all('SELECT frame_json, settled FROM agent_call WHERE tool_use_id = ?', ['tu_2_0'])
    expect([rig.native.steps('tu_2_0'), waiting]).toEqual([0, { frame_json: null, settled: 'task_final' }])
  })

  it.each(['stop', 'halt'] as const)('stop and halt resolve a pending Start as unavailable stopped (%s)', async (how) => {
    const rig = track(createRig())
    const process = rig.process({ wrapSql: (port) => refusing(port, (sql) => sql.endsWith('ON CONFLICT DO NOTHING') && sql.includes('received_at'), () => Promise.reject(new Error('disk I/O error'))) })
    const executorId = (await process.hello()).executor_id
    const link = process.link(rigUuid(700_000))
    const pending = { tool_use_id: 'tu_1_0', name: 'start_purchase_task', phase: 'start', expires_at: rig.now() + 600_000 } as const
    process.receive(link, rigResumeComplete(rigTask({ executorId, connectionId: link.connectionId, status: 'created', settings: null, active_run_id: null, executor: null, pending })))
    await rig.settle()
    const outcome = process.client.start({ chatId: RIG_CHAT, toolUseId: 'tu_1_0', targetId: 't1', settings: RIG_SETTINGS })
    if (how === 'stop') await process.client.stop({ forget: false })
    else process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_9_0', input: CLICK }))
    await rig.settle()
    expect(await outcome).toEqual({ kind: 'unavailable', reason: 'stopped' })
    expect(await process.client.start({ chatId: RIG_CHAT, toolUseId: 'tu_1_0', targetId: 't1', settings: RIG_SETTINGS })).toEqual({ kind: 'unavailable', reason: 'stopped' })
  })

  it('a LedgerRefused halts the client: no native call and no send follow', async () => {
    const rig = track(createRig())
    const process = rig.process({ wrapSql: (port) => refusing(port, (sql) => sql.includes('frame_json = excluded.frame_json'), async () => ({ changes: 0 })) })
    const link = await process.connect()
    if (link === null) throw new Error('the client gave no link')
    await rig.serverStart(process, link)
    const executorId = (await process.hello()).executor_id
    const id = rig.issue('browser_step', CLICK)
    await rig.heal()
    expect(process.events.filter((event) => event.event === 'agent_client.halted').map((event) => event.fields['error'])).toEqual(['LedgerRefused'])
    const mark = rig.log.entries.length
    expect(process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_77_0', input: CLICK }))).toBe('consumed')
    await rig.heal()
    expect([nativeAfter(rig, mark), rig.results(id), rig.results('tu_77_0'), rig.native.steps(id)]).toEqual([[], [], [], 1])
  })

  it('an SQL error inside a handler halts the client', async () => {
    const rig = track(createRig())
    const process = rig.process({ wrapSql: (port) => refusing(port, (sql) => sql.endsWith('ON CONFLICT DO NOTHING') && sql.includes('received_at'), () => Promise.reject(new Error('disk I/O error'))) })
    const link = await process.connect()
    if (link === null) throw new Error('the client gave no link')
    await rig.serverStart(process, link)
    const id = rig.issue('browser_step', CLICK)
    await rig.heal()
    expect(process.events.filter((event) => event.event === 'agent_client.halted').map((event) => event.fields['error'])).toEqual(['Error'])
    expect([rig.log.entries.filter((entry) => entry.kind === 'native'), rig.results(id)]).toEqual([[], []])
  })

  it('a UI listener that throws inside receive halts the client, and receive returns pass instead of throwing into the session', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const executorId = (await process.hello()).executor_id
    const link = process.link(rigUuid(700_000))
    process.receive(link, rigResumeComplete(null))
    await rig.heal()
    process.client.subscribe(() => {
      throw new Error('the listener failed')
    })
    let claim: unknown = 'threw'
    expect(() => {
      claim = process.receive(link, { type: 'task_state', task: rigTask({ executorId, connectionId: link.connectionId }) })
    }).not.toThrow()
    expect([claim, process.events.filter((event) => event.event === 'agent_client.halted').length, await process.client.hello()]).toEqual(['pass', 1, null])
  })

  it('a halt notifies the UI and replaces each ready link, so the next resume of the chat carries no hello', async () => {
    const rig = track(createRig())
    const process = rig.process({ wrapSql: (port) => refusing(port, (sql) => sql.endsWith('ON CONFLICT DO NOTHING') && sql.includes('received_at'), () => Promise.reject(new Error('disk I/O error'))) })
    const link = await process.connect()
    if (link === null) throw new Error('the client gave no link')
    await rig.serverStart(process, link)
    const stale = process.link(rigUuid(700_009))
    let notified = 0
    process.client.subscribe(() => {
      notified += 1
    })
    rig.issue('browser_step', CLICK)
    await rig.heal()
    expect([process.events.filter((event) => event.event === 'agent_client.halted').length, notified > 0, link.replaced, stale.replaced, await process.client.hello()]).toEqual([1, true, ['agent_halted'], [], null])
  })

  it('a halt shows on phase and hides the last task snapshot, so the UI never shows a halted task as live', async () => {
    const rig = track(createRig())
    const process = rig.process({ wrapSql: (port) => refusing(port, (sql) => sql.endsWith('ON CONFLICT DO NOTHING') && sql.includes('received_at'), () => Promise.reject(new Error('disk I/O error'))) })
    const link = await process.connect()
    if (link === null) throw new Error('the client gave no link')
    await rig.serverStart(process, link)
    expect([process.client.phase(), process.client.task(RIG_CHAT)?.status]).toEqual(['running', 'running'])
    rig.issue('browser_step', CLICK)
    await rig.heal()
    expect([process.client.phase(), process.client.task(RIG_CHAT)]).toEqual(['halted', null])
    await process.client.stop({ forget: false })
    expect([process.client.phase(), process.client.task(RIG_CHAT)]).toEqual(['stopped', null])
  })

  it('a halted client returns a null hello and holds nothing, and still consumes buying errors', async () => {
    const rig = track(createRig())
    const process = rig.process({ wrapSql: (port) => refusing(port, (sql) => sql.endsWith('ON CONFLICT DO NOTHING') && sql.includes('received_at'), () => Promise.reject(new Error('disk I/O error'))) })
    const link = await process.connect()
    if (link === null) throw new Error('the client gave no link')
    await rig.serverStart(process, link)
    expect(process.client.holds(RIG_CHAT)).toBe(true)
    rig.issue('browser_step', CLICK)
    await rig.heal()
    expect([await process.client.hello(), process.client.holds(RIG_CHAT)]).toEqual([null, false])
    expect(process.receive(link, { type: 'error', code: 'executor_mismatch', message: 'This phone does not run this task.' })).toBe('consumed')
    expect(process.receive(link, { type: 'error', code: 'task_busy', message: 'Another purchase task holds this account.', request_id: rigUuid(555_000) })).toBe('consumed')
    expect(process.receive(link, { type: 'error', code: 'internal_error', message: 'Something failed.' })).toBe('pass')
  })
})

describe('lastStep (N21-D34)', () => {
  it('lastStep shows the status line and the per-action statuses of the latest stored step result', async () => {
    const rig = track(createRig())
    const { process } = await wired(rig)
    expect(process.client.lastStep(RIG_CHAT)).toBeNull()
    const first = rig.issue('browser_step', CLICK)
    await rig.heal()
    expect(process.client.lastStep(RIG_CHAT)).toEqual({ toolUseId: first, statusLine: 'Open the product', results: [expect.objectContaining({ index: 0, type: 'click', status: 'ok' })] })
    const second = rig.issue('browser_step', TWO)
    await rig.heal()
    const view = process.client.lastStep(RIG_CHAT)
    expect([view?.toolUseId, view?.statusLine, view?.results.map((result) => [result.type, result.status])]).toEqual([
      second,
      'Open the product and scroll',
      [
        ['click', 'ok'],
        ['scroll', 'ok'],
      ],
    ])
  })
})
