import { describe, expect, it } from 'vitest'
import type { ChatEntry } from '../../lib/chat-types'
import { makeEmptyEntry } from '../../lib/chat/reduce-entry'
import { composerStateOf } from './composer-state'

const idleEnv = { initialized: true, authLoading: false }

function entry(patch: Partial<ChatEntry> & { isLoading?: boolean } = {}): ChatEntry & { isLoading?: boolean } {
  return { ...makeEmptyEntry(), ...patch }
}

const closed = { send: 'disabled', editable: false, action: 'send' } as const

describe('composerStateOf', () => {
  it('disables send while the selected chat is loading', () => {
    expect(composerStateOf(entry({ isLoading: true }), null, idleEnv)).toEqual(closed)
  })

  it('enables send and editing for an idle loaded chat', () => {
    expect(composerStateOf(entry(), null, idleEnv)).toEqual({ send: 'enabled', editable: true, action: 'send' })
    expect(composerStateOf(entry({ isLoading: false }), null, idleEnv)).toEqual({ send: 'enabled', editable: true, action: 'send' })
  })

  it('disables send and editing before the app is initialized', () => {
    expect(composerStateOf(entry(), null, { initialized: false, authLoading: false })).toEqual(closed)
  })

  it('disables send and editing while auth is loading', () => {
    expect(composerStateOf(entry(), null, { initialized: true, authLoading: true })).toEqual(closed)
  })

  it('offers stop and keeps the field editable while a reply streams', () => {
    expect(composerStateOf(entry({ isStreaming: true }), null, idleEnv)).toEqual({ send: 'disabled', editable: true, action: 'stop' })
  })

  it('offers send, not stop, while streaming under a lock', () => {
    expect(composerStateOf(entry({ isStreaming: true }), 'shopping', idleEnv)).toEqual(closed)
  })

  it('offers send, not stop, while streaming with a pending question or an ended chat', () => {
    expect(composerStateOf(entry({ isStreaming: true, pendingToolUseId: 't' }), null, idleEnv)).toEqual(closed)
    expect(composerStateOf(entry({ isStreaming: true, chatEnded: true }), null, idleEnv)).toEqual(closed)
  })

  it('disables send and editing after the chat has ended', () => {
    expect(composerStateOf(entry({ chatEnded: true }), null, idleEnv)).toEqual(closed)
  })

  it('disables send and editing while a tool use is pending', () => {
    expect(composerStateOf(entry({ pendingToolUseId: 'tool-1' }), null, idleEnv)).toEqual(closed)
  })

  it('disables send and editing while a composer lock is set', () => {
    expect(composerStateOf(entry(), 'shopping', idleEnv)).toEqual(closed)
    expect(composerStateOf(entry(), 'start_open', idleEnv)).toEqual(closed)
  })

  it('leaves isLoading unset on an empty entry', () => {
    expect(makeEmptyEntry()).not.toHaveProperty('isLoading')
  })
})
