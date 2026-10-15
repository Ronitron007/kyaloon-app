import { describe, expect, it, vi } from 'vitest'
import { expoSqlPort } from './expo-sql'

interface FakeDatabase {
  runAsync(sql: string, params: unknown[]): Promise<{ changes: number; lastInsertRowId: number }>
  getAllAsync(sql: string, params: unknown[]): Promise<unknown[]>
}

const opens = vi.hoisted(() => ({ calls: new Array<string>(), fail: true, database: null as FakeDatabase | null }))

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: async (name: string) => {
    opens.calls.push(name)
    if (opens.fail) {
      opens.fail = false
      throw new Error('the database is locked')
    }
    return (
      opens.database ?? {
        runAsync: async () => ({ changes: 1, lastInsertRowId: 0 }),
        getAllAsync: async () => [{ user_version: 1 }],
      }
    )
  },
}))

function connectionWideChanges(): { database: FakeDatabase; release: (sql: string) => void; started: string[] } {
  let lastChanges = 0
  const started: string[] = []
  const waiting = new Map<string, () => void>()
  const step = (sql: string, changes: number): Promise<void> => {
    started.push(sql)
    lastChanges = changes
    return new Promise<void>((resolve) => waiting.set(sql, resolve))
  }
  return {
    started,
    release: (sql) => waiting.get(sql)?.(),
    database: {
      runAsync: async (sql) => {
        await step(sql, sql.startsWith('INSERT') ? 1 : 0)
        return { changes: lastChanges, lastInsertRowId: 0 }
      },
      getAllAsync: async (sql) => {
        await step(sql, lastChanges)
        return []
      },
    },
  }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

describe('expoSqlPort', () => {
  it('a rejected openDatabaseAsync is not cached, so the next call opens the database again', async () => {
    const port = expoSqlPort('kyaloon-agent.db')
    await expect(port.run('PRAGMA foreign_keys = ON')).rejects.toThrow('the database is locked')
    expect(await port.run('PRAGMA foreign_keys = ON')).toEqual({ changes: 1 })
    expect(await port.all('PRAGMA user_version')).toEqual([{ user_version: 1 }])
    expect(opens.calls).toEqual(['kyaloon-agent.db', 'kyaloon-agent.db'])
  })

  it('runs one statement at a time, so a statement reads its own change count when the native queue resolves out of order', async () => {
    const fake = connectionWideChanges()
    opens.database = fake.database
    const port = expoSqlPort('serial.db')
    const claim = port.run('INSERT INTO calls VALUES (1)')
    const update = port.run('UPDATE calls SET settled = 1 WHERE 0')
    const read = port.all('SELECT * FROM calls')
    await settle()
    expect(fake.started).toEqual(['INSERT INTO calls VALUES (1)'])
    fake.release('UPDATE calls SET settled = 1 WHERE 0')
    fake.release('INSERT INTO calls VALUES (1)')
    expect(await claim).toEqual({ changes: 1 })
    await settle()
    expect(fake.started).toEqual(['INSERT INTO calls VALUES (1)', 'UPDATE calls SET settled = 1 WHERE 0'])
    fake.release('UPDATE calls SET settled = 1 WHERE 0')
    expect(await update).toEqual({ changes: 0 })
    await settle()
    fake.release('SELECT * FROM calls')
    expect(await read).toEqual([])
  })

  it('a failed statement does not block the next one', async () => {
    opens.database = {
      runAsync: async (sql) => {
        if (sql === 'BAD') throw new Error('syntax error')
        return { changes: 1, lastInsertRowId: 0 }
      },
      getAllAsync: async () => [],
    }
    const port = expoSqlPort('recover.db')
    await expect(port.run('BAD')).rejects.toThrow('syntax error')
    expect(await port.run('INSERT INTO calls VALUES (1)')).toEqual({ changes: 1 })
  })
})
