import { describe, expect, it } from 'vitest'
import { KeyName, parseContract, type ActionType, type NativeAction } from '../agent-contracts'
import { AgentBrowserError, createAgentBrowser, type AgentBrowserNative } from './agentBrowser'
import { DATA_STORE_KEY, loadDataStoreId, type KeyStore } from './dataStore'
import {
  buildLabContext,
  buildLabStep,
  describeNativeTiming,
  describeTiming,
  isRuntimeSnapshot,
  labActionForm,
  labObserveRequest,
  labTaskId,
  parseLabStep,
  prettyJson,
  recordReplies,
  timeCalls,
  timeNativeSignals,
} from './lab'

const executorId = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
const ids = { taskId: 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F', toolUseId: 'lab_1' }

const examples = import.meta.glob<string>('../contracts/examples/*.json', { eager: true, import: 'default', query: '?raw' })
const golden = import.meta.glob<string>('../../../modules/agent-browser/golden/*.json', { eager: true, import: 'default', query: '?raw' })
const goldenText = (file: string) => golden[`../../../modules/agent-browser/golden/${file}`] ?? ''

function exampleActions(): NativeAction[] {
  const inputs: unknown[] = Object.values(examples).flatMap((text) => {
    const fixtures: unknown = JSON.parse(text)
    return Array.isArray(fixtures) ? fixtures.flatMap(fixtureInputs) : []
  })
  return inputs.flatMap((input) => {
    const parsed = parseContract('NativeAction', input)
    return parsed.ok ? [parsed.value] : []
  })
}

function fixtureInputs(fixture: unknown): unknown[] {
  if (typeof fixture !== 'object' || fixture === null || !('input' in fixture)) return []
  const input: unknown = fixture.input
  const nested: unknown[] = typeof input === 'object' && input !== null && 'actions' in input && Array.isArray(input.actions) ? input.actions : []
  return [input, ...nested]
}

function formValues(action: NativeAction): Record<string, string> {
  const entries: Array<[string, unknown]> = Object.entries(action)
  return Object.fromEntries(
    entries.filter(([name]) => name !== 'type').map(([name, value]) => [name, typeof value === 'object' ? JSON.stringify(value) : String(value)]),
  )
}

const PHASE_B_ACTIONS: ActionType[] = [
  'navigate',
  'go_back',
  'go_forward',
  'reload',
  'get_text',
  'get_readable',
  'find_elements',
  'get_page_info',
  'extract',
  'click',
  'input_text',
  'select_option',
  'hover',
  'press_key',
  'scroll',
  'scroll_to_text',
  'scroll_and_collect',
  'wait_for',
]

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
    const ok = parseLabStep('[{"type":"go_back"}]', ids)
    expect(ok.ok && ok.request.actions).toEqual([{ type: 'go_back' }])
    expect(parseLabStep('[]', ids).ok).toBe(false)
    expect(parseLabStep('[{"type":"go_back"},{"type":"go_back"},{"type":"go_back"},{"type":"go_back"},{"type":"go_back"}]', ids).ok).toBe(false)
    expect(parseLabStep('[{"type":"fly"}]', ids).ok).toBe(false)
    expect(parseLabStep('{', ids)).toEqual({ ok: false, error: 'not JSON' })
  })

  it('names the contract rule of a refused step', () => {
    expect(parseLabStep('[{"type":"click"}]', ids)).toEqual({ ok: false, error: '/actions/0 context_mismatch I17' })
  })
})

describe('lab action form', () => {
  const actions = exampleActions()

  it('builds every contract example action back from its form values', () => {
    expect(actions.length).toBeGreaterThan(40)
    for (const action of actions) {
      const built = buildLabStep(labActionForm(action.type), formValues(action), ids)
      expect(built.ok ? built.request.actions : built.error, JSON.stringify(action)).toEqual([action])
    }
  })

  it('round-trips at least one example of every phase B action', () => {
    const covered = new Set(actions.map((action) => action.type))
    expect(PHASE_B_ACTIONS.filter((type) => !covered.has(type))).toEqual([])
  })

  it('marks a field required only when every branch of the action requires it', () => {
    const required = (type: ActionType) => labActionForm(type).fields.filter((field) => field.required).map((field) => field.name)
    expect(required('navigate')).toEqual(['url'])
    expect(required('wait_for')).toEqual(['timeout_ms'])
    expect(required('find_elements')).toEqual(['selector'])
    expect(required('press_key')).toEqual(['key'])
    expect(required('click')).toEqual([])
  })

  it('offers the contract values of a choice field', () => {
    const input = (type: ActionType, name: string) => labActionForm(type).fields.find((field) => field.name === name)?.input
    expect(input('press_key', 'key')).toEqual({ kind: 'choice', values: KeyName.options })
    expect(input('answer_dialog', 'accept')).toEqual({ kind: 'choice', values: [false, true] })
    expect(input('wait_for', 'dom_stable')).toEqual({ kind: 'choice', values: [true] })
    expect(input('click', 'settle')).toEqual({ kind: 'choice', values: ['skip'] })
  })

  it('builds the ADD click of the device check with its expect JSON', () => {
    const built = buildLabStep(labActionForm('click'), { ref: '300019', expect: '{"kind":"cart_count_delta","delta":1}' }, ids)
    expect(built.ok ? built.request.actions : built.error).toEqual([{ type: 'click', ref: 300019, expect: { kind: 'cart_count_delta', delta: 1 } }])
  })

  it('leaves blank fields out of the action', () => {
    const built = buildLabStep(labActionForm('click'), { ref: '300213', selector: '', match: '   ', expect: '' }, ids)
    expect(built.ok ? built.request.actions : built.error).toEqual([{ type: 'click', ref: 300213 }])
  })

  it('reports expect text that is not JSON', () => {
    expect(buildLabStep(labActionForm('click'), { ref: '300019', expect: "{kind: 'cart_count_delta', delta: 1}" }, ids)).toEqual({ ok: false, error: 'expect: not JSON' })
  })

  it('reports a number field that is not a number', () => {
    expect(buildLabStep(labActionForm('click'), { ref: 'ADD' }, ids)).toEqual({ ok: false, error: 'ref: not a number' })
  })

  it('reports an expect that the contract refuses', () => {
    const built = buildLabStep(labActionForm('click'), { ref: '300019', expect: '{"kind":"cart_count_delta","delta":0}' }, ids)
    expect(built).toEqual({ ok: false, error: '/actions/0/expect/delta out_of_bounds shape.StepRequest.actions.expect.delta' })
  })
})

describe('lab observe and replies', () => {
  it('asks for the longest observe deadline that the contract allows', () => {
    const request = labObserveRequest(ids.taskId)
    expect(parseContract('ObserveRequest', request).ok).toBe(true)
    expect(parseContract('ObserveRequest', { ...request, deadline_ms: request.deadline_ms + 1 }).ok).toBe(false)
  })

  it.each([
    ['PageSnapshot.runtime-product.json', true],
    ['PageSnapshot.runtime-budget.json', true],
    ['PageSnapshot.runtime-fallback.json', true],
    ['PageSnapshot.basic.json', false],
    ['PageSnapshot.no-page.json', false],
    ['PageSnapshot.terminated.json', false],
    ['PageSnapshot.withheld.json', false],
  ])('counts %s as a runtime observation: %s', (file, runtime) => {
    const parsed = parseContract('PageSnapshot', JSON.parse(goldenText(file)))
    expect(parsed.ok && isRuntimeSnapshot(parsed.value)).toBe(runtime)
  })

  it('keeps the raw text of each native reply, also when the client refuses it', async () => {
    const replies = [`{"ok":true,"value":${goldenText('PageSnapshot.runtime-product.json').trim()}}`, '{"ok":true,"value":{"observation":7}}']
    const native: AgentBrowserNative = {
      configureTask: async () => '',
      loadUrl: async () => '',
      observe: async () => replies.shift() ?? '',
      step: async () => '',
      cancel: async () => '',
      clearTask: async () => '',
      getMode: async () => '',
    }
    const recorded: string[] = []
    const browser = createAgentBrowser(recordReplies(native, (text) => recorded.push(text)))
    const snapshot = await browser.observe(labObserveRequest(ids.taskId))
    expect(snapshot.stage).toBe('product')
    const refused = await browser.observe(labObserveRequest(ids.taskId)).then(
      () => 'resolved',
      (error: unknown) => (error instanceof AgentBrowserError ? error.code : 'other'),
    )
    expect(refused).toBe('invalid_reply')
    expect(recorded).toEqual([`{"ok":true,"value":${goldenText('PageSnapshot.runtime-product.json').trim()}}`, '{"ok":true,"value":{"observation":7}}'])
  })

  it('pretty-prints a JSON reply and keeps other text as it is', () => {
    expect(prettyJson('{"ok":true,"value":"agent"}')).toBe('{\n  "ok": true,\n  "value": "agent"\n}')
    expect(prettyJson('native crash')).toBe('native crash')
  })
})

describe('lab timing (S1)', () => {
  it('times calls one after the other and leaves out failed and unmeasured calls', async () => {
    const plan: Array<{ ms: number; outcome: 'measured' | 'unmeasured' | 'throws' }> = [
      { ms: 5, outcome: 'measured' },
      { ms: 7, outcome: 'throws' },
      { ms: 10, outcome: 'measured' },
      { ms: 2, outcome: 'unmeasured' },
      { ms: 3, outcome: 'measured' },
    ]
    let clock = 0
    let calls = 0
    const run = await timeCalls(
      plan.length,
      async () => {
        const next = plan[calls]
        calls += 1
        clock += next.ms
        await Promise.resolve()
        if (next.outcome === 'throws') throw new Error('native error')
        return next.outcome === 'measured'
      },
      () => clock,
    )
    expect(calls).toBe(5)
    expect(run).toEqual({ samples: [5, 10, 3], excluded: 2 })
  })

  it('reports p50 and p95 as nearest-rank values of the sorted samples', () => {
    const shuffled = Array.from({ length: 100 }, (_, i) => ((i * 37) % 100) + 1)
    const line = describeTiming('observe x100', { samples: shuffled, excluded: 0 })
    expect(line).toContain('measured 100, excluded 0')
    expect(line).toContain('p50 50.0 ms')
    expect(line).toContain('p95 95.0 ms')
    expect(line).toContain('min 1.0 ms')
    expect(line).toContain('max 100.0 ms')
  })

  it('takes the 29th of 30 samples as p95 and the 475th of 500', () => {
    const series = (n: number) => Array.from({ length: n }, (_, i) => n - i)
    expect(describeTiming('observe x30', { samples: series(30), excluded: 0 })).toContain('p50 15.0 ms, p95 29.0 ms')
    expect(describeTiming('getMode x500', { samples: series(500), excluded: 0 })).toContain('p50 250.0 ms, p95 475.0 ms')
  })

  it('gives no percentiles when no call was measured', () => {
    const line = describeTiming('observe x3', { samples: [], excluded: 3 })
    expect(line).toContain('measured 0, excluded 3')
    expect(line).not.toContain('p50')
  })
})

describe('native signals timing (S1, measured inside Swift)', () => {
  const summary = '{"ok":true,"value":{"count":500,"max_ms":9.8,"not_values":3,"p50_ms":1.2,"p95_ms":3.4}}'

  async function codeOf(promise: Promise<unknown>): Promise<string> {
    return promise.then(
      () => 'resolved',
      (error: unknown) => (error instanceof AgentBrowserError ? error.code : 'other'),
    )
  }

  it('sends the count and reads the Swift summary', async () => {
    const sent: string[] = []
    const native = {
      timeSignals: async (json: string) => {
        sent.push(json)
        return summary
      },
    }
    expect(await timeNativeSignals(native, 500)).toEqual({ count: 500, not_values: 3, p50_ms: 1.2, p95_ms: 3.4, max_ms: 9.8 })
    expect(sent).toEqual(['{"count":500}'])
  })

  it('keeps a summary with no percentiles when no call returned a value', async () => {
    const native = { timeSignals: async () => '{"ok":true,"value":{"count":3,"not_values":3}}' }
    expect(await timeNativeSignals(native, 3)).toEqual({ count: 3, not_values: 3 })
  })

  it('maps a native error envelope to its code', async () => {
    expect(await codeOf(timeNativeSignals({ timeSignals: async () => '{"ok":false,"error":"busy"}' }, 500))).toBe('busy')
  })

  it('refuses a summary that is not the Swift shape', async () => {
    expect(await codeOf(timeNativeSignals({ timeSignals: async () => '{"ok":true,"value":{"count":"many","not_values":0}}' }, 500))).toBe('invalid_reply')
    expect(await codeOf(timeNativeSignals({ timeSignals: async () => 'native crash' }, 500))).toBe('invalid_reply')
  })

  it('describes the Swift summary on one line', () => {
    expect(describeNativeTiming('signals x500', { count: 500, not_values: 3, p50_ms: 1.2, p95_ms: 3.4, max_ms: 9.8 })).toBe(
      'signals x500: calls 500, not values 3, p50 1.2 ms, p95 3.4 ms, max 9.8 ms',
    )
    expect(describeNativeTiming('signals x3', { count: 3, not_values: 3 })).toBe('signals x3: calls 3, not values 3')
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
