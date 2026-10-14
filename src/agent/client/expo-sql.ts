import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite'
import type { SqlPort } from './sql'

export function expoSqlPort(databaseName: string): SqlPort {
  let database: Promise<SQLiteDatabase> | null = null
  const open = (): Promise<SQLiteDatabase> => {
    database ??= openDatabaseAsync(databaseName)
    return database
  }
  return {
    run: async (sql, params = []) => {
      const result = await (await open()).runAsync(sql, [...params])
      return { changes: result.changes }
    },
    all: async (sql, params = []) => (await open()).getAllAsync<Record<string, unknown>>(sql, [...params]),
  }
}
