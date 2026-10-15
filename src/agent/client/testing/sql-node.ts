import { DatabaseSync } from 'node:sqlite'
import type { SqlPort, SqlValue } from '../sql'
import type { SharedLog } from './log'

export interface NodeSqlPort extends SqlPort {
  killAfterWrites(count: number): void
  readonly writes: number
  close(): void
}

export function nodeSqlPort(path: string, log: SharedLog, process: number): NodeSqlPort {
  let db: DatabaseSync | null = new DatabaseSync(path)
  let gone = 'closed'
  let writes = 0
  let killAt: number | null = null

  const handle = (): DatabaseSync => {
    if (db === null) throw new Error(gone)
    return db
  }
  const shut = (reason: string) => {
    if (db === null) return
    gone = reason
    db.close()
    db = null
  }

  return {
    get writes() {
      return writes
    },
    async run(sql: string, params: readonly SqlValue[] = []) {
      const result = handle().prepare(sql).run(...params)
      writes += 1
      log.push({ kind: 'sql', process, sql, params: [...params] })
      if (killAt !== null && writes >= killAt) shut('killed')
      return { changes: Number(result.changes) }
    },
    async all(sql: string, params: readonly SqlValue[] = []) {
      return handle().prepare(sql).all(...params)
    },
    killAfterWrites(count: number) {
      killAt = writes + count
      if (count <= 0) shut('killed')
    },
    close() {
      shut('closed')
    },
  }
}
