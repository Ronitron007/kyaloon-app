import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { AgentBrowserNativeModule } from '../../../modules/agent-browser'
import contractTypesSwift from '../../../modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/ContractTypes.swift?raw'
import externalAppSwift from '../../../modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/ExternalApp.swift?raw'
import tabsSwift from '../../../modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/Tabs.swift?raw'
import type { StepRequest } from '../agent-contracts'
import {
  AgentBrowserError,
  BACKSTOP_EXTRA_MS,
  EXTERNAL_APP_OUTCOMES,
  NAV_BLOCK_REASONS,
  NATIVE_ERROR_CODES,
  QUICK_CALL_BACKSTOP_MS,
  choreReadOf,
  createAgentBrowser,
  modeReplyOf,
  readEnvelope,
  readChoreReply,
  readModeReply,
  readModeStamp,
  type AgentBrowserModeNative,
  type AgentBrowserNative,
  type ChoreRead,
  type ModeReply,
} from './agentBrowser'
import { CHORE_FACTS } from '../runtime/chore-facts'
import { codeOf, goldenText } from './testSupport'

function fakeNative(reply: string): { native: AgentBrowserNative; sent: string[] } {
  const sent: string[] = []
  const answer = async (json: string) => {
    sent.push(json)
    return reply
  }
  return {
    sent,
    native: { configureTask: answer, loadUrl: answer, observe: answer, step: answer, cancel: answer, clearTask: answer, getMode: async () => reply },
  }
}

const step: StepRequest = { task_id: 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F', tool_use_id: 'tu_1', actions: [{ type: 'go_back' }], deadline_ms: 30000 }

describe('agent browser client', () => {
  it('sends the request JSON and returns a checked reply', async () => {
    const { native, sent } = fakeNative(`{"ok":true,"value":${goldenText('StepReply.navigate-ok.json')}}`)
    const reply = await createAgentBrowser(native).step(step)
    expect(sent).toEqual([JSON.stringify(step)])
    expect(reply.results[0]?.status).toBe('ok')
  })

  it('maps a native error envelope to its code', async () => {
    const { native } = fakeNative('{"ok":false,"error":"busy"}')
    expect(await codeOf(createAgentBrowser(native).step(step))).toBe('busy')
  })

  it('refuses a reply that fails the schema', async () => {
    const { native } = fakeNative('{"ok":true,"value":{"results":[]}}')
    expect(await codeOf(createAgentBrowser(native).step(step))).toBe('invalid_reply')
  })

  it('refuses text that is not an envelope', async () => {
    const { native } = fakeNative('not json')
    expect(await codeOf(createAgentBrowser(native).step(step))).toBe('invalid_reply')
  })

  it('turns an unknown native code into invalid_reply', async () => {
    const { native } = fakeNative('{"ok":false,"error":"weird"}')
    expect(await codeOf(createAgentBrowser(native).getMode())).toBe('invalid_reply')
  })

  it('refuses a bad request before it reaches native code', async () => {
    const { native, sent } = fakeNative('{"ok":true,"value":{"gen":0,"mode":"agent"}}')
    expect(await codeOf(createAgentBrowser(native).step({ ...step, actions: [] }))).toBe('invalid_request')
    expect(sent).toEqual([])
  })

  it('reads the mode out of the stamp', async () => {
    const { native } = fakeNative('{"ok":true,"value":{"gen":3,"mode":"user"}}')
    expect(await createAgentBrowser(native).getMode()).toBe('user')
  })

  it('a mode reply without a generation is invalid_reply', async () => {
    const { native } = fakeNative('{"ok":true,"value":"user"}')
    expect(await codeOf(createAgentBrowser(native).getMode())).toBe('invalid_reply')
  })
})

describe('agent browser client backstop (owner decision, 2026-10-05)', () => {
  function stuckNative(make: () => Promise<string>): AgentBrowserNative {
    return { configureTask: make, loadUrl: make, observe: make, step: make, cancel: make, clearTask: make, getMode: make }
  }

  it('waits for Swift until the backstop, then fails with native_unresponsive', async () => {
    vi.useFakeTimers()
    try {
      const pending = codeOf(createAgentBrowser(stuckNative(() => new Promise<string>(() => {}))).step(step))
      let done = false
      void pending.finally(() => {
        done = true
      })
      await vi.advanceTimersByTimeAsync(step.deadline_ms + BACKSTOP_EXTRA_MS - 1)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(await pending).toBe('native_unresponsive')
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives a call with no deadline the quick backstop', async () => {
    vi.useFakeTimers()
    try {
      const pending = codeOf(createAgentBrowser(stuckNative(() => new Promise<string>(() => {}))).getMode())
      await vi.advanceTimersByTimeAsync(QUICK_CALL_BACKSTOP_MS)
      expect(await pending).toBe('native_unresponsive')
    } finally {
      vi.useRealTimers()
    }
  })

  it('ignores a reply that comes after the backstop', async () => {
    vi.useFakeTimers()
    try {
      let answer: (text: string) => void = () => {}
      const late = () =>
        new Promise<string>((resolve) => {
          answer = resolve
        })
      const pending = codeOf(createAgentBrowser(stuckNative(late)).getMode())
      await vi.advanceTimersByTimeAsync(QUICK_CALL_BACKSTOP_MS)
      answer('{"ok":true,"value":{"gen":0,"mode":"agent"}}')
      expect(await pending).toBe('native_unresponsive')
    } finally {
      vi.useRealTimers()
    }
  })

  it('holds the next native call until a call past its backstop settles in Swift, so Swift never answers busy', async () => {
    vi.useFakeTimers()
    try {
      const calls: string[] = []
      let stepping = false
      let finishStep: (text: string) => void = () => {}
      const native: AgentBrowserNative = {
        ...stuckNative(async () => '{"ok":true,"value":{"gen":0,"mode":"agent"}}'),
        step: () => {
          calls.push('step')
          stepping = true
          return new Promise<string>((resolve) => {
            finishStep = (text) => {
              stepping = false
              resolve(text)
            }
          })
        },
        loadUrl: async () => {
          calls.push('loadUrl')
          return stepping ? '{"ok":false,"error":"busy"}' : '{"ok":false,"error":"no_running_task"}'
        },
      }
      const browser = createAgentBrowser(native)
      const stepped = codeOf(browser.step(step))
      await vi.advanceTimersByTimeAsync(step.deadline_ms + BACKSTOP_EXTRA_MS)
      expect(await stepped).toBe('native_unresponsive')
      const loaded = codeOf(browser.loadUrl({ task_id: step.task_id, request_id: '0b1c7e0a-8d2f-4c3b-9a1e-0f6d2c4b8a1a', url: 'https://blinkit.com/', deadline_ms: 30000 }))
      await vi.advanceTimersByTimeAsync(1000)
      expect(calls).toEqual(['step'])
      finishStep('{"ok":false,"error":"no_running_task"}')
      await vi.advanceTimersByTimeAsync(0)
      expect(calls).toEqual(['step', 'loadUrl'])
      expect(await loaded).toBe('no_running_task')
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives the next call native_unresponsive at its own backstop while Swift never settles a call, and lets cancel through', async () => {
    vi.useFakeTimers()
    try {
      const calls: string[] = []
      const native: AgentBrowserNative = {
        ...stuckNative(async () => '{"ok":false,"error":"no_running_task"}'),
        step: () => {
          calls.push('step')
          return new Promise<string>(() => {})
        },
        observe: async () => {
          calls.push('observe')
          return '{"ok":false,"error":"no_running_task"}'
        },
        cancel: async () => {
          calls.push('cancel')
          return '{"ok":false,"error":"no_running_task"}'
        },
      }
      const browser = createAgentBrowser(native)
      const stepped = codeOf(browser.step(step))
      const observed = codeOf(browser.observe({ task_id: step.task_id, max_chars: 1000, deadline_ms: 5000 }))
      const cancelled = codeOf(browser.cancel({ task_id: step.task_id, tool_use_id: 'tu_1' }))
      expect(await cancelled).toBe('no_running_task')
      await vi.advanceTimersByTimeAsync(5000 + BACKSTOP_EXTRA_MS)
      expect(await observed).toBe('native_unresponsive')
      await vi.advanceTimersByTimeAsync(step.deadline_ms)
      expect([await stepped, calls]).toEqual(['native_unresponsive', ['step', 'cancel']])
    } finally {
      vi.useRealTimers()
    }
  })

  it('clears the backstop timer when Swift answers', async () => {
    vi.useFakeTimers()
    try {
      const { native } = fakeNative('{"ok":true,"value":{"gen":0,"mode":"agent"}}')
      expect(await createAgentBrowser(native).getMode()).toBe('agent')
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the native mode reply (N22-D7, N22-D31)', () => {
  it('readModeReply reads an ok envelope as the mode and its generation', () => {
    expect(readModeReply('{"ok":true,"value":{"gen":1,"mode":"user"}}')).toEqual({ kind: 'mode', mode: 'user', gen: 1 })
    expect(readModeReply('{"ok":true,"value":{"gen":0,"mode":"agent"}}')).toEqual({ kind: 'mode', mode: 'agent', gen: 0 })
  })

  it('readModeStamp reads a mode event, and refuses a bad mode, a missing, negative, fractional or unsafe generation', () => {
    expect(readModeStamp({ mode: 'user', gen: 7 })).toEqual({ mode: 'user', gen: 7 })
    expect(readModeStamp({ mode: 'agent', gen: 0 })).toEqual({ mode: 'agent', gen: 0 })
    const refused = [
      { mode: 'paused', gen: 1 },
      { mode: 'user' },
      { gen: 1 },
      { mode: 'user', gen: -1 },
      { mode: 'user', gen: 1.5 },
      { mode: 'user', gen: Number.MAX_SAFE_INTEGER + 1 },
      { mode: 'user', gen: '1' },
      'user',
      null,
    ]
    expect(refused.map(readModeStamp)).toEqual(refused.map(() => null))
  })

  it('readModeReply reads a no_view envelope as no_view', () => {
    expect(readModeReply('{"ok":false,"error":"no_view"}')).toEqual({ kind: 'no_view' })
  })

  it('readModeReply reads every other error, a bad value and bad JSON as failed', () => {
    const failed: ModeReply = { kind: 'failed' }
    expect(readModeReply('{"ok":false,"error":"busy"}')).toEqual(failed)
    expect(readModeReply('{"ok":false,"error":"invalid_call"}')).toEqual(failed)
    expect(readModeReply('{"ok":false,"error":"weird"}')).toEqual(failed)
    expect(readModeReply('{"ok":true,"value":"user"}')).toEqual(failed)
    expect(readModeReply('{"ok":true,"value":{"gen":1,"mode":"paused"}}')).toEqual(failed)
    expect(readModeReply('{"ok":true,"value":{"mode":"user"}}')).toEqual(failed)
    expect(readModeReply('{"ok":true}')).toEqual(failed)
    expect(readModeReply('not json')).toEqual(failed)
  })

  it('modeReplyOf gives failed after QUICK_CALL_BACKSTOP_MS when the native call never returns', async () => {
    vi.useFakeTimers()
    try {
      let settled: ModeReply | null = null
      const pending = modeReplyOf(new Promise<string>(() => {})).then((reply) => {
        settled = reply
        return reply
      })
      await vi.advanceTimersByTimeAsync(QUICK_CALL_BACKSTOP_MS - 1)
      expect(settled).toBeNull()
      await vi.advanceTimersByTimeAsync(1)
      expect(await pending).toEqual({ kind: 'failed' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('modeReplyOf reads the reply and clears its timer', async () => {
    vi.useFakeTimers()
    try {
      expect(await modeReplyOf(Promise.resolve('{"ok":true,"value":{"gen":2,"mode":"agent"}}'))).toEqual({ kind: 'mode', mode: 'agent', gen: 2 })
      expect(await modeReplyOf(Promise.resolve('{"ok":false,"error":"no_view"}'))).toEqual({ kind: 'no_view' })
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('modeReplyOf gives failed for a rejected call and never rejects', async () => {
    await expect(modeReplyOf(Promise.reject(new Error('bridge gone')))).resolves.toEqual({ kind: 'failed' })
  })

  it('the native module type is an AgentBrowserModeNative', () => {
    expectTypeOf<AgentBrowserNativeModule>().toExtend<AgentBrowserModeNative>()
    expectTypeOf<AgentBrowserNativeModule>().toExtend<AgentBrowserNative>()
  })
})

describe('the chore read reply (HB-D3, HB-D5)', () => {
  const facts = { login_wall: true, otp_prompt: false, challenge: false, location_prompt: false, login_stage: true, payment_stage: false, modal_open: false }
  const value = { facts, idle_ms: 3200, active: true, keyboard: false, loading: false }
  const reply = (body: unknown) => JSON.stringify({ ok: true, value: body })

  it('readChoreReply reads the six facts and the presence fields of an ok envelope', () => {
    expect(readChoreReply(reply(value))).toEqual({ kind: 'read', facts, idleMs: 3200, active: true, keyboard: false, loading: false })
  })

  it('the facts object names each fact of CHORE_FACTS', () => {
    const read = readChoreReply(reply(value))
    expect(read.kind === 'read' ? Object.keys(read.facts).sort() : []).toEqual([...CHORE_FACTS].sort())
  })

  it('readChoreReply reads a reply with a fact name that CHORE_FACTS does not hold as failed', () => {
    expect(readChoreReply(reply({ ...value, facts: { ...facts, agent_block: false } }))).toEqual({ kind: 'failed' })
  })

  it('readChoreReply reads a reply with a missing fact as failed', () => {
    const { payment_stage: _payment, ...partial } = facts
    expect(readChoreReply(reply({ ...value, facts: partial }))).toEqual({ kind: 'failed' })
  })

  it('readChoreReply reads a fact that is not a boolean, a bad idle time, a missing presence field and an extra field as failed', () => {
    const failed: ChoreRead = { kind: 'failed' }
    expect(readChoreReply(reply({ ...value, facts: { ...facts, otp_prompt: 1 } }))).toEqual(failed)
    expect(readChoreReply(reply({ ...value, idle_ms: -1 }))).toEqual(failed)
    expect(readChoreReply(reply({ ...value, idle_ms: 1.5 }))).toEqual(failed)
    const { keyboard: _keyboard, ...noKeyboard } = value
    expect(readChoreReply(reply(noKeyboard))).toEqual(failed)
    expect(readChoreReply(reply({ ...value, text: 'Enter OTP' }))).toEqual(failed)
  })

  it('readEnvelope reads the no_runtime error of the native as its own code, and readChoreReply and readModeReply read it as failed', () => {
    const text = '{"ok":false,"error":"no_runtime"}'
    let code: unknown = null
    try {
      readEnvelope(text)
    } catch (error: unknown) {
      code = error instanceof AgentBrowserError ? error.code : error
    }
    expect([code, readChoreReply(text), readModeReply(text)]).toEqual(['no_runtime', { kind: 'failed' }, { kind: 'failed' }])
  })

  it('NATIVE_ERROR_CODES holds every raw value of the Swift BrowserError enum, so no native error reads as invalid_reply', () => {
    const start = contractTypesSwift.indexOf('public enum BrowserError')
    expect(start).toBeGreaterThanOrEqual(0)
    const body = contractTypesSwift.slice(start, contractTypesSwift.indexOf('}', start))
    const swift = Array.from(body.matchAll(/^\s*case (\w+)(?: = "(\w+)")?$/gm), ([, name, raw]) => raw ?? name)
    expect(swift.sort()).toEqual([...NATIVE_ERROR_CODES].sort())
  })

  it('readChoreReply reads a no_view envelope as no_view, and every other error and bad JSON as failed', () => {
    expect(readChoreReply('{"ok":false,"error":"no_view"}')).toEqual({ kind: 'no_view' })
    expect(readChoreReply('{"ok":false,"error":"no_runtime"}')).toEqual({ kind: 'failed' })
    expect(readChoreReply('{"ok":false,"error":"busy"}')).toEqual({ kind: 'failed' })
    expect(readChoreReply('not json')).toEqual({ kind: 'failed' })
  })

  it('choreReadOf gives failed after QUICK_CALL_BACKSTOP_MS when the native call never returns', async () => {
    vi.useFakeTimers()
    try {
      let settled: ChoreRead | null = null
      const pending = choreReadOf(new Promise<string>(() => {})).then((read) => {
        settled = read
        return read
      })
      await vi.advanceTimersByTimeAsync(QUICK_CALL_BACKSTOP_MS - 1)
      expect(settled).toBeNull()
      await vi.advanceTimersByTimeAsync(1)
      expect(await pending).toEqual({ kind: 'failed' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('choreReadOf reads the reply, clears its timer, and gives failed for a rejected call', async () => {
    vi.useFakeTimers()
    try {
      expect(await choreReadOf(Promise.resolve(reply(value)))).toMatchObject({ kind: 'read', idleMs: 3200 })
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
    await expect(choreReadOf(Promise.reject(new Error('bridge gone')))).resolves.toEqual({ kind: 'failed' })
  })
})

describe('the onExternalApp event (U1.7)', () => {
  it('EXTERNAL_APP_OUTCOMES holds every raw value of the Swift ExternalAppOutcome enum, so the typed onExternalApp event matches Swift', () => {
    const start = externalAppSwift.indexOf('public enum ExternalAppOutcome')
    expect(start).toBeGreaterThanOrEqual(0)
    const body = externalAppSwift.slice(start, externalAppSwift.indexOf('}', start))
    const swift = Array.from(body.matchAll(/^\s*case (\w+)(?: = "(\w+)")?$/gm), ([, name, raw]) => raw ?? name)
    expect(swift).toEqual([...EXTERNAL_APP_OUTCOMES])
  })
})

describe('the onNavBlocked event (U3.2, U3.3)', () => {
  it('NAV_BLOCK_REASONS holds every raw value of the Swift NavBlockReason enum, so the typed onNavBlocked event matches Swift', () => {
    const start = tabsSwift.indexOf('public enum NavBlockReason')
    expect(start).toBeGreaterThanOrEqual(0)
    const body = tabsSwift.slice(start, tabsSwift.indexOf('}', start))
    const swift = Array.from(body.matchAll(/^\s*case (\w+)(?: = "(\w+)")?$/gm), ([, name, raw]) => raw ?? name)
    expect(swift).toEqual([...NAV_BLOCK_REASONS])
  })
})
