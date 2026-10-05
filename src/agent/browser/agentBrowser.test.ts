import { describe, expect, it, vi } from 'vitest'
import type { StepRequest } from '../agent-contracts'
import {
  AgentBrowserError,
  BACKSTOP_EXTRA_MS,
  QUICK_CALL_BACKSTOP_MS,
  createAgentBrowser,
  type AgentBrowserNative,
} from './agentBrowser'

const golden = import.meta.glob<string>('../../../modules/agent-browser/golden/*.json', { eager: true, import: 'default', query: '?raw' })
const goldenText = (file: string) => (golden[`../../../modules/agent-browser/golden/${file}`] ?? '').trim()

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

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
    return 'resolved'
  } catch (error) {
    return error instanceof AgentBrowserError ? error.code : 'other'
  }
}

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
