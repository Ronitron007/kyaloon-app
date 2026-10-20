import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite'
import type { SqlPort } from './sql'

function noop(): void {}

export function expoSqlPort(databaseName: string): SqlPort {
  let database: Promise<SQLiteDatabase> | null = null
  let tail: Promise<unknown> = Promise.resolve()
  const open = (): Promise<SQLiteDatabase> => {
    const opening = database ?? openDatabaseAsync(databaseName)
    database = opening
    opening.catch(() => {
      if (database === opening) database = null
    })
    return opening
  }
  const serial = <T>(work: (db: SQLiteDatabase) => Promise<T>): Promise<T> => {
    const result = tail.then(async () => work(await open()))
    tail = result.then(noop, noop)
    return result
  }
  return {
    run: (sql, params = []) => serial(async (db) => ({ changes: (await db.runAsync(sql, [...params])).changes })),
    all: (sql, params = []) => serial((db) => db.getAllAsync<Record<string, unknown>>(sql, [...params])),
  }
}
