import { describe, expect, it } from 'vitest'
import { parseContract } from '../agent-contracts'
import { DATA_STORE_KEY, loadDataStoreId, type KeyStore } from './dataStore'
import { buildLabContext, labTaskId, parseLabStep } from './lab'

const executorId = '7c9e6679-7425-40de-944b-e07fc1f90ae7'

describe('lab helpers', () => {
  it('makes task IDs in the node 06 format', () => {
    for (const random of [() => 0, () => 0.5, () => 0.999999]) {
      expect(labTaskId(random)).toMatch(/^task_[0-7][0-9A-HJKMNP-TV-Z]{25}$/)
    }
  })

  it.each(['https://blinkit.com/prn/whey/prid/1', 'https://www.zeptonow.com/', 'https://www.amazon.in/dp/B0EXAMPLE1'])(
    'builds a contract-valid task for %s',
    (url) => {
      const context = buildLabContext(url, { taskId: labTaskId(() => 0.3), executorId })
      expect(context).not.toBeNull()
      const result = parseContract('NativeTaskContext', context)
      expect(result.ok ? [] : result.errors).toEqual([])
    },
  )

  it('refuses a page that is not https', () => {
    expect(buildLabContext('http://blinkit.com/', { taskId: labTaskId(() => 0.3), executorId })).toBeNull()
    expect(buildLabContext('not a url', { taskId: labTaskId(() => 0.3), executorId })).toBeNull()
  })

  it('reads 1 to 4 actions as one checked StepRequest', () => {
    const ids = { taskId: 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F', toolUseId: 'lab_1' }
    const ok = parseLabStep('[{"type":"go_back"}]', ids)
    expect(ok.ok && ok.request.actions).toEqual([{ type: 'go_back' }])
    expect(parseLabStep('[]', ids).ok).toBe(false)
    expect(parseLabStep('[{"type":"go_back"},{"type":"go_back"},{"type":"go_back"},{"type":"go_back"},{"type":"go_back"}]', ids).ok).toBe(false)
    expect(parseLabStep('[{"type":"fly"}]', ids).ok).toBe(false)
    expect(parseLabStep('{', ids)).toEqual({ ok: false, error: 'not JSON' })
  })
})

describe('data store ID', () => {
  function memoryStore(initial: string | null): KeyStore & { values: Map<string, string> } {
    const values = new Map<string, string>()
    if (initial !== null) values.set(DATA_STORE_KEY, initial)
    return {
      values,
      getItemAsync: async (key) => values.get(key) ?? null,
      setItemAsync: async (key, value) => {
        values.set(key, value)
      },
    }
  }

  it('keeps a stored UUID', async () => {
    const store = memoryStore('0f8fad5b-d9cb-469f-a165-70867728950e')
    expect(await loadDataStoreId(store, () => executorId)).toBe('0f8fad5b-d9cb-469f-a165-70867728950e')
  })

  it('makes and stores a UUID when none is stored', async () => {
    const store = memoryStore(null)
    expect(await loadDataStoreId(store, () => executorId)).toBe(executorId)
    expect(store.values.get(DATA_STORE_KEY)).toBe(executorId)
  })

  it('replaces a stored value that is not a UUID', async () => {
    const store = memoryStore('user-123')
    expect(await loadDataStoreId(store, () => executorId)).toBe(executorId)
  })
})
