import { describe, expect, it, vi } from 'vitest'
import type { ChatMessage } from '../chat-types'
import { makeEmptyEntry } from './reduce-entry'
import { canStop, runningTurnIdOf } from './stop-turn'

const messages: ChatMessage[] = [
  { id: 'u1', role: 'user', content: 'first', status: 'sent', turn_id: 'T1' },
  { id: 'a1', role: 'assistant', content: 'answer', status: 'sent', turn_id: 'T1' },
  { id: 'u2', role: 'user', content: 'second', status: 'sent', turn_id: 'T2' },
  { id: 'a2', role: 'assistant', content: 'par', status: 'sent', turn_id: 'T2' },
]

describe('runningTurnIdOf', () => {
  it('returns the turn id of the last user row while streaming', () => {
    expect(runningTurnIdOf({ ...makeEmptyEntry(), messages, isStreaming: true })).toBe('T2')
  })

  it('returns null when not streaming', () => {
    expect(runningTurnIdOf({ ...makeEmptyEntry(), messages })).toBeNull()
  })

  it('returns null without a user row or turn id', () => {
    expect(runningTurnIdOf({ ...makeEmptyEntry(), isStreaming: true })).toBeNull()
    const bare: ChatMessage[] = [{ id: 'u', role: 'user', content: 'x' }]
    expect(runningTurnIdOf({ ...makeEmptyEntry(), isStreaming: true, messages: bare })).toBeNull()
  })
})

describe('canStop', () => {
  const running = { ...makeEmptyEntry(), messages, isStreaming: true }

  it('needs a running turn and a stop method', () => {
    expect(canStop(running, { stop: vi.fn() })).toBe(true)
    expect(canStop(running, {})).toBe(false)
    expect(canStop(running, null)).toBe(false)
    expect(canStop(running, undefined)).toBe(false)
    expect(canStop({ ...running, isStreaming: false }, { stop: vi.fn() })).toBe(false)
  })
})
