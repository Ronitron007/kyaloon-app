import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite'
import type { SqlPort } from './sql'

export function expoSqlPort(databaseName: string): SqlPort {
  let database: Promise<SQLiteDatabase> | null = null
  const open = (): Promise<SQLiteDatabase> => {
    const opening = database ?? openDatabaseAsync(databaseName)
    database = opening
    opening.catch(() => {
      if (database === opening) database = null
    })
    return opening
  }
  return {
    run: async (sql, params = []) => {
      const result = await (await open()).runAsync(sql, [...params])
      return { changes: result.changes }
    },
    all: async (sql, params = []) => (await open()).getAllAsync<Record<string, unknown>>(sql, [...params]),
  }
}
