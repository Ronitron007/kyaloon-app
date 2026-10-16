import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { AgentBrowserNativeModule } from '../../../modules/agent-browser'
import type { StepRequest } from '../agent-contracts'
import {
  BACKSTOP_EXTRA_MS,
  QUICK_CALL_BACKSTOP_MS,
  createAgentBrowser,
  modeReplyOf,
  readModeReply,
  type AgentBrowserModeNative,
  type AgentBrowserNative,
  type ModeReply,
} from './agentBrowser'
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
    const { native, sent } = fakeNative('{"ok":true,"value":"agent"}')
    expect(await codeOf(createAgentBrowser(native).step({ ...step, actions: [] }))).toBe('invalid_request')
    expect(sent).toEqual([])
  })

  it('reads the mode', async () => {
    const { native } = fakeNative('{"ok":true,"value":"user"}')
    expect(await createAgentBrowser(native).getMode()).toBe('user')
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
      answer('{"ok":true,"value":"agent"}')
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
        ...stuckNative(async () => '{"ok":true,"value":"agent"}'),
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
      const { native } = fakeNative('{"ok":true,"value":"agent"}')
      expect(await createAgentBrowser(native).getMode()).toBe('agent')
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the native mode reply (N22-D7, N22-D31)', () => {
  it('readModeReply reads an ok envelope as the mode', () => {
    expect(readModeReply('{"ok":true,"value":"user"}')).toEqual({ kind: 'mode', mode: 'user' })
    expect(readModeReply('{"ok":true,"value":"agent"}')).toEqual({ kind: 'mode', mode: 'agent' })
  })

  it('readModeReply reads a no_view envelope as no_view', () => {
    expect(readModeReply('{"ok":false,"error":"no_view"}')).toEqual({ kind: 'no_view' })
  })

  it('readModeReply reads every other error, a bad value and bad JSON as failed', () => {
    const failed: ModeReply = { kind: 'failed' }
    expect(readModeReply('{"ok":false,"error":"busy"}')).toEqual(failed)
    expect(readModeReply('{"ok":false,"error":"invalid_call"}')).toEqual(failed)
    expect(readModeReply('{"ok":false,"error":"weird"}')).toEqual(failed)
    expect(readModeReply('{"ok":true,"value":"paused"}')).toEqual(failed)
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
      expect(await modeReplyOf(Promise.resolve('{"ok":true,"value":"agent"}'))).toEqual({ kind: 'mode', mode: 'agent' })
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
