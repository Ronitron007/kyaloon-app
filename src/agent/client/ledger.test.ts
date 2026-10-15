import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AckDisposition, LOCAL_RECORD_RETENTION_MS, canonicalJson } from '../agent-contracts'
import {
  LedgerCorrupt,
  LedgerRefused,
  LedgerTooNew,
  RECENT_CHAT_MS,
  SETTLEMENTS,
  openUserLedger,
  type CallKey,
  type Receipt,
  type UserLedger,
} from './ledger'
import type { SqlPort } from './sql'
import { createSharedLog } from './testing/log'
import { nodeSqlPort, type NodeSqlPort } from './testing/sql-node'

const USER = 'user-a'
const OTHER_USER = 'user-b'
const CHAT = 'chat-1'
const OTHER_CHAT = 'chat-2'
const TASK = 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F'
const OTHER_TASK = 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E3G'
const NOW = 1_800_000_000_000
const DAY_MS = 24 * 60 * 60 * 1000

const STEP: Receipt = { taskId: TASK, callJson: canonicalJson({ name: 'browser_step', input: { status_line: 'Open', actions: [{ type: 'click', ref: 3 }] } }) }
const OTHER_STEP: Receipt = { taskId: TASK, callJson: canonicalJson({ name: 'browser_step', input: { status_line: 'Open', actions: [{ type: 'click', ref: 4 }] } }) }
const THIRD_STEP: Receipt = { taskId: TASK, callJson: canonicalJson({ name: 'browser_step', input: { status_line: 'Open', actions: [{ type: 'click', ref: 5 }] } }) }
const START: Receipt = { taskId: TASK, callJson: canonicalJson({ name: 'start_purchase_task', input: {} }) }

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
}

function uuids(start: number): () => string {
  let next = start
  return () => uuid(next++)
}

function frame(n: number) {
  return { submissionId: uuid(1000 + n), text: `{"type":"tool_result","n":${n}}` }
}

const tempDirs: string[] = []

function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'agent-ledger-'))
  tempDirs.push(dir)
  return join(dir, 'kyaloon-agent.db')
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function memory(): NodeSqlPort {
  return nodeSqlPort(':memory:', createSharedLog(), 1)
}

async function ledgerOn(sql: SqlPort, user = USER, now = NOW): Promise<UserLedger> {
  return openUserLedger(sql, user, uuids(1), now)
}

async function row(sql: SqlPort, key: CallKey) {
  const rows = await sql.all('SELECT * FROM agent_call WHERE user_id = ? AND chat_id = ? AND tool_use_id = ?', [key.userId, key.chatId, key.toolUseId])
  return rows[0] ?? null
}

describe('the call ledger schema (N21-D11, N21-D16)', () => {
  it('open migrates once, sets user_version 1 and adds no index that repeats the primary key prefix', async () => {
    const sql = memory()
    await ledgerOn(sql)
    const again = await ledgerOn(sql)
    expect(again.userId).toBe(USER)
    expect(await sql.all('PRAGMA user_version')).toEqual([{ user_version: 1 }])
    expect(await sql.all("SELECT name FROM sqlite_schema WHERE name LIKE 'agent_%' ORDER BY name")).toEqual([{ name: 'agent_call' }, { name: 'agent_executor' }])
  })

  it('a migration statement that fails rolls back, so the next open on the same connection migrates', async () => {
    const path = tempFile()
    const port = nodeSqlPort(path, createSharedLog(), 1)
    let fail = true
    const flaky: SqlPort = {
      run: (sql, params) => {
        if (fail && sql.startsWith('CREATE TABLE agent_call ')) {
          fail = false
          return Promise.reject(new Error('disk I/O error'))
        }
        return port.run(sql, params)
      },
      all: (sql, params) => port.all(sql, params),
    }
    await expect(ledgerOn(flaky)).rejects.toThrow('disk I/O error')
    expect(await port.all("SELECT name FROM sqlite_schema WHERE name LIKE 'agent_%'")).toEqual([])
    const ledger = await ledgerOn(flaky)
    expect([ledger.userId, await port.all('PRAGMA user_version')]).toEqual([USER, [{ user_version: 1 }]])
    port.close()
  })

  it('forget leaves no bytes of a stored frame in the database file or the WAL', async () => {
    const path = tempFile()
    const port = nodeSqlPort(path, createSharedLog(), 1)
    const ledger = await ledgerOn(port)
    const marker = 'checkout-address-7f3a9c'
    await ledger.storeFrame(ledger.key(CHAT, 'tu_1'), STEP, { submissionId: uuid(1001), text: `{"type":"tool_result","page":"${marker}"}` }, NOW)
    const bytes = () => [path, `${path}-wal`].map((file) => (existsSync(file) ? readFileSync(file).includes(marker) : false))
    expect(bytes().some(Boolean)).toBe(true)
    await ledger.forget()
    expect(bytes()).toEqual([false, false])
    port.close()
  })

  it('open refuses user_version 2 with LedgerTooNew', async () => {
    const path = tempFile()
    const first = nodeSqlPort(path, createSharedLog(), 1)
    const ledger = await ledgerOn(first)
    await ledger.claim(ledger.key(CHAT, 'tu_1'), STEP, NOW)
    await first.run('PRAGMA user_version = 2')
    first.close()
    const second = nodeSqlPort(path, createSharedLog(), 2)
    await expect(ledgerOn(second, OTHER_USER)).rejects.toBeInstanceOf(LedgerTooNew)
    expect(await second.all('SELECT user_id FROM agent_executor')).toEqual([{ user_id: USER }])
    expect(await second.all('SELECT tool_use_id FROM agent_call')).toEqual([{ tool_use_id: 'tu_1' }])
    second.close()
  })

  it('open turns on foreign keys, WAL and synchronous FULL on each new connection', async () => {
    const path = tempFile()
    const first = nodeSqlPort(path, createSharedLog(), 1)
    await ledgerOn(first)
    first.close()
    const second = nodeSqlPort(path, createSharedLog(), 2)
    await second.run('PRAGMA foreign_keys = OFF')
    await second.run('PRAGMA synchronous = OFF')
    await ledgerOn(second)
    expect([
      ...(await second.all('PRAGMA foreign_keys')),
      ...(await second.all('PRAGMA journal_mode')),
      ...(await second.all('PRAGMA synchronous')),
    ]).toEqual([{ foreign_keys: 1 }, { journal_mode: 'wal' }, { synchronous: 2 }])
    second.close()
  })

  it('sqlite_version is 3.37 or later', async () => {
    const rows = await memory().all('SELECT sqlite_version() AS version')
    const version = String(rows[0]?.version ?? '')
    const [major = 0, minor = 0] = version.split('.').map(Number)
    expect(major * 1000 + minor).toBeGreaterThanOrEqual(3037)
  })

  it('the executor ID is created once per user and read on reopen', async () => {
    const path = tempFile()
    const first = nodeSqlPort(path, createSharedLog(), 1)
    const created = await openUserLedger(first, USER, () => 'AAAAAAAA-0000-4000-8000-00000000000A', NOW)
    first.close()
    const second = nodeSqlPort(path, createSharedLog(), 2)
    const reopened = await openUserLedger(second, USER, uuids(50), NOW + 1)
    expect(created.executorId).toBe('aaaaaaaa-0000-4000-8000-00000000000a')
    expect(reopened.executorId).toBe(created.executorId)
    second.close()
  })

  it('opening as another user deletes the first user and, by the cascade, the calls', async () => {
    const path = tempFile()
    const first = nodeSqlPort(path, createSharedLog(), 1)
    const ledger = await openUserLedger(first, USER, uuids(1), NOW)
    await ledger.claim(ledger.key(CHAT, 'tu_1'), STEP, NOW)
    await ledger.storeFrame(ledger.key(CHAT, 'tu_2'), STEP, frame(2), NOW)
    first.close()
    const second = nodeSqlPort(path, createSharedLog(), 2)
    await second.run('PRAGMA foreign_keys = OFF')
    const other = await openUserLedger(second, OTHER_USER, uuids(10), NOW)
    expect(other.executorId).toBe(uuid(10))
    expect([...other.chatsToOpen]).toEqual([])
    expect(other.owes(CHAT, NOW)).toBe(false)
    expect(await second.all('SELECT user_id, executor_id FROM agent_executor')).toEqual([{ user_id: OTHER_USER, executor_id: uuid(10) }])
    expect(await second.all('SELECT tool_use_id FROM agent_call')).toEqual([])
    second.close()
  })

  it('raw SQL that settles a frameless row with a Worker value fails the CHECK', async () => {
    const sql = memory()
    const ledger = await ledgerOn(sql)
    await ledger.claim(ledger.key(CHAT, 'tu_1'), STEP, NOW)
    await expect(sql.run("UPDATE agent_call SET settled = 'accepted', settled_at = ? WHERE tool_use_id = 'tu_1'", [NOW])).rejects.toThrow(/CHECK constraint failed/)
    expect((await ledger.find(ledger.key(CHAT, 'tu_1')))?.settled).toBeNull()
  })

  it('raw SQL that writes a frame without a submission fails the CHECK', async () => {
    const sql = memory()
    const ledger = await ledgerOn(sql)
    await ledger.claim(ledger.key(CHAT, 'tu_1'), STEP, NOW)
    await expect(sql.run("UPDATE agent_call SET frame_json = '{}' WHERE tool_use_id = 'tu_1'")).rejects.toThrow(/CHECK constraint failed/)
    expect((await ledger.find(ledger.key(CHAT, 'tu_1')))?.frame).toBeNull()
  })

  it('every ToolResultAck disposition and every Settlement value passes the CHECK', async () => {
    const sql = memory()
    const ledger = await ledgerOn(sql)
    const values = [...new Set([...AckDisposition.options, ...SETTLEMENTS])]
    expect(values).toEqual([...SETTLEMENTS])
    for (const [i, value] of values.entries()) {
      const key = ledger.key(CHAT, `tu_${i}`)
      await ledger.storeFrame(key, STEP, frame(i), NOW)
      expect(await ledger.settle(key, frame(i).submissionId, value, NOW)).toBe(true)
      expect((await ledger.find(key))?.settled).toBe(value)
    }
    const final = ledger.key(CHAT, 'tu_final')
    await ledger.claim(final, STEP, NOW)
    expect(await ledger.closeFinal(final, NOW)).toBe(true)
    expect((await ledger.find(final))?.settled).toBe('task_final')
  })

  it('a settlement value that a later contract adds passes the CHECK, so a new value needs no table rebuild', async () => {
    const sql = memory()
    const ledger = await ledgerOn(sql)
    await ledger.storeFrame(ledger.key(CHAT, 'tu_new'), STEP, frame(1), NOW)
    expect(await sql.run("UPDATE agent_call SET settled = 'a_later_disposition', settled_at = 1 WHERE tool_use_id = 'tu_new'")).toEqual({ changes: 1 })
  })
})

describe('the call ledger statements (N21-D12, N21-D13, N21-D14)', () => {
  it('claim twice gives claimed, then the record', async () => {
    const ledger = await ledgerOn(memory())
    const key = ledger.key(CHAT, 'tu_1')
    expect(await ledger.claim(key, STEP, NOW)).toBe('claimed')
    const second = await ledger.claim(key, OTHER_STEP, NOW + 5)
    expect(second).toEqual({ key, taskId: TASK, callJson: STEP.callJson, frame: null, settled: null, conflictJson: null })
  })

  it('storeFrame on a receipt row writes the frame', async () => {
    const sql = memory()
    const ledger = await ledgerOn(sql)
    const key = ledger.key(CHAT, 'tu_1')
    await ledger.claim(key, STEP, NOW)
    await ledger.storeFrame(key, STEP, frame(1), NOW + 9)
    expect(await ledger.find(key)).toEqual({ key, taskId: TASK, callJson: STEP.callJson, frame: frame(1), settled: null, conflictJson: null })
    expect((await row(sql, key))?.received_at).toBe(NOW)
  })

  it('storeFrame with no row inserts the receipt and the frame in one statement', async () => {
    const path = tempFile()
    const first = nodeSqlPort(path, createSharedLog(), 1)
    const ledger = await ledgerOn(first)
    const key = ledger.key(CHAT, 'tu_start')
    first.killAfterWrites(1)
    await expect(ledger.storeFrame(key, START, frame(1), NOW + 3)).rejects.toThrow('killed')
    const second = nodeSqlPort(path, createSharedLog(), 2)
    const reopened = await ledgerOn(second)
    expect(await reopened.find(reopened.key(CHAT, 'tu_start'))).toEqual({
      key: reopened.key(CHAT, 'tu_start'),
      taskId: TASK,
      callJson: START.callJson,
      frame: frame(1),
      settled: null,
      conflictJson: null,
    })
    expect((await row(second, key))?.received_at).toBe(NOW + 3)
    second.close()
  })

  it('a second storeFrame throws LedgerRefused and keeps the first frame', async () => {
    const ledger = await ledgerOn(memory())
    const key = ledger.key(CHAT, 'tu_1')
    await ledger.claim(key, STEP, NOW)
    await ledger.storeFrame(key, STEP, frame(1), NOW)
    await expect(ledger.storeFrame(key, STEP, frame(2), NOW)).rejects.toBeInstanceOf(LedgerRefused)
    expect((await ledger.find(key))?.frame).toEqual(frame(1))
  })

  it('storeFrame with another task_id throws LedgerRefused', async () => {
    const ledger = await ledgerOn(memory())
    const key = ledger.key(CHAT, 'tu_1')
    await ledger.claim(key, STEP, NOW)
    await expect(ledger.storeFrame(key, { ...STEP, taskId: OTHER_TASK }, frame(1), NOW)).rejects.toBeInstanceOf(LedgerRefused)
    expect(await ledger.find(key)).toMatchObject({ taskId: TASK, frame: null })
    expect(ledger.owes(CHAT, NOW)).toBe(false)
  })

  it('storeFrame with another call_json throws, unless it equals conflict_json', async () => {
    const ledger = await ledgerOn(memory())
    const key = ledger.key(CHAT, 'tu_1')
    await ledger.claim(key, STEP, NOW)
    await expect(ledger.storeFrame(key, OTHER_STEP, frame(1), NOW)).rejects.toBeInstanceOf(LedgerRefused)
    expect((await ledger.find(key))?.frame).toBeNull()
    await ledger.recordConflict(key, OTHER_STEP.callJson)
    await expect(ledger.storeFrame(key, THIRD_STEP, frame(1), NOW)).rejects.toBeInstanceOf(LedgerRefused)
    await ledger.storeFrame(key, OTHER_STEP, frame(2), NOW)
    expect(await ledger.find(key)).toMatchObject({ callJson: STEP.callJson, conflictJson: OTHER_STEP.callJson, frame: frame(2) })
  })

  it('storeFrame on a task_final row throws LedgerRefused', async () => {
    const ledger = await ledgerOn(memory())
    const key = ledger.key(CHAT, 'tu_1')
    await ledger.claim(key, STEP, NOW)
    await ledger.closeFinal(key, NOW)
    await expect(ledger.storeFrame(key, STEP, frame(1), NOW)).rejects.toBeInstanceOf(LedgerRefused)
    expect(await ledger.find(key)).toMatchObject({ frame: null, settled: 'task_final' })
    expect(ledger.owes(CHAT, NOW)).toBe(false)
  })

  it('settle needs the stored submission_id and works once', async () => {
    const sql = memory()
    const ledger = await ledgerOn(sql)
    const key = ledger.key(CHAT, 'tu_1')
    await ledger.storeFrame(key, STEP, frame(1), NOW)
    expect(await ledger.settle(key, frame(2).submissionId, 'accepted', NOW + 1)).toBe(false)
    expect((await ledger.find(key))?.settled).toBeNull()
    expect(await ledger.settle(key, frame(1).submissionId, 'accepted', NOW + 2)).toBe(true)
    expect(await ledger.settle(key, frame(1).submissionId, 'duplicate', NOW + 3)).toBe(false)
    expect((await ledger.find(key))?.settled).toBe('accepted')
    expect((await row(sql, key))?.settled_at).toBe(NOW + 2)
  })

  it('settle returns false for a repeat and leaves owes true only while unsettled', async () => {
    const path = tempFile()
    const first = nodeSqlPort(path, createSharedLog(), 1)
    const ledger = await ledgerOn(first)
    const key = ledger.key(CHAT, 'tu_1')
    await ledger.claim(key, STEP, NOW)
    expect(ledger.owes(CHAT, NOW)).toBe(false)
    await ledger.storeFrame(key, STEP, frame(1), NOW)
    expect([ledger.owes(CHAT, NOW), ledger.owes(OTHER_CHAT, NOW)]).toEqual([true, false])
    expect(await ledger.settle(key, frame(9).submissionId, 'accepted', NOW)).toBe(false)
    expect(ledger.owes(CHAT, NOW)).toBe(true)
    first.close()
    const second = nodeSqlPort(path, createSharedLog(), 2)
    const reopened = await ledgerOn(second)
    expect(reopened.owes(CHAT, NOW)).toBe(true)
    expect(await reopened.settle(reopened.key(CHAT, 'tu_1'), frame(1).submissionId, 'accepted', NOW)).toBe(true)
    expect(reopened.owes(CHAT, NOW)).toBe(false)
    expect(await reopened.settle(reopened.key(CHAT, 'tu_1'), frame(1).submissionId, 'accepted', NOW)).toBe(false)
    expect(reopened.owes(CHAT, NOW)).toBe(false)
    second.close()
  })

  it('owes stays true while a second frame of the chat is unsettled', async () => {
    const ledger = await ledgerOn(memory())
    await ledger.storeFrame(ledger.key(CHAT, 'tu_1'), STEP, frame(1), NOW)
    await ledger.storeFrame(ledger.key(CHAT, 'tu_2'), STEP, frame(2), NOW)
    expect(await ledger.settle(ledger.key(CHAT, 'tu_1'), frame(1).submissionId, 'accepted', NOW)).toBe(true)
    expect(ledger.owes(CHAT, NOW)).toBe(true)
    expect(await ledger.settle(ledger.key(CHAT, 'tu_2'), frame(2).submissionId, 'accepted', NOW)).toBe(true)
    expect(ledger.owes(CHAT, NOW)).toBe(false)
  })

  it('owesCall is true only for a key whose stored frame has no settlement', async () => {
    const ledger = await ledgerOn(memory())
    await ledger.claim(ledger.key(CHAT, 'tu_receipt'), STEP, NOW)
    await ledger.storeFrame(ledger.key(CHAT, 'tu_1'), STEP, frame(1), NOW)
    await ledger.storeFrame(ledger.key(CHAT, 'tu_2'), STEP, frame(2), NOW)
    await ledger.settle(ledger.key(CHAT, 'tu_2'), frame(2).submissionId, 'accepted', NOW)
    expect(['tu_receipt', 'tu_1', 'tu_2'].map((id) => ledger.owesCall(ledger.key(CHAT, id)))).toEqual([false, true, false])
  })

  it('closeFinal settles only a receipt-only row', async () => {
    const sql = memory()
    const ledger = await ledgerOn(sql)
    const bare = ledger.key(CHAT, 'tu_1')
    const sent = ledger.key(CHAT, 'tu_2')
    await ledger.claim(bare, STEP, NOW)
    await ledger.storeFrame(sent, STEP, frame(2), NOW)
    expect(await ledger.closeFinal(sent, NOW + 1)).toBe(false)
    expect((await ledger.find(sent))?.settled).toBeNull()
    expect(ledger.owes(CHAT, NOW)).toBe(true)
    expect(await ledger.closeFinal(bare, NOW + 2)).toBe(true)
    expect(await ledger.closeFinal(bare, NOW + 3)).toBe(false)
    expect((await ledger.find(bare))?.settled).toBe('task_final')
    expect((await row(sql, bare))?.settled_at).toBe(NOW + 2)
    expect(await ledger.closeFinal(ledger.key(CHAT, 'tu_missing'), NOW)).toBe(false)
  })

  it('recordConflict writes once and only for another input', async () => {
    const ledger = await ledgerOn(memory())
    const key = ledger.key(CHAT, 'tu_1')
    await ledger.claim(key, STEP, NOW)
    await ledger.recordConflict(key, STEP.callJson)
    expect((await ledger.find(key))?.conflictJson).toBeNull()
    await ledger.recordConflict(key, OTHER_STEP.callJson)
    await ledger.recordConflict(key, THIRD_STEP.callJson)
    expect((await ledger.find(key))?.conflictJson).toBe(OTHER_STEP.callJson)
  })

  it('the prune deletes settled rows older than 7 days and unsettled rows received more than 7 days ago, so a row that cannot settle does not live forever', async () => {
    const path = tempFile()
    const first = nodeSqlPort(path, createSharedLog(), 1)
    const old = NOW - 30 * DAY_MS
    const edge = NOW - LOCAL_RECORD_RETENTION_MS
    const ledger = await ledgerOn(first, USER, old)
    await ledger.storeFrame(ledger.key(CHAT, 'tu_old_settled'), STEP, frame(1), old)
    await ledger.settle(ledger.key(CHAT, 'tu_old_settled'), frame(1).submissionId, 'accepted', edge - 1)
    await ledger.storeFrame(ledger.key(CHAT, 'tu_edge_settled'), STEP, frame(2), old)
    await ledger.settle(ledger.key(CHAT, 'tu_edge_settled'), frame(2).submissionId, 'accepted', edge)
    await ledger.storeFrame(ledger.key(CHAT, 'tu_old_owed'), STEP, frame(3), edge - 1)
    await ledger.claim(ledger.key(CHAT, 'tu_old_receipt'), STEP, edge - 1)
    await ledger.storeFrame(ledger.key(CHAT, 'tu_edge_owed'), STEP, frame(4), edge)
    await ledger.claim(ledger.key(CHAT, 'tu_edge_receipt'), STEP, edge)
    first.close()
    const second = nodeSqlPort(path, createSharedLog(), 2)
    await ledgerOn(second)
    expect(await second.all('SELECT tool_use_id FROM agent_call ORDER BY tool_use_id')).toEqual([
      { tool_use_id: 'tu_edge_owed' },
      { tool_use_id: 'tu_edge_receipt' },
      { tool_use_id: 'tu_edge_settled' },
    ])
    second.close()
  })

  it('the prune deletes a task_final row older than 7 days', async () => {
    const path = tempFile()
    const first = nodeSqlPort(path, createSharedLog(), 1)
    const old = NOW - 30 * DAY_MS
    const ledger = await ledgerOn(first, USER, old)
    await ledger.claim(ledger.key(CHAT, 'tu_final_old'), STEP, old)
    await ledger.closeFinal(ledger.key(CHAT, 'tu_final_old'), NOW - 8 * DAY_MS)
    await ledger.claim(ledger.key(CHAT, 'tu_final_new'), STEP, old)
    await ledger.closeFinal(ledger.key(CHAT, 'tu_final_new'), NOW - 6 * DAY_MS)
    first.close()
    const second = nodeSqlPort(path, createSharedLog(), 2)
    await ledgerOn(second)
    expect(await second.all('SELECT tool_use_id FROM agent_call')).toEqual([{ tool_use_id: 'tu_final_new' }])
    second.close()
  })

  it('forget deletes the executor row and every call row of the user', async () => {
    const sql = memory()
    await sql.run('PRAGMA foreign_keys = OFF')
    const ledger = await ledgerOn(sql)
    await ledger.claim(ledger.key(CHAT, 'tu_1'), STEP, NOW)
    await ledger.storeFrame(ledger.key(OTHER_CHAT, 'tu_2'), STEP, frame(2), NOW)
    await ledger.forget()
    expect(await sql.all('SELECT user_id FROM agent_executor')).toEqual([])
    expect(await sql.all('SELECT tool_use_id FROM agent_call')).toEqual([])
    await expect(ledger.claim(ledger.key(CHAT, 'tu_3'), STEP, NOW)).rejects.toThrow(/FOREIGN KEY constraint failed/)
  })

  it('chatsToOpen lists only chats with a row newer than 2 hours, so an old owed row does not reopen its chat at each launch', async () => {
    const path = tempFile()
    const first = nodeSqlPort(path, createSharedLog(), 1)
    const ledger = await ledgerOn(first, USER, NOW - DAY_MS)
    await ledger.claim(ledger.key('chat-old-receipt', 'tu_1'), STEP, NOW - DAY_MS)
    await ledger.storeFrame(ledger.key('chat-old-frame', 'tu_1'), STEP, frame(1), NOW - RECENT_CHAT_MS)
    await ledger.claim(ledger.key('chat-new-receipt', 'tu_1'), STEP, NOW - RECENT_CHAT_MS + 1)
    await ledger.storeFrame(ledger.key('chat-recent', 'tu_1'), STEP, frame(2), NOW - RECENT_CHAT_MS + 1)
    await ledger.settle(ledger.key('chat-recent', 'tu_1'), frame(2).submissionId, 'accepted', NOW - RECENT_CHAT_MS + 2)
    await ledger.storeFrame(ledger.key('chat-stale', 'tu_1'), STEP, frame(3), NOW - RECENT_CHAT_MS - 1)
    await ledger.settle(ledger.key('chat-stale', 'tu_1'), frame(3).submissionId, 'accepted', NOW - RECENT_CHAT_MS)
    await ledger.claim(ledger.key('chat-stale-final', 'tu_1'), STEP, NOW - DAY_MS)
    await ledger.closeFinal(ledger.key('chat-stale-final', 'tu_1'), NOW - DAY_MS)
    first.close()
    const second = nodeSqlPort(path, createSharedLog(), 2)
    const reopened = await ledgerOn(second)
    expect([...reopened.chatsToOpen].sort()).toEqual([
      ['chat-new-receipt', NOW - RECENT_CHAT_MS + 1],
      ['chat-recent', NOW - RECENT_CHAT_MS + 1],
    ])
    second.close()
  })

  it('owes turns false 2 hours after the receipt of the owed row, so a frame that cannot settle does not hold its chat forever', async () => {
    const path = tempFile()
    const first = nodeSqlPort(path, createSharedLog(), 1)
    const ledger = await ledgerOn(first, USER, NOW)
    await ledger.storeFrame(ledger.key(CHAT, 'tu_1'), STEP, frame(1), NOW)
    await ledger.claim(ledger.key(OTHER_CHAT, 'tu_2'), STEP, NOW)
    await ledger.storeFrame(ledger.key(OTHER_CHAT, 'tu_2'), STEP, frame(2), NOW + 60_000)
    const ages = (opened: UserLedger) => [opened.owes(CHAT, NOW + RECENT_CHAT_MS - 1), opened.owes(CHAT, NOW + RECENT_CHAT_MS), opened.owes(OTHER_CHAT, NOW + RECENT_CHAT_MS - 1), opened.owes(OTHER_CHAT, NOW + RECENT_CHAT_MS)]
    expect(ages(ledger)).toEqual([true, false, true, false])
    first.close()
    const second = nodeSqlPort(path, createSharedLog(), 2)
    expect(ages(await ledgerOn(second, USER, NOW + 1))).toEqual([true, false, true, false])
    second.close()
  })

  it('open(chat) returns only unsettled rows of that chat and user', async () => {
    const sql = memory()
    const ledger = await ledgerOn(sql)
    await ledger.claim(ledger.key(CHAT, 'tu_receipt'), STEP, NOW)
    await ledger.storeFrame(ledger.key(CHAT, 'tu_owed'), STEP, frame(1), NOW)
    await ledger.storeFrame(ledger.key(CHAT, 'tu_settled'), STEP, frame(2), NOW)
    await ledger.settle(ledger.key(CHAT, 'tu_settled'), frame(2).submissionId, 'accepted', NOW)
    await ledger.claim(ledger.key(CHAT, 'tu_final'), STEP, NOW)
    await ledger.closeFinal(ledger.key(CHAT, 'tu_final'), NOW)
    await ledger.claim(ledger.key(OTHER_CHAT, 'tu_elsewhere'), STEP, NOW)
    await sql.run('INSERT INTO agent_executor (user_id, executor_id, created_at) VALUES (?, ?, ?)', [OTHER_USER, uuid(77), NOW])
    await sql.run('INSERT INTO agent_call (user_id, chat_id, tool_use_id, task_id, call_json, received_at) VALUES (?, ?, ?, ?, ?, ?)', [OTHER_USER, CHAT, 'tu_foreign', TASK, STEP.callJson, NOW])
    const open = await ledger.open(CHAT)
    expect(open.map((record) => record.key.toolUseId).sort()).toEqual(['tu_owed', 'tu_receipt'])
    expect(open.find((record) => record.key.toolUseId === 'tu_owed')).toEqual({
      key: ledger.key(CHAT, 'tu_owed'),
      taskId: TASK,
      callJson: STEP.callJson,
      frame: frame(1),
      settled: null,
      conflictJson: null,
    })
  })

  it('a row that does not parse makes open throw', async () => {
    const sql = memory()
    const ledger = await ledgerOn(sql)
    await ledger.claim(ledger.key(CHAT, 'tu_1'), STEP, NOW)
    await sql.run('PRAGMA ignore_check_constraints = ON')
    await sql.run("UPDATE agent_call SET frame_json = '{}' WHERE tool_use_id = 'tu_1'")
    await expect(ledger.open(CHAT)).rejects.toBeInstanceOf(LedgerCorrupt)
    await expect(ledger.find(ledger.key(CHAT, 'tu_1'))).rejects.toBeInstanceOf(LedgerCorrupt)
    await sql.run("UPDATE agent_call SET frame_json = NULL, settled = 'bogus', settled_at = 1 WHERE tool_use_id = 'tu_1'")
    await expect(ledger.find(ledger.key(CHAT, 'tu_1'))).rejects.toBeInstanceOf(LedgerCorrupt)
  })

  it('an executor row that does not parse makes openUserLedger throw', async () => {
    const sql = memory()
    await ledgerOn(sql)
    await sql.run("UPDATE agent_executor SET executor_id = 'not-a-uuid'")
    await expect(ledgerOn(sql)).rejects.toBeInstanceOf(LedgerCorrupt)
  })

  it('an SQL error from the port propagates out of each method', async () => {
    const sql = memory()
    const ledger = await ledgerOn(sql)
    const owed = ledger.key(CHAT, 'tu_owed')
    await ledger.storeFrame(owed, STEP, frame(1), NOW)
    sql.killAfterWrites(0)
    const key = ledger.key(OTHER_CHAT, 'tu_1')
    await expect(ledger.find(key)).rejects.toThrow('killed')
    await expect(ledger.open(CHAT)).rejects.toThrow('killed')
    await expect(ledger.claim(key, STEP, NOW)).rejects.toThrow('killed')
    await expect(ledger.storeFrame(key, STEP, frame(2), NOW)).rejects.toThrow('killed')
    await expect(ledger.settle(owed, frame(1).submissionId, 'accepted', NOW)).rejects.toThrow('killed')
    await expect(ledger.closeFinal(key, NOW)).rejects.toThrow('killed')
    await expect(ledger.recordConflict(key, OTHER_STEP.callJson)).rejects.toThrow('killed')
    await expect(ledger.forget()).rejects.toThrow('killed')
    expect([ledger.owes(CHAT, NOW), ledger.owes(OTHER_CHAT, NOW)]).toEqual([true, false])
    const dead = memory()
    dead.killAfterWrites(0)
    await expect(ledgerOn(dead)).rejects.toThrow('killed')
  })
})
