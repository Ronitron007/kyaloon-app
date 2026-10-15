import { AckDisposition, LOCAL_RECORD_RETENTION_MS, Uuid, normalizeUuid, type ToolResultAck } from '../agent-contracts'
import type { SqlPort } from './sql'

const SCHEMA_VERSION = 1

const MIGRATION_1: readonly string[] = [
  `CREATE TABLE agent_executor (
     user_id TEXT PRIMARY KEY NOT NULL,
     executor_id TEXT NOT NULL UNIQUE,
     created_at INTEGER NOT NULL
   ) STRICT`,
  `CREATE TABLE agent_call (
     user_id TEXT NOT NULL REFERENCES agent_executor (user_id) ON DELETE CASCADE,
     chat_id TEXT NOT NULL,
     tool_use_id TEXT NOT NULL,
     task_id TEXT NOT NULL,
     call_json TEXT NOT NULL,
     received_at INTEGER NOT NULL,
     frame_json TEXT,
     submission_id TEXT,
     settled TEXT,
     settled_at INTEGER,
     conflict_json TEXT,
     PRIMARY KEY (user_id, chat_id, tool_use_id),
     CHECK ((frame_json IS NULL) = (submission_id IS NULL)),
     CHECK ((settled IS NULL) = (settled_at IS NULL)),
     CHECK (settled IS NULL OR (settled = 'task_final') = (frame_json IS NULL))
   ) STRICT, WITHOUT ROWID`,
]

const callKeyBrand: unique symbol = Symbol('CallKey')

export interface CallKey {
  readonly userId: string
  readonly chatId: string
  readonly toolUseId: string
  readonly [callKeyBrand]: true
}

export type Settlement = ToolResultAck['disposition'] | 'result_conflict' | 'turn_conflict' | 'unknown_call' | 'executor_mismatch'

export const SETTLEMENTS = [...AckDisposition.options, 'result_conflict', 'turn_conflict', 'unknown_call', 'executor_mismatch'] as const satisfies readonly Settlement[]

export interface StoredFrame {
  readonly submissionId: string
  readonly text: string
}

export interface CallRecord {
  readonly key: CallKey
  readonly taskId: string
  readonly callJson: string
  readonly frame: StoredFrame | null
  readonly settled: Settlement | 'task_final' | null
  readonly conflictJson: string | null
}

export interface Receipt {
  readonly taskId: string
  readonly callJson: string
}

export class LedgerTooNew extends Error {}
export class LedgerRefused extends Error {}
export class LedgerCorrupt extends Error {}

export interface UserLedger {
  readonly userId: string
  readonly executorId: string
  readonly chatsToOpen: ReadonlyMap<string, number>
  key(chatId: string, toolUseId: string): CallKey
  find(key: CallKey): Promise<CallRecord | null>
  open(chatId: string): Promise<readonly CallRecord[]>
  claim(key: CallKey, receipt: Receipt, now: number): Promise<'claimed' | CallRecord>
  storeFrame(key: CallKey, receipt: Receipt, frame: StoredFrame, now: number): Promise<void>
  settle(key: CallKey, submissionId: string, settlement: Settlement, now: number): Promise<boolean>
  closeFinal(key: CallKey, now: number): Promise<boolean>
  recordConflict(key: CallKey, callJson: string): Promise<void>
  owes(chatId: string, now: number): boolean
  owesCall(key: CallKey): boolean
  forget(): Promise<void>
}

export const RECENT_CHAT_MS = 2 * 60 * 60 * 1000

const SETTLED_VALUES = [...SETTLEMENTS, 'task_final'] as const

const KEY_WHERE = 'user_id = ? AND chat_id = ? AND tool_use_id = ?'

const RECORD_COLUMNS = 'chat_id, tool_use_id, task_id, call_json, frame_json, submission_id, settled, conflict_json'

const CLAIM = `INSERT INTO agent_call (user_id, chat_id, tool_use_id, task_id, call_json, received_at)
VALUES (?, ?, ?, ?, ?, ?)
ON CONFLICT DO NOTHING`

const STORE = `INSERT INTO agent_call (user_id, chat_id, tool_use_id, task_id, call_json, received_at, frame_json, submission_id)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (user_id, chat_id, tool_use_id) DO UPDATE SET
  frame_json = excluded.frame_json,
  submission_id = excluded.submission_id
WHERE agent_call.frame_json IS NULL
  AND agent_call.settled IS NULL
  AND agent_call.task_id = excluded.task_id
  AND (agent_call.call_json = excluded.call_json OR agent_call.conflict_json = excluded.call_json)`

type Row = Readonly<Record<string, unknown>>

function text(row: Row, column: string): string {
  const value = row[column]
  if (typeof value !== 'string') throw new LedgerCorrupt(`agent ledger column ${column} is not text`)
  return value
}

function integer(row: Row, column: string): number {
  const value = row[column]
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new LedgerCorrupt(`agent ledger column ${column} is not an integer`)
  return value
}

function optionalText(row: Row, column: string): string | null {
  return row[column] === null ? null : text(row, column)
}

function settledOf(row: Row): CallRecord['settled'] {
  const value = optionalText(row, 'settled')
  if (value === null) return null
  const settled = SETTLED_VALUES.find((candidate) => candidate === value)
  if (settled === undefined) throw new LedgerCorrupt(`agent ledger settlement ${value} is unknown`)
  return settled
}

function frameOf(row: Row): StoredFrame | null {
  const frameText = optionalText(row, 'frame_json')
  const submissionId = optionalText(row, 'submission_id')
  if (frameText === null && submissionId === null) return null
  if (frameText === null || submissionId === null) throw new LedgerCorrupt('agent ledger frame and submission disagree')
  return { submissionId, text: frameText }
}

function keyParams(key: CallKey): string[] {
  return [key.userId, key.chatId, key.toolUseId]
}

export async function openUserLedger(sql: SqlPort, userId: string, newId: () => string, now: number): Promise<UserLedger> {
  await sql.run('PRAGMA foreign_keys = ON')
  await sql.run('PRAGMA journal_mode = WAL')
  await sql.run('PRAGMA synchronous = FULL')
  await sql.run('PRAGMA secure_delete = ON')
  const [versionRow] = await sql.all('PRAGMA user_version')
  const version = versionRow?.user_version
  if (typeof version !== 'number') throw new LedgerCorrupt('agent ledger user_version is not a number')
  if (version > SCHEMA_VERSION) throw new LedgerTooNew(`agent ledger version ${version} is newer than ${SCHEMA_VERSION}`)
  if (version < SCHEMA_VERSION) {
    await sql.run('BEGIN')
    try {
      for (const statement of MIGRATION_1) await sql.run(statement)
      await sql.run(`PRAGMA user_version = ${SCHEMA_VERSION}`)
      await sql.run('COMMIT')
    } catch (error) {
      await sql.run('ROLLBACK').catch(() => undefined)
      throw error
    }
  }
  await sql.run('DELETE FROM agent_executor WHERE user_id <> ?', [userId])
  const retained = now - LOCAL_RECORD_RETENTION_MS
  await sql.run('DELETE FROM agent_call WHERE user_id = ? AND (settled_at < ? OR (settled IS NULL AND received_at < ?))', [userId, retained, retained])
  await sql.run('INSERT INTO agent_executor (user_id, executor_id, created_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO NOTHING', [userId, normalizeUuid(newId()), now])
  const [executorRow] = await sql.all('SELECT executor_id FROM agent_executor WHERE user_id = ?', [userId])
  const executor = Uuid.safeParse(executorRow?.executor_id)
  if (!executor.success) throw new LedgerCorrupt('agent ledger executor ID is not a UUID')
  const executorId = executor.data
  const chatRows = await sql.all(
    'SELECT chat_id, MAX(received_at) AS received_at FROM agent_call WHERE user_id = ? AND received_at > ? GROUP BY chat_id ORDER BY chat_id',
    [userId, now - RECENT_CHAT_MS],
  )
  const chatsToOpen = new Map(chatRows.map((row) => [text(row, 'chat_id'), integer(row, 'received_at')] as const))
  const owedRows = await sql.all('SELECT chat_id, tool_use_id, received_at FROM agent_call WHERE user_id = ? AND frame_json IS NOT NULL AND settled IS NULL', [userId])
  const owed = new Map<string, Map<string, number>>()
  const owe = (chatId: string, toolUseId: string, receivedAt: number): void => {
    owed.set(chatId, (owed.get(chatId) ?? new Map<string, number>()).set(toolUseId, receivedAt))
  }
  for (const row of owedRows) owe(text(row, 'chat_id'), text(row, 'tool_use_id'), integer(row, 'received_at'))

  const key = (chatId: string, toolUseId: string): CallKey => ({ userId, chatId, toolUseId, [callKeyBrand]: true })

  const recordOf = (row: Row): CallRecord => ({
    key: key(text(row, 'chat_id'), text(row, 'tool_use_id')),
    taskId: text(row, 'task_id'),
    callJson: text(row, 'call_json'),
    frame: frameOf(row),
    settled: settledOf(row),
    conflictJson: optionalText(row, 'conflict_json'),
  })

  const find = async (callKey: CallKey): Promise<CallRecord | null> => {
    const [row] = await sql.all(`SELECT ${RECORD_COLUMNS} FROM agent_call WHERE ${KEY_WHERE}`, keyParams(callKey))
    return row === undefined ? null : recordOf(row)
  }

  return {
    userId,
    executorId,
    chatsToOpen,
    key,
    find,
    async open(chatId) {
      const rows = await sql.all(
        `SELECT ${RECORD_COLUMNS} FROM agent_call WHERE user_id = ? AND chat_id = ? AND settled IS NULL ORDER BY received_at, tool_use_id`,
        [userId, chatId],
      )
      return rows.map(recordOf)
    },
    async claim(callKey, receipt, at) {
      const { changes } = await sql.run(CLAIM, [...keyParams(callKey), receipt.taskId, receipt.callJson, at])
      if (changes === 1) return 'claimed'
      const record = await find(callKey)
      if (record === null) throw new LedgerRefused('agent ledger claim changed no row and found no row')
      return record
    },
    async storeFrame(callKey, receipt, frame, at) {
      const { changes } = await sql.run(STORE, [...keyParams(callKey), receipt.taskId, receipt.callJson, at, frame.text, frame.submissionId])
      if (changes === 0) throw new LedgerRefused('agent ledger refused the frame')
      const [row] = await sql.all(`SELECT received_at FROM agent_call WHERE ${KEY_WHERE}`, keyParams(callKey))
      if (row === undefined) throw new LedgerRefused('agent ledger lost the stored frame')
      owe(callKey.chatId, callKey.toolUseId, integer(row, 'received_at'))
    },
    async settle(callKey, submissionId, settlement, at) {
      const { changes } = await sql.run(
        `UPDATE agent_call SET settled = ?, settled_at = ? WHERE ${KEY_WHERE} AND submission_id = ? AND settled IS NULL`,
        [settlement, at, ...keyParams(callKey), submissionId],
      )
      if (changes === 0) return false
      owed.get(callKey.chatId)?.delete(callKey.toolUseId)
      return true
    },
    async closeFinal(callKey, at) {
      const { changes } = await sql.run(
        `UPDATE agent_call SET settled = 'task_final', settled_at = ? WHERE ${KEY_WHERE} AND frame_json IS NULL AND settled IS NULL`,
        [at, ...keyParams(callKey)],
      )
      return changes === 1
    },
    async recordConflict(callKey, callJson) {
      await sql.run(`UPDATE agent_call SET conflict_json = ? WHERE ${KEY_WHERE} AND conflict_json IS NULL AND call_json <> ?`, [
        callJson,
        ...keyParams(callKey),
        callJson,
      ])
    },
    owes(chatId, at) {
      return [...(owed.get(chatId)?.values() ?? [])].some((receivedAt) => receivedAt > at - RECENT_CHAT_MS)
    },
    owesCall(callKey) {
      return owed.get(callKey.chatId)?.has(callKey.toolUseId) === true
    },
    async forget() {
      await sql.run('DELETE FROM agent_executor WHERE user_id = ?', [userId])
      await sql.run('PRAGMA wal_checkpoint(TRUNCATE)')
    },
  }
}
