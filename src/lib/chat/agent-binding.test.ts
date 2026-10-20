import { describe, expect, it } from 'vitest'
import { createAgentBinding, type AgentFactory, type BoundAgent } from './agent-binding'

interface FakeAgent extends BoundAgent {
  readonly stops: Array<{ readonly forget: boolean }>
  readonly held: Set<string>
  readonly openChat: (chatId: string) => void
  change(): void
  listenerCount(): number
}

function fakeFactory() {
  const made: FakeAgent[] = []
  const factory: AgentFactory<FakeAgent> = (userId, openChat) => {
    const stops: Array<{ readonly forget: boolean }> = []
    const held = new Set<string>()
    const listeners = new Set<() => void>()
    const agent: FakeAgent = {
      userId,
      stops,
      held,
      openChat,
      hello: async () => null,
      holds: chatId => held.has(chatId),
      receive: () => 'pass',
      subscribe: listener => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
      change: () => { for (const listener of [...listeners]) listener() },
      listenerCount: () => listeners.size,
      stop: async options => { stops.push(options) },
    }
    made.push(agent)
    return agent
  }
  return { factory, made }
}

const ignoreOpen = (): void => {}

function boundWith() {
  const binding = createAgentBinding<FakeAgent>()
  const fake = fakeFactory()
  binding.setFactory(fake.factory)
  return { binding, ...fake }
}

describe('createAgentBinding (N21-D32)', () => {
  it('bind creates one agent per user and returns the same one on a repeat', () => {
    const { binding, made } = boundWith()
    const first = binding.bind('user-1', false, ignoreOpen)
    const again = binding.bind('user-1', false, ignoreOpen)
    expect(first?.userId).toBe('user-1')
    expect(again).toBe(first)
    expect(made).toHaveLength(1)
    expect(first?.stops).toEqual([])
  })

  it('bind for another user stops the old agent with forget equal to leaving', () => {
    const { binding } = boundWith()
    const first = binding.bind('user-1', false, ignoreOpen)
    const second = binding.bind('user-2', true, ignoreOpen)
    expect(first?.stops).toEqual([{ forget: true }])
    expect(second?.userId).toBe('user-2')
    const third = binding.bind('user-3', false, ignoreOpen)
    expect(second?.stops).toEqual([{ forget: false }])
    expect(third?.userId).toBe('user-3')
  })

  it('bind with leaving for the same user stops the agent and makes a new one', () => {
    const { binding, made } = boundWith()
    const first = binding.bind('user-1', false, ignoreOpen)
    const next = binding.bind('user-1', true, ignoreOpen)
    expect(first?.stops).toEqual([{ forget: true }])
    expect(next).not.toBe(first)
    expect(made).toHaveLength(2)
  })

  it('bind with a null user stops the agent and returns null', () => {
    const { binding } = boundWith()
    const first = binding.bind('user-1', false, ignoreOpen)
    expect(binding.bind(null, true, ignoreOpen)).toBeNull()
    expect(first?.stops).toEqual([{ forget: true }])
    expect(binding.current('user-1')).toBeNull()
  })

  it('bind with no factory returns null', () => {
    const binding = createAgentBinding<FakeAgent>()
    expect(binding.bind('user-1', false, ignoreOpen)).toBeNull()
    expect(binding.current('user-1')).toBeNull()
    const fake = fakeFactory()
    binding.setFactory(fake.factory)
    binding.setFactory(null)
    expect(binding.bind('user-1', false, ignoreOpen)).toBeNull()
    expect(fake.made).toEqual([])
  })

  it('current returns null for another user', () => {
    const { binding } = boundWith()
    const agent = binding.bind('user-1', false, ignoreOpen)
    expect(binding.current('user-1')).toBe(agent)
    expect(binding.current('user-2')).toBeNull()
  })

  it('openChat passes the user of the agent', () => {
    const { binding } = boundWith()
    const opened: Array<[string, string]> = []
    const agent = binding.bind('user-1', false, (chatId, userId) => { opened.push([chatId, userId]) })
    agent?.openChat('chat-9')
    expect(opened).toEqual([['chat-9', 'user-1']])
  })

  it('closeSession on a held chat aborts the open user turn and keeps the session (AO17)', () => {
    const { binding } = boundWith()
    const agent = binding.bind('user-1', false, ignoreOpen)
    agent?.held.add('chat-1')
    const calls: string[] = []
    const session = { abort: () => { calls.push('abort') }, close: () => { calls.push('close') } }
    expect(binding.closeSession('user-1', 'chat-1', session)).toBe('held')
    expect(calls).toEqual(['abort'])
  })

  it('closeSession on a chat that no agent holds closes the session', () => {
    const { binding } = boundWith()
    const agent = binding.bind('user-1', false, ignoreOpen)
    agent?.held.add('chat-1')
    const calls: string[] = []
    const session = { abort: () => { calls.push('abort') }, close: () => { calls.push('close') } }
    expect(binding.closeSession('user-1', 'chat-2', session)).toBe('closed')
    expect(binding.closeSession('user-2', 'chat-1', session)).toBe('closed')
    expect(calls).toEqual(['close', 'close'])
  })

  it('a kept session closes once the agent stops holding its chat', () => {
    const { binding } = boundWith()
    const agent = binding.bind('user-1', false, ignoreOpen)
    agent?.held.add('chat-1')
    const calls: string[] = []
    const session = { abort: () => { calls.push('abort') }, close: () => { calls.push('close') } }
    expect(binding.closeSession('user-1', 'chat-1', session)).toBe('held')
    agent?.change()
    expect(calls).toEqual(['abort'])
    agent?.held.delete('chat-1')
    agent?.change()
    agent?.change()
    expect([calls, agent?.listenerCount()]).toEqual([['abort', 'close'], 0])
  })

  it('a kept session that the UI takes again stays open when the hold ends', () => {
    const { binding } = boundWith()
    const agent = binding.bind('user-1', false, ignoreOpen)
    agent?.held.add('chat-1')
    const calls: string[] = []
    const session = { abort: () => { calls.push('abort') }, close: () => { calls.push('close') } }
    binding.closeSession('user-1', 'chat-1', session)
    binding.retain('user-1', 'chat-1')
    agent?.held.delete('chat-1')
    agent?.change()
    expect([calls, agent?.listenerCount()]).toEqual([['abort'], 0])
  })

  it('a kept session closes when its agent stops', () => {
    const { binding } = boundWith()
    const agent = binding.bind('user-1', false, ignoreOpen)
    agent?.held.add('chat-1')
    const calls: string[] = []
    const session = { abort: () => { calls.push('abort') }, close: () => { calls.push('close') } }
    binding.closeSession('user-1', 'chat-1', session)
    binding.bind('user-2', false, ignoreOpen)
    expect([calls, agent?.listenerCount()]).toEqual([['abort', 'close'], 0])
  })
})
