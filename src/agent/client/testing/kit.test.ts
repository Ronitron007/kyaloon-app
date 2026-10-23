import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ApprovalKind,
  ConfirmListingInput,
  HandoffKind,
  parseContract,
  renderLastSection,
  toObservationResultLine,
  validateStepResultForCall,
  type BrowserStep,
  type SchemaName,
  type StepReply,
  type StepRequest,
  type StepResult,
  type TaskSpec,
} from '../../agent-contracts'
import { createAgentBrowser, readModeReply } from '../../browser/agentBrowser'
import { buildLabContext } from '../../browser/lab'
import { codeOf, goldenText } from '../../browser/testSupport'
import { AGENT_CONTRACT } from '../contract'
import { RIG_SETTINGS } from './client-rig'
import { APPROVAL_SEEDS, HANDOFF_SEEDS, LISTING_SEEDS, PAYMENT_SEEDS } from './control-seeds'
import { createFakeNative, type FakeFailure } from './fake-native'
import { WORKER_CLOSE, createFakeWorker, type FakeWorker, type WorkerOut } from './fake-worker'
import { createSharedLog } from './log'
import { nodeSqlPort } from './sql-node'

const goldenRequests = import.meta.glob<string>('../../../../modules/agent-browser/golden/StepRequest.*.json', { eager: true, import: 'default', query: '?raw' })
const goldenCases = Object.keys(goldenRequests).map((path) => (path.split('/').pop() ?? path).replace(/^StepRequest\./, '').replace(/\.json$/, ''))

const TASK = 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F'
const CHAT = '5b1c7e0a-8d2f-4c3b-9a1e-0f6d2c4b8a10'
const EXEC = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
const OTHER_EXEC = '1f0e2d3c-4b5a-4968-8778-695a4b3c2d1e'
const SETTINGS = { max_total_inr: 3000, auto_pick_address: false, auto_apply_coupon: false }
const CLICK: BrowserStep = { status_line: 'Open the product', actions: [{ type: 'click', ref: 3 }] }

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
}

function uuids(start: number): () => string {
  let next = start
  return () => uuid(next++)
}

function labSpec(): TaskSpec {
  const context = buildLabContext('https://blinkit.com/prn/whey/prid/1', { taskId: TASK, executorId: EXEC })
  if (context === null) throw new Error('the lab context did not build')
  return context.spec
}

function parsed<N extends SchemaName>(schema: N, text: string) {
  const result = parseContract(schema, JSON.parse(text))
  if (!result.ok) throw new Error(`${schema} golden fails its schema`)
  return result.value
}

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

function stepRequest(actions: StepRequest['actions'], toolUseId = 'tu_1'): StepRequest {
  return { task_id: TASK, tool_use_id: toolUseId, actions, deadline_ms: 30000 }
}

function settled(promise: Promise<unknown>): { readonly done: () => boolean } {
  let done = false
  void promise.then(
    () => {
      done = true
    },
    () => {
      done = true
    },
  )
  return { done: () => done }
}

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve()
}

const tempDirs: string[] = []

function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'agent-kit-'))
  tempDirs.push(dir)
  return join(dir, 'ledger.db')
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('nodeSqlPort (N21-D38)', () => {
  it('nodeSqlPort runs a STRICT WITHOUT ROWID table and ON CONFLICT DO NOTHING gives changes 1 then 0', async () => {
    const sql = nodeSqlPort(':memory:', createSharedLog(), 1)
    await sql.run('CREATE TABLE t (k TEXT PRIMARY KEY NOT NULL, v INTEGER NOT NULL) STRICT, WITHOUT ROWID')
    const insert = 'INSERT INTO t (k, v) VALUES (?, ?) ON CONFLICT DO NOTHING'
    expect(await sql.run(insert, ['a', 1])).toEqual({ changes: 1 })
    expect(await sql.run(insert, ['a', 2])).toEqual({ changes: 0 })
    expect(await sql.all('SELECT k, v FROM t')).toEqual([{ k: 'a', v: 1 }])
    await expect(sql.run('INSERT INTO t (k, v) VALUES (?, ?)', ['b', 'not a number'])).rejects.toThrow()
  })

  it('nodeSqlPort converts a bigint changes value to a number', async () => {
    const sql = nodeSqlPort(':memory:', createSharedLog(), 1)
    await sql.run('CREATE TABLE t (k INTEGER PRIMARY KEY) STRICT')
    const insert = await sql.run('INSERT INTO t (k) VALUES (1), (2), (3)')
    const update = await sql.run('UPDATE t SET k = k + 10 WHERE k > ?', [1])
    expect([typeof insert.changes, insert.changes === 3, typeof update.changes, update.changes === 2]).toEqual(['number', true, 'number', true])
  })

  it('killAfterWrites(2) lets two writes pass and throws on the third write and on a read', async () => {
    const sql = nodeSqlPort(':memory:', createSharedLog(), 1)
    await sql.run('CREATE TABLE t (k INTEGER PRIMARY KEY) STRICT')
    sql.killAfterWrites(2)
    await sql.run('INSERT INTO t (k) VALUES (?)', [1])
    await sql.run('INSERT INTO t (k) VALUES (?)', [2])
    expect(sql.writes).toBe(3)
    await expect(sql.run('INSERT INTO t (k) VALUES (?)', [3])).rejects.toThrow('killed')
    await expect(sql.all('SELECT k FROM t')).rejects.toThrow('killed')
    expect(sql.writes).toBe(3)
  })

  it('a kill inside BEGIN rolls back the open transaction after a reopen', async () => {
    const path = tempFile()
    const first = nodeSqlPort(path, createSharedLog(), 1)
    await first.run('CREATE TABLE t (k INTEGER PRIMARY KEY) STRICT')
    await first.run('INSERT INTO t (k) VALUES (?)', [1])
    first.killAfterWrites(2)
    await first.run('BEGIN')
    await first.run('INSERT INTO t (k) VALUES (?)', [2])
    await expect(first.run('COMMIT')).rejects.toThrow('killed')
    const second = nodeSqlPort(path, createSharedLog(), 2)
    expect(await second.all('SELECT k FROM t ORDER BY k')).toEqual([{ k: 1 }])
    second.close()
  })

  it('each run appends one sql entry in order', async () => {
    const log = createSharedLog()
    const sql = nodeSqlPort(':memory:', log, 7)
    await sql.run('CREATE TABLE t (k TEXT PRIMARY KEY) STRICT')
    await sql.run('INSERT INTO t (k) VALUES (?)', ['a'])
    await sql.all('SELECT k FROM t')
    await expect(sql.run('INSERT INTO t (k) VALUES (?)', ['a'])).rejects.toThrow()
    await sql.run('DELETE FROM t WHERE k = ?', ['a'])
    expect(log.entries).toEqual([
      { kind: 'sql', process: 7, sql: 'CREATE TABLE t (k TEXT PRIMARY KEY) STRICT', params: [] },
      { kind: 'sql', process: 7, sql: 'INSERT INTO t (k) VALUES (?)', params: ['a'] },
      { kind: 'sql', process: 7, sql: 'DELETE FROM t WHERE k = ?', params: ['a'] },
    ])
  })
})

describe('the fake native browser (N21-D38)', () => {
  it.each(goldenCases)('the fake native answers each golden StepRequest with its StepReply (%s)', async (name) => {
    const log = createSharedLog()
    const native = createFakeNative(log)
    const request = parsed('StepRequest', goldenText(`StepRequest.${name}.json`))
    native.answerWith(name)
    const reply = createAgentBrowser(native.forProcess(1)).step(request)
    native.release()
    expect(await reply).toEqual(parsed('StepReply', goldenText(`StepReply.${name}.json`)))
    expect(log.entries).toEqual([{ kind: 'native', process: 1, op: 'step', id: request.tool_use_id }])
  })

  it('a step with no scripted reply gets a golden reply of the same actions, echoed for its own refs', async () => {
    const native = createFakeNative(createSharedLog())
    const browser = createAgentBrowser(native.forProcess(1))
    const navigate = browser.step(parsed('StepRequest', goldenText('StepRequest.navigate-ok.json')))
    native.release()
    expect((await navigate).results.map((result) => result.status)).toEqual(['ok'])
    const click = browser.step(stepRequest([{ type: 'click', ref: 9 }], 'tu_2'))
    native.release()
    expect((await click).results).toEqual([{ ...parsed('StepReply', goldenText('StepReply.challenge-wait.json')).results[0], ref: 9 }])
  })

  it('the fake native echoes new_tab target_id as the contract echo rule does, so the reply passes I04', async () => {
    const native = createFakeNative(createSharedLog())
    const browser = createAgentBrowser(native.forProcess(1))
    const actions: StepRequest['actions'] = [{ type: 'new_tab', target_id: 't9', url: 'https://blinkit.com/prn/whey/prid/9' }]
    const reply = browser.step(stepRequest(actions))
    native.release()
    const value = await reply
    expect(value.results.map((result) => result.target_id)).toEqual(['t9'])
    expect(validateStepResultForCall({ status_line: 'Open a tab', actions }, phoneResult(value, 'tu_1'))).toEqual([])
  })

  it('the default reply of a 4-action step is not a take-over, and each default reply passes the I04 to I07 checks', async () => {
    const native = createFakeNative(createSharedLog())
    const browser = createAgentBrowser(native.forProcess(1))
    const calls: StepRequest['actions'][] = [
      [{ type: 'click', ref: 3 }, { type: 'click', ref: 4 }, { type: 'click', ref: 5 }, { type: 'click', ref: 6 }],
      [{ type: 'scroll', direction: 'down' }, { type: 'click', ref: 4 }, { type: 'scroll', direction: 'up' }],
      [{ type: 'click', ref: 4 }, { type: 'get_page_info' }, { type: 'click', ref: 5 }],
      [{ type: 'get_text' }, { type: 'click', ref: 3 }],
    ]
    const statuses: string[][] = []
    for (const [i, actions] of calls.entries()) {
      const reply = browser.step(stepRequest(actions, `tu_${i + 1}`))
      native.release()
      const value = await reply
      statuses.push(value.results.map((result) => result.status))
      const call: BrowserStep = { status_line: 'Default reply', actions: calls[i] ?? [] }
      expect(value.page.withheld).toBeUndefined()
      expect(validateStepResultForCall(call, phoneResult(value, `tu_${i + 1}`))).toEqual([])
    }
    expect(statuses).toEqual([['ok', 'ok', 'ok', 'ok'], ['ok', 'ok', 'ok'], ['ok', 'not_run', 'not_run'], ['ok', 'ok']])
  })

  it('the fake native counts steps per tool_use_id across processes', async () => {
    const log = createSharedLog()
    const native = createFakeNative(log)
    const first = createAgentBrowser(native.forProcess(1))
    const lost = first.step(stepRequest([{ type: 'click', ref: 3 }], 'tu_1'))
    await flush()
    native.kill(1)
    const second = createAgentBrowser(native.forProcess(2))
    const again = second.step(stepRequest([{ type: 'click', ref: 3 }], 'tu_1'))
    native.release()
    expect((await again).results).toHaveLength(1)
    const other = second.loadUrl({ task_id: TASK, request_id: uuid(5), url: 'https://blinkit.com/prn/whey/prid/1', deadline_ms: 30000 })
    native.release()
    expect((await other).ok).toBe(true)
    expect(settled(lost).done()).toBe(false)
    expect([native.steps('tu_1'), native.steps('tu_2'), native.loads(uuid(5)), native.loads(uuid(6))]).toEqual([2, 0, 1, 0])
    expect(log.entries.map((entry) => (entry.kind === 'native' ? `${entry.process}:${entry.op}:${entry.id}` : entry.kind))).toEqual([
      '1:step:tu_1',
      '2:step:tu_1',
      `2:loadUrl:${uuid(5)}`,
    ])
  })

  it('a killed process never resolves its pending step', async () => {
    const log = createSharedLog()
    const native = createFakeNative(log)
    const browser = createAgentBrowser(native.forProcess(1))
    const pending = settled(browser.step(stepRequest([{ type: 'click', ref: 3 }])))
    await flush()
    expect(native.held()).toBe(1)
    native.kill(1)
    native.release()
    await flush()
    expect(pending.done()).toBe(false)
    expect(native.held()).toBe(0)
    await expect(native.forProcess(1).step(JSON.stringify(stepRequest([{ type: 'click', ref: 3 }], 'tu_9')))).rejects.toThrow('killed')
    expect(native.steps('tu_9')).toBe(0)
    expect(log.entries).toHaveLength(1)
  })

  it('touch(2) on a 4-action step gives ok, ok, refused_user_control, refused_user_control and a withheld page', async () => {
    const native = createFakeNative(createSharedLog())
    const actions: StepRequest['actions'] = [{ type: 'click', ref: 3 }, { type: 'scroll', direction: 'down' }, { type: 'click', ref: 4 }, { type: 'click', ref: 5 }]
    const reply = createAgentBrowser(native.forProcess(1)).step(stepRequest(actions))
    await flush()
    native.touch(2)
    native.release()
    const value = await reply
    expect(value.results.map((result) => [result.status, result.reason ?? null])).toEqual([
      ['ok', null],
      ['ok', null],
      ['refused_user_control', 'user_control'],
      ['refused_user_control', 'user_control'],
    ])
    expect(value.page).toEqual(parsed('PageSnapshot', goldenText('PageSnapshot.withheld.json')))
    expect(validateStepResultForCall({ status_line: 'Take-over', actions }, phoneResult(value, 'tu_1'))).toEqual([])
  })

  it('failNext gives each AgentBrowserError code through createAgentBrowser', async () => {
    vi.useFakeTimers()
    try {
      const log = createSharedLog()
      const native = createFakeNative(log)
      const browser = createAgentBrowser(native.forProcess(1))
      const failures: FakeFailure[] = ['invalid_call', 'no_running_task', 'busy', 'no_view', 'invalid_reply', 'native_unresponsive']
      const codes: string[] = []
      for (const [i, failure] of failures.entries()) {
        native.failNext(failure)
        const code = codeOf(browser.step(stepRequest([{ type: 'click', ref: 3 }], `tu_${i + 1}`)))
        await vi.advanceTimersByTimeAsync(100_000)
        codes.push(await code)
      }
      codes.push(await codeOf(browser.step(stepRequest([], 'tu_9'))))
      const after = createAgentBrowser(native.forProcess(1)).step(stepRequest([{ type: 'click', ref: 3 }], 'tu_10'))
      native.release()
      expect(codes).toEqual([...failures, 'invalid_request'])
      expect((await after).results).toHaveLength(1)
      expect(native.steps('tu_9')).toBe(0)
      expect(log.entries).toHaveLength(failures.length + 1)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the fake native user mode (N22-D54)', () => {
  const FOUR: StepRequest['actions'] = [{ type: 'click', ref: 3 }, { type: 'scroll', direction: 'down' }, { type: 'click', ref: 4 }, { type: 'click', ref: 5 }]
  const withheld = () => parsed('PageSnapshot', goldenText('PageSnapshot.withheld.json'))

  it('touchPage sets user mode and a held step refuses every action with the withheld page', async () => {
    const native = createFakeNative(createSharedLog())
    const reply = createAgentBrowser(native.forProcess(1)).step(stepRequest(FOUR))
    await flush()
    expect(native.mode(1)).toBe('agent')
    native.touchPage(1)
    expect(native.mode(1)).toBe('user')
    native.release()
    const value = await reply
    expect(value.results.map((result) => [result.status, result.reason ?? null])).toEqual(FOUR.map(() => ['refused_user_control', 'user_control']))
    expect(value.page).toEqual(withheld())
    expect(validateStepResultForCall({ status_line: 'Take-over', actions: FOUR }, phoneResult(value, 'tu_1'))).toEqual([])
    const next = createAgentBrowser(native.forProcess(1)).step(stepRequest([{ type: 'click', ref: 3 }], 'tu_2'))
    native.release()
    expect((await next).results.map((result) => result.status)).toEqual(['refused_user_control'])
  })

  it('observe in user mode answers the withheld page, and the page passes PageSnapshot', async () => {
    const native = createFakeNative(createSharedLog())
    native.touchPage(1)
    const observed = createAgentBrowser(native.forProcess(1)).observe({ task_id: TASK, max_chars: 1000, deadline_ms: 5000 })
    native.release()
    const page = await observed
    expect(page).toEqual(withheld())
    expect(page.withheld).toBe('user_control')
    expect(parseContract('PageSnapshot', page).ok).toBe(true)
  })

  it('loadUrl in user mode answers ok false with error user_control and the withheld page', async () => {
    const native = createFakeNative(createSharedLog())
    native.touchPage(1)
    const loaded = createAgentBrowser(native.forProcess(1)).loadUrl({ task_id: TASK, request_id: uuid(5), url: 'https://blinkit.com/prn/whey/prid/1', deadline_ms: 30000 })
    native.release()
    expect(await loaded).toEqual({ ok: false, error: 'user_control', page: withheld() })
    expect(native.loads(uuid(5))).toBe(1)
  })

  it('modeFor(p).takeOver and resume set the mode, log the op, and send one event per change with the generation of the change', async () => {
    const log = createSharedLog()
    const native = createFakeNative(log)
    const mode = native.modeFor(1)
    const seen: string[] = []
    mode.addListener('onModeChange', (event) => seen.push(`event:${event.mode}:${event.gen}`))
    const other: string[] = []
    native.modeFor(2).addListener('onModeChange', (event) => other.push(event.mode))
    const call = async (send: () => Promise<string>) => {
      const reply = send().then((text) => {
        seen.push(`reply:${JSON.stringify(readModeReply(text))}`)
      })
      await reply
    }
    await call(() => mode.takeOver())
    expect(native.mode(1)).toBe('user')
    expect(readModeReply(await native.forProcess(1).getMode())).toEqual({ kind: 'mode', mode: 'user', gen: 1 })
    expect(readModeReply(await mode.getMode())).toEqual({ kind: 'mode', mode: 'user', gen: 1 })
    await call(() => mode.takeOver())
    await call(() => mode.resume())
    await call(() => mode.resume())
    expect(native.mode(1)).toBe('agent')
    expect(seen).toEqual([
      'event:user:1',
      'reply:{"kind":"mode","mode":"user","gen":1}',
      'reply:{"kind":"mode","mode":"user","gen":1}',
      'event:agent:2',
      'reply:{"kind":"mode","mode":"agent","gen":2}',
      'reply:{"kind":"mode","mode":"agent","gen":2}',
    ])
    expect(other).toEqual([])
    expect(log.entries).toEqual([
      { kind: 'native', process: 1, op: 'takeOver', id: null },
      { kind: 'native', process: 1, op: 'takeOver', id: null },
      { kind: 'native', process: 1, op: 'resume', id: null },
      { kind: 'native', process: 1, op: 'resume', id: null },
    ])
  })

  it('a mode call replies with the mode that it set, and the echo order after_reply sends the echo event after the reply', async () => {
    const native = createFakeNative(createSharedLog())
    native.echoOrder('after_reply')
    const mode = native.modeFor(1)
    const seen: string[] = []
    mode.addListener('onModeChange', (event) => seen.push(`event:${event.mode}`))
    const reply = mode.takeOver().then((text) => {
      seen.push(`reply:${JSON.stringify(readModeReply(text))}`)
    })
    const atCall = [native.mode(1), native.held()]
    await reply
    const atReply = [...seen]
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect({ atCall, atReply, seen, held: native.held() }).toEqual({
      atCall: ['user', 1],
      atReply: ['reply:{"kind":"mode","mode":"user","gen":1}'],
      seen: ['reply:{"kind":"mode","mode":"user","gen":1}', 'event:user'],
      held: 0,
    })
  })

  it('the echo order after_reply leaves a touch event at once, because a touch is not the echo of a call', () => {
    const native = createFakeNative(createSharedLog())
    native.echoOrder('after_reply')
    const seen: string[] = []
    native.modeFor(1).addListener('onModeChange', (event) => seen.push(event.mode))
    native.touchPage(1)
    expect([seen, native.held()]).toEqual([['user'], 0])
  })

  it('with after_reply, the next mode call sends the pending echo of the call before it, so an echo never crosses the reply of a later call', async () => {
    const native = createFakeNative(createSharedLog())
    native.echoOrder('after_reply')
    const mode = native.modeFor(1)
    const seen: string[] = []
    mode.addListener('onModeChange', (event) => seen.push(`event:${event.mode}`))
    const record = (text: string) => seen.push(`reply:${JSON.stringify(readModeReply(text))}`)
    await mode.takeOver().then(record)
    await mode.resume().then(record)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect({ seen, held: native.held() }).toEqual({
      seen: ['reply:{"kind":"mode","mode":"user","gen":1}', 'event:user', 'reply:{"kind":"mode","mode":"agent","gen":2}', 'event:agent'],
      held: 0,
    })
  })

  it('touchAfterReply sends a touch event after the reply and the echo of the next call that sets a mode, and held counts it', async () => {
    const native = createFakeNative(createSharedLog())
    native.echoOrder('after_reply')
    const mode = native.modeFor(1)
    const seen: string[] = []
    mode.addListener('onModeChange', (event) => seen.push(`event:${event.mode}:${event.gen}`))
    await mode.takeOver()
    await new Promise<void>((resolve) => setImmediate(resolve))
    native.touchAfterReply()
    const reply = await mode.resume()
    const atReply = { seen: [...seen], held: native.held(), mode: native.mode(1), reply: readModeReply(reply) }
    await new Promise<void>((resolve) => setImmediate(resolve))
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect({ atReply, seen, held: native.held(), mode: native.mode(1), stamp: native.stamp(1) }).toEqual({
      atReply: { seen: ['event:user:1'], held: 2, mode: 'agent', reply: { kind: 'mode', mode: 'agent', gen: 2 } },
      seen: ['event:user:1', 'event:agent:2', 'event:user:3'],
      held: 0,
      mode: 'user',
      stamp: { mode: 'user', gen: 3 },
    })
  })

  it('a removed listener gets no event, and touchPage sends one event only from agent', async () => {
    const native = createFakeNative(createSharedLog())
    const seen: string[] = []
    const subscription = native.modeFor(1).addListener('onModeChange', (event) => seen.push(event.mode))
    native.touchPage(1)
    native.touchPage(1)
    expect(seen).toEqual(['user'])
    subscription.remove()
    await native.modeFor(1).resume()
    expect(seen).toEqual(['user'])
    expect(native.mode(1)).toBe('agent')
  })

  it('failModeNext no_view returns the no_view envelope and keeps the mode', async () => {
    const native = createFakeNative(createSharedLog())
    const seen: string[] = []
    native.modeFor(1).addListener('onModeChange', (event) => seen.push(event.mode))
    native.failModeNext('no_view')
    expect(readModeReply(await native.modeFor(1).takeOver())).toEqual({ kind: 'no_view' })
    expect(native.mode(1)).toBe('agent')
    expect(seen).toEqual([])
    expect(readModeReply(await native.modeFor(1).takeOver())).toEqual({ kind: 'mode', mode: 'user', gen: 1 })
    native.failModeNext('no_view')
    expect(readModeReply(await native.modeFor(1).resume())).toEqual({ kind: 'no_view' })
    expect(native.mode(1)).toBe('user')
    expect(seen).toEqual(['user'])
  })

  it('failModeNext unresponsive returns a promise that never settles', async () => {
    const native = createFakeNative(createSharedLog())
    native.touchPage(1)
    native.failModeNext('unresponsive')
    const pending = settled(native.modeFor(1).resume())
    await flush()
    expect(pending.done()).toBe(false)
    expect(native.mode(1)).toBe('user')
    expect(readModeReply(await native.modeFor(1).resume())).toEqual({ kind: 'mode', mode: 'agent', gen: 2 })
  })

  it('the mode is per process, and a new process starts in agent', async () => {
    const native = createFakeNative(createSharedLog())
    native.touchPage(1)
    expect([native.mode(1), native.mode(2)]).toEqual(['user', 'agent'])
    native.kill(1)
    expect(native.mode(3)).toBe('agent')
    expect(readModeReply(await native.forProcess(3).getMode())).toEqual({ kind: 'mode', mode: 'agent', gen: 0 })
    await expect(native.modeFor(1).resume()).rejects.toThrow('killed')
    const step = createAgentBrowser(native.forProcess(3)).step(stepRequest([{ type: 'click', ref: 3 }]))
    native.release()
    expect((await step).results.map((result) => result.status)).toEqual(['ok'])
  })

  it('touch(n) keeps its one-shot meaning', async () => {
    const native = createFakeNative(createSharedLog())
    const browser = createAgentBrowser(native.forProcess(1))
    const first = browser.step(stepRequest([{ type: 'click', ref: 3 }, { type: 'click', ref: 4 }]))
    await flush()
    native.touch(1)
    native.release()
    expect((await first).results.map((result) => result.status)).toEqual(['ok', 'refused_user_control'])
    expect(native.mode(1)).toBe('agent')
    const second = browser.step(stepRequest([{ type: 'click', ref: 3 }, { type: 'click', ref: 4 }], 'tu_2'))
    native.release()
    expect((await second).results.map((result) => result.status)).toEqual(['ok', 'ok'])
  })
})

describe('the control seeds (N22-D53)', () => {
  it('every control seed passes its contract schema', () => {
    const errors: string[] = []
    const check = (name: string, schema: 'RequestHandoffInput' | 'ConfirmListingInput' | 'StopAtPaymentInput', seed: unknown) => {
      if (!parseContract(schema, seed).ok) errors.push(name)
    }
    for (const [kind, seed] of Object.entries(HANDOFF_SEEDS)) check(`handoff ${kind}`, 'RequestHandoffInput', seed)
    for (const [approval, seed] of Object.entries(APPROVAL_SEEDS)) check(`approval ${approval}`, 'RequestHandoffInput', seed)
    for (const [verdict, seed] of Object.entries(LISTING_SEEDS)) check(`listing ${verdict}`, 'ConfirmListingInput', seed)
    for (const [name, seed] of Object.entries(PAYMENT_SEEDS)) check(`payment ${name}`, 'StopAtPaymentInput', seed)
    expect(errors).toEqual([])
  })

  it('each table keys every contract value and each seed carries its own key', () => {
    expect(Object.keys(HANDOFF_SEEDS).sort()).toEqual([...HandoffKind.options].sort())
    expect(Object.keys(APPROVAL_SEEDS).sort()).toEqual([...ApprovalKind.options].sort())
    expect(Object.keys(LISTING_SEEDS).sort()).toEqual([...ConfirmListingInput.shape.verdict.options].sort())
    expect(Object.entries(HANDOFF_SEEDS).filter(([kind, seed]) => seed.kind !== kind)).toEqual([])
    expect(Object.entries(APPROVAL_SEEDS).filter(([approval, seed]) => seed.kind !== 'approval' || seed.approval !== approval)).toEqual([])
    expect(Object.entries(LISTING_SEEDS).filter(([verdict, seed]) => seed.verdict !== verdict)).toEqual([])
    expect(HANDOFF_SEEDS.approval.approval).toBe('unit_price_over_cap')
  })

  it('the plain payment raises no flag and the flagged payment breaks the limit, the quantity and the line sum, under the cap of 5000', () => {
    const sum = (seed: typeof PAYMENT_SEEDS.plain) => seed.lines.reduce((total, line) => total + line.line_total_inr * 100, 0) + (seed.fees_inr ?? 0) * 100 - (seed.discount_inr ?? 0) * 100
    const { plain, flagged } = PAYMENT_SEEDS
    expect([plain.total_inr <= RIG_SETTINGS.max_total_inr, plain.lines.every((line) => line.quantity === 1), sum(plain) === plain.total_inr * 100]).toEqual([true, true, true])
    expect([flagged.total_inr > RIG_SETTINGS.max_total_inr, flagged.lines.some((line) => line.quantity !== 1), sum(flagged) !== flagged.total_inr * 100]).toEqual([true, true, true])
    expect(Math.max(plain.total_inr, flagged.total_inr)).toBeLessThanOrEqual(5000)
  })
})

interface Session {
  readonly worker: FakeWorker
  readonly conn: string
  readonly frames: WorkerOut[]
  send(connectionId: string, frame: unknown): readonly WorkerOut[]
  resume(connectionId: string, executorId?: string): readonly WorkerOut[]
  open(): string
}

function session(): Session {
  const worker = createFakeWorker({ chatId: CHAT, newId: uuids(1), now: () => 1_760_000_000_000 })
  const frames: WorkerOut[] = []
  const keep = (out: readonly WorkerOut[]) => {
    frames.push(...out)
    return out
  }
  const open = () => {
    const ready = worker.openSocket()
    frames.push(ready)
    return ready.connectionId
  }
  const send = (connectionId: string, frame: unknown) => keep(worker.receive(connectionId, JSON.stringify(frame)))
  const resume = (connectionId: string, executorId = EXEC) => send(connectionId, { type: 'resume', last_seq: 0, agent: { protocol: 1, contracts: AGENT_CONTRACT, executor_id: executorId } })
  const conn = open()
  resume(conn)
  return { worker, conn, frames, send, resume, open }
}

function framesOf(out: readonly WorkerOut[], type: string, connectionId?: string): Record<string, unknown>[] {
  return out.filter((item) => item.frame['type'] === type && (connectionId === undefined || item.connectionId === connectionId)).map((item) => item.frame)
}

function resultFrame(turnId: string, toolUseId: string, json: unknown, executorId = EXEC): Record<string, unknown> {
  return {
    type: 'tool_result',
    turn_id: turnId,
    tool_use_id: toolUseId,
    agent: { task_id: TASK, executor_id: executorId },
    content: [{ type: 'tool_result', tool_use_id: toolUseId, content: [{ type: 'json', json }] }],
  }
}

function startId(worker: FakeWorker): string {
  const pending = worker.taskState()?.pending
  if (pending === null || pending === undefined) throw new Error('no pending Start')
  return pending.tool_use_id
}

function taskStart(requestId: string, toolUseId: string): Record<string, unknown> {
  return { type: 'task_start', request_id: requestId, task_id: TASK, tool_use_id: toolUseId, executor_id: EXEC, contracts: AGENT_CONTRACT, target_id: 't1', settings: SETTINGS }
}

function startedPayload(toolUseId: string): Record<string, unknown> {
  const page = parsed('LoadUrlReply', goldenText('LoadUrlReply.ok.json')).page
  return { source: 'phone', tool_use_id: toolUseId, status: 'started', contracts: AGENT_CONTRACT, settings: SETTINGS, target_id: 't1', page }
}

function stepPayload(toolUseId: string, golden = 'challenge-wait'): StepResult {
  return phoneResult(parsed('StepReply', goldenText(`StepReply.${golden}.json`)), toolUseId)
}

function running(): Session & { readonly start: string } {
  const s = session()
  s.frames.push(...s.worker.createTask(labSpec()))
  const start = startId(s.worker)
  s.send(s.conn, taskStart(uuid(100), start))
  s.send(s.conn, resultFrame(uuid(101), start, startedPayload(start)))
  return { ...s, start }
}

function issueClick(s: Session): string {
  const issued = s.worker.issue('browser_step', CLICK)
  s.frames.push(...issued.out)
  return issued.toolUseId
}

describe('the fake Worker (N21-D38, N21-D40)', () => {
  it('runs the Start: a grant for a valid task_start, then accepted for a valid started result, and the task runs', () => {
    const s = session()
    const created = s.worker.createTask(labSpec())
    expect(created.map((item) => item.frame['type'])).toEqual(['tool_use', 'task_state'])
    const start = startId(s.worker)
    const granted = s.send(s.conn, taskStart(uuid(100), start))
    expect(granted.map((item) => item.frame['type'])).toEqual(['task_start_granted', 'task_state'])
    expect(granted[0]?.frame).toMatchObject({ request_id: uuid(100), connection_id: s.conn, executor_id: EXEC, replayed: false })
    const acked = s.send(s.conn, resultFrame(uuid(101), start, startedPayload(start)))
    expect(acked[0]?.frame).toMatchObject({ type: 'tool_result_ack', turn_id: uuid(101), tool_use_id: start, disposition: 'accepted' })
    expect(s.worker.taskState()).toMatchObject({ status: 'running', active_run_id: uuid(101), executor: { executor_id: EXEC, connection_id: s.conn } })
    expect(s.worker.openCalls()).toEqual([])
  })

  it('replays a task_start grant with replayed: true and the current connection, and answers task_busy for another request', () => {
    const s = session()
    s.worker.createTask(labSpec())
    const start = startId(s.worker)
    s.send(s.conn, taskStart(uuid(100), start))
    s.worker.closeSocket(s.conn)
    const next = s.open()
    s.resume(next)
    const replay = s.send(next, taskStart(uuid(100), start))
    expect(framesOf(replay, 'task_start_granted')).toEqual([expect.objectContaining({ request_id: uuid(100), connection_id: next, replayed: true })])
    const busy = s.send(next, taskStart(uuid(102), start))
    expect(framesOf(busy, 'error')).toEqual([expect.objectContaining({ code: 'task_busy', request_id: uuid(102) })])
  })

  it('the fake Worker acks a valid result accepted, then duplicate for the same frame', () => {
    const s = running()
    const call = issueClick(s)
    const frame = resultFrame(uuid(200), call, stepPayload(call))
    const first = s.send(s.conn, frame)
    const second = s.send(s.conn, frame)
    expect(framesOf(first, 'tool_result_ack')).toEqual([expect.objectContaining({ turn_id: uuid(200), tool_use_id: call, disposition: 'accepted' })])
    expect(framesOf(second, 'tool_result_ack')).toEqual([expect.objectContaining({ disposition: 'duplicate', result_seq: framesOf(first, 'tool_result_ack')[0]?.['result_seq'] })])
    expect(framesOf(second, 'turn_end')).toEqual([expect.objectContaining({ turn_id: uuid(200) })])
    expect(s.worker.dispositions(call)).toEqual(['accepted', 'duplicate'])
    expect(s.worker.acceptedPayloads(call)).toEqual([stepPayload(call)])
    expect(s.worker.openCalls()).toEqual([])
  })

  it('the fake Worker answers turn_conflict for the same turn_id with other content', () => {
    const s = running()
    const call = issueClick(s)
    s.send(s.conn, resultFrame(uuid(200), call, stepPayload(call)))
    const other = s.send(s.conn, resultFrame(uuid(200), call, stepPayload(call, 'navigate-ok')))
    expect(other.map((item) => item.frame)).toEqual([expect.objectContaining({ type: 'error', code: 'turn_conflict', turn_id: uuid(200) })])
    const conflict = s.send(s.conn, resultFrame(uuid(201), call, { ...stepPayload(call), timings: { act_ms: 5, observe_ms: 0, settle_ms: 0 } }))
    expect(conflict.map((item) => item.frame)).toEqual([expect.objectContaining({ type: 'error', code: 'result_conflict', turn_id: uuid(201) })])
    expect(s.worker.dispositions(call)).toEqual(['accepted', 'turn_conflict', 'result_conflict'])
  })

  it('the fake Worker acks rejected for a payload that fails validateToolResultForCall', () => {
    const s = running()
    const call = issueClick(s)
    const wrong = stepPayload(call, 'cancelled')
    const out = s.send(s.conn, resultFrame(uuid(200), call, wrong))
    expect(out.map((item) => item.frame)).toEqual([
      expect.objectContaining({ type: 'tool_result_ack', disposition: 'rejected', code: 'invalid_tool_result' }),
      expect.objectContaining({ type: 'error', code: 'invalid_tool_result', turn_id: uuid(200) }),
      expect.objectContaining({ type: 'task_state' }),
    ])
    expect(s.worker.acceptedPayloads(call)).toEqual([])
    expect(s.worker.openCalls()).toEqual([])
  })

  it('the fake Worker redispatches the open call with pending: true after a resume of the bound executor', () => {
    const s = running()
    const call = issueClick(s)
    expect(framesOf(s.frames, 'tool_use', s.conn).filter((frame) => 'agent' in frame)).toEqual([expect.not.objectContaining({ pending: true })])
    s.worker.closeSocket(s.conn)
    const next = s.open()
    const out = s.resume(next)
    const types = out.map((item) => item.frame['type'])
    expect(types[0]).toBe('resume_begin')
    expect(types.slice(-2)).toEqual(['resume_complete', 'tool_use'])
    expect(out.every((item) => item.connectionId === next)).toBe(true)
    const complete = parseContract('AgentResumeComplete', framesOf(out, 'resume_complete')[0])
    expect(complete.ok && complete.value.task?.executor?.connection_id).toBe(next)
    const delivery = parseContract('DeviceDelivery', out[out.length - 1]?.frame)
    expect(delivery.ok && [delivery.value.block.id, delivery.value.pending, delivery.value.agent.connection_id]).toEqual([call, true, next])
  })

  it('the fake Worker refuses a result from a connection that the task does not bind', () => {
    const s = running()
    const call = issueClick(s)
    const next = s.open()
    s.resume(next)
    const stale = s.send(s.conn, resultFrame(uuid(200), call, stepPayload(call)))
    expect(stale.map((item) => item.frame)).toEqual([expect.objectContaining({ type: 'error', code: 'executor_mismatch', turn_id: uuid(200) })])
    expect(s.worker.openCalls()).toEqual([call])
    const foreign = s.open()
    s.resume(foreign, OTHER_EXEC)
    expect(framesOf(s.frames, 'tool_use', foreign).filter((frame) => 'agent' in frame)).toEqual([])
    expect(s.send(next, resultFrame(uuid(201), call, stepPayload(call)))[0]?.frame).toMatchObject({ disposition: 'accepted' })
    expect(s.worker.dispositions(call)).toEqual(['executor_mismatch', 'accepted'])
  })

  it('a lost ack keeps the decision, and the resend of the same frame gets duplicate', () => {
    const s = running()
    const call = issueClick(s)
    const frame = resultFrame(uuid(200), call, stepPayload(call))
    s.worker.loseNextAck()
    expect(framesOf(s.send(s.conn, frame), 'tool_result_ack')).toEqual([])
    expect(s.worker.openCalls()).toEqual([])
    expect(framesOf(s.send(s.conn, frame), 'tool_result_ack')).toEqual([expect.objectContaining({ disposition: 'duplicate' })])
    expect(s.worker.dispositions(call)).toEqual(['accepted', 'duplicate'])
  })

  it('an expired call closes the task, and a valid result after it is late_recorded', () => {
    const s = running()
    const call = issueClick(s)
    const out = s.worker.expire(call)
    expect(framesOf(out, 'task_state')).toEqual([expect.objectContaining({ task: expect.objectContaining({ status: 'expired', pending: null }) })])
    const late = s.send(s.conn, resultFrame(uuid(200), call, stepPayload(call)))
    expect(framesOf(late, 'tool_result_ack')).toEqual([expect.objectContaining({ disposition: 'late_recorded' })])
    expect(s.worker.acceptedPayloads(call)).toEqual([])
  })

  it('a heartbeat from a connection that the task does not bind gets executor_mismatch with no ID', () => {
    const s = running()
    const next = s.open()
    s.resume(next, OTHER_EXEC)
    const out = s.send(next, { type: 'heartbeat', task_id: TASK })
    expect(out.map((item) => item.frame)).toEqual([{ type: 'error', code: 'executor_mismatch', message: expect.any(String) }])
    expect(s.send(s.conn, { type: 'heartbeat', task_id: TASK })).toEqual([])
  })

  it('closes 1008 for a buying frame on a socket that did not negotiate, and for an abort', () => {
    const s = running()
    const call = issueClick(s)
    const v1 = s.open()
    s.send(v1, { type: 'resume', last_seq: 0 })
    s.send(v1, resultFrame(uuid(300), call, stepPayload(call)))
    expect(s.worker.closeCode(v1)).toBe(WORKER_CLOSE.invalidFrame)
    s.send(s.conn, { type: 'abort', turn_id: uuid(101) })
    expect(s.worker.closeCode(s.conn)).toBe(WORKER_CLOSE.invalidFrame)
    expect(s.send(s.conn, resultFrame(uuid(301), call, stepPayload(call)))).toEqual([])
    expect(s.worker.openCalls()).toEqual([call])
  })

  it('every frame that the fake Worker sends passes its contract schema', () => {
    const s = running()
    const handoff = s.worker.issue('request_handoff', { status_line: 'Log in to continue', kind: 'login', reason: 'The store asks for a login.' })
    s.frames.push(...handoff.out)
    s.send(s.conn, resultFrame(uuid(400), handoff.toolUseId, { source: 'phone', tool_use_id: handoff.toolUseId, outcome: 'resolved', user_ms: 1200, page: parsed('PageSnapshot', goldenText('PageSnapshot.basic.json')) }))
    const call = issueClick(s)
    s.send(s.conn, { type: 'heartbeat', task_id: TASK })
    s.send(s.conn, resultFrame(uuid(401), call, stepPayload(call, 'cancelled')))
    const late = issueClick(s)
    s.worker.closeSocket(s.conn)
    const next = s.open()
    s.resume(next)
    s.frames.push(...s.worker.expire(late))
    s.send(next, resultFrame(uuid(402), late, stepPayload(late)))
    s.send(next, resultFrame(uuid(402), late, stepPayload(late)))
    s.send(next, resultFrame(uuid(403), 'tu_999_0', stepPayload('tu_999_0')))
    s.send(next, { type: 'heartbeat', task_id: TASK })
    const v1 = s.open()
    s.send(v1, { type: 'resume', last_seq: 0 })
    s.send(v1, 'not a frame')
    expect(new Set(s.frames.map((item) => item.frame['type']))).toEqual(
      new Set(['session_ready', 'resume_begin', 'resume_complete', 'tool_use', 'task_state', 'task_start_granted', 'tool_result_ack', 'turn_begin', 'agent_activity', 'turn_end', 'error']),
    )
    const failures = s.frames.flatMap((item) => {
      const schema = expectedSchema(item.frame)
      const specific = parseContract(schema, item.frame)
      const server = parseContract('AgentServerFrame', item.frame)
      return specific.ok && server.ok ? [] : [`${schema}: ${JSON.stringify(item.frame)}`]
    })
    expect(failures).toEqual([])
  })
})

function expectedSchema(frame: Record<string, unknown>): SchemaName {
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
