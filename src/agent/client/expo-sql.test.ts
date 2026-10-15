import { describe, expect, it, vi } from 'vitest'
import { expoSqlPort } from './expo-sql'

const opens = vi.hoisted(() => ({ calls: new Array<string>(), fail: true }))

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: async (name: string) => {
    opens.calls.push(name)
    if (opens.fail) {
      opens.fail = false
      throw new Error('the database is locked')
    }
    return {
      runAsync: async () => ({ changes: 1, lastInsertRowId: 0 }),
      getAllAsync: async () => [{ user_version: 1 }],
    }
  },
}))

describe('expoSqlPort', () => {
  it('a rejected openDatabaseAsync is not cached, so the next call opens the database again', async () => {
    const port = expoSqlPort('kyaloon-agent.db')
    await expect(port.run('PRAGMA foreign_keys = ON')).rejects.toThrow('the database is locked')
    expect(await port.run('PRAGMA foreign_keys = ON')).toEqual({ changes: 1 })
    expect(await port.all('PRAGMA user_version')).toEqual([{ user_version: 1 }])
    expect(opens.calls).toEqual(['kyaloon-agent.db', 'kyaloon-agent.db'])
  })
})
