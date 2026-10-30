import { describe, expect, it } from 'vitest'
import type { ChatMessage, RetryTurn } from '../../lib/chat-types'
import { ChatHttpError } from '../../lib/chat/direct-http'
import { makeEmptyEntry } from '../../lib/chat/reduce-entry'
import { ChatTurnError } from '../../lib/chat/stream/DirectChatSession'
import { applyTurnFailure, loadErrorFor, needsReloadBeforeSend, shouldForgetLastChat, shouldLoadOnSwitch } from './chat-failure'

const message: ChatMessage = { role: 'user', content: 'hi' }
const retry: RetryTurn = { turnId: 't1', messages: [message] }

describe('applyTurnFailure', () => {
  it('offers a retry with the same turn id for a retryable failure', () => {
    expect(applyTurnFailure(makeEmptyEntry(), new ChatTurnError('retryable', 'x'), retry).retryTurn).toEqual(retry)
  })

  it('marks the chat unavailable and offers no retry for an unavailable chat', () => {
    const entry = applyTurnFailure(makeEmptyEntry(), new ChatTurnError('unavailable', 'x'), retry)
    expect({ retryTurn: entry.retryTurn, loadError: entry.loadError }).toEqual({ retryTurn: null, loadError: 'not_found' })
  })

  it.each(['auth', 'invalid', 'closed', 'config'] as const)('offers no retry for %s', kind => {
    const start = { ...makeEmptyEntry(), retryTurn: retry }
    expect(applyTurnFailure(start, new ChatTurnError(kind, 'x'), retry).retryTurn).toBeNull()
  })

  it('changes nothing for a legacy error', () => {
    const start = makeEmptyEntry()
    expect(applyTurnFailure(start, new Error('legacy'), retry)).toBe(start)
  })
})

describe('shouldForgetLastChat', () => {
  it('keeps the last chat on a retryable error', () => {
    expect(shouldForgetLastChat(new ChatHttpError(503, 'direct_disabled', true))).toBe(false)
    expect(shouldForgetLastChat(new ChatHttpError(0, 'network_error', true))).toBe(false)
  })

  it('forgets it when the chat is not found or not allowed', () => {
    expect(shouldForgetLastChat(new ChatHttpError(404, 'chat_not_found', false))).toBe(true)
    expect(shouldForgetLastChat(new ChatHttpError(403, 'not_owner', false))).toBe(true)
  })

  it('keeps the saved chat for an error that is not a 403 or 404 ChatHttpError', () => {
    expect(shouldForgetLastChat(Object.assign(new Error('Chat API error: 500'), { status: 500 }))).toBe(false)
  })
})

describe('loadErrorFor', () => {
  it('maps errors to the load error of the chat screen', () => {
    expect(loadErrorFor(new ChatHttpError(0, 'network_error', true))).toBe('unavailable')
    expect(loadErrorFor(new ChatHttpError(404, 'chat_not_found', false))).toBe('not_found')
    expect(loadErrorFor(Object.assign(new Error('x'), { status: 403 }))).toBe('forbidden')
    expect(loadErrorFor(new Error('x'))).toBe('not_found')
  })
})

describe('reload before a new send (review I1)', () => {
  it('marks the entry for a reload after a retryable or auth failure', () => {
    expect(applyTurnFailure(makeEmptyEntry(), new ChatTurnError('retryable', 'x'), retry).needsReload).toBe(true)
    expect(applyTurnFailure(makeEmptyEntry(), new ChatTurnError('auth', 'x'), retry).needsReload).toBe(true)
    expect(applyTurnFailure(makeEmptyEntry(), new ChatTurnError('invalid', 'x'), retry).needsReload).toBe(false)
  })

  it('reloads a marked entry, or one that failed to load with a retryable error', () => {
    expect(needsReloadBeforeSend(undefined)).toBe(false)
    expect(needsReloadBeforeSend(makeEmptyEntry())).toBe(false)
    expect(needsReloadBeforeSend({ ...makeEmptyEntry(), needsReload: true })).toBe(true)
    expect(needsReloadBeforeSend({ ...makeEmptyEntry(), loadError: 'unavailable' })).toBe(true)
    expect(needsReloadBeforeSend({ ...makeEmptyEntry(), loadError: 'not_found' })).toBe(false)
  })
})

describe('shouldLoadOnSwitch (review I4)', () => {
  it('loads a chat that is not in memory, or that failed to load with a retryable error', () => {
    expect(shouldLoadOnSwitch(undefined)).toBe(true)
    expect(shouldLoadOnSwitch({ ...makeEmptyEntry(), loadError: 'unavailable' })).toBe(true)
    expect(shouldLoadOnSwitch(makeEmptyEntry())).toBe(false)
    expect(shouldLoadOnSwitch({ ...makeEmptyEntry(), loadError: 'not_found' })).toBe(false)
  })
})
