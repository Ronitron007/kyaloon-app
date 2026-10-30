import { describe, expect, it } from 'vitest'
import type { ChatMessage, ToolUseContent } from '../chat-types'
import { ChatHttpError } from './direct-http'
import { conflictVersion, isVersionConflict, mergeResync, resolveConflict } from './resync-409'

const turnId = 'T'

function userRow(id: string, rowTurnId: string, status: 'sending' | 'sent' | 'error', content: string): ChatMessage {
  return { id, role: 'user', content, status, turn_id: rowTurnId }
}

function toolRow(id: string, rowTurnId: string): ChatMessage {
  const content: ToolUseContent = { tool_type: 'start_purchase_task', tool_use_id: 'tu-1' }
  return { id, role: 'tool_use', content, status: 'sending', turn_id: rowTurnId }
}

describe('mergeResync', () => {
  it('keeps an optimistic user row missing from the resync history and marks it error', () => {
    const optimistic = userRow('opt', turnId, 'sending', 'milk')
    const bare: ChatMessage = { id: 'bare', role: 'assistant', content: 'old', status: 'sent' }
    const local = [bare, optimistic]
    const server: ChatMessage[] = [{ id: 'old', role: 'assistant', content: 'earlier', status: 'sent' }]
    const merged = mergeResync(local, server, turnId)
    expect(merged.found).toBe(false)
    expect(merged.messages.map(message => message.id)).toEqual(['old', 'opt'])
    const kept = merged.messages.find(message => message.id === 'opt')
    expect(kept).toMatchObject({ role: 'user', content: 'milk', turn_id: turnId, status: 'error' })
    expect(optimistic.status).toBe('sending')
  })

  it('keeps one server row when the resync history already contains the turn', () => {
    const local = [
      userRow('other', 'other', 'sent', 'before'),
      userRow('opt', turnId, 'sending', 'milk'),
    ]
    const serverRow = userRow('server-t', turnId, 'sent', 'stored')
    const merged = mergeResync(local, [serverRow], turnId)
    expect(merged.found).toBe(true)
    const withTurn = merged.messages.filter(message => message.turn_id === turnId)
    expect(withTurn).toEqual([serverRow])
    expect(merged.messages.map(message => message.id)).toEqual(['server-t', 'other'])
  })

  it('places kept local rows after the server list and drops local rows the server already has', () => {
    const local: ChatMessage[] = [
      { id: 'bare', role: 'assistant', content: 'no turn', status: 'sent' },
      userRow('other', 'other', 'sent', 'keep me'),
      userRow('dup', 'srv', 'sending', 'local copy'),
      userRow('opt', turnId, 'sending', 'milk'),
    ]
    const server: ChatMessage[] = [
      userRow('s-srv', 'srv', 'sent', 'server copy'),
      { id: 's-prior', role: 'assistant', content: 'prior', status: 'sent', turn_id: 'prior' },
    ]
    const merged = mergeResync(local, server, turnId)
    expect(merged.found).toBe(false)
    expect(merged.messages.map(message => message.id)).toEqual(['s-srv', 's-prior', 'other', 'opt'])
    expect(merged.messages.find(message => message.id === 'other')?.status).toBe('sent')
    expect(merged.messages.find(message => message.id === 'opt')?.status).toBe('error')
  })

  it('marks a kept user or tool_use row of the missing turn as error', () => {
    const local: ChatMessage[] = [
      userRow('opt', turnId, 'sending', 'milk'),
      toolRow('tool', turnId),
      { id: 'draft', role: 'assistant', content: 'partial', status: 'sending', turn_id: turnId },
      userRow('other', 'other', 'sent', 'leave me'),
    ]
    const merged = mergeResync(local, [], turnId)
    expect(merged.found).toBe(false)
    expect(merged.messages.map(message => message.id)).toEqual(['opt', 'tool', 'draft', 'other'])
    expect(merged.messages.map(message => message.status)).toEqual(['error', 'error', 'sending', 'sent'])
  })
})

describe('resolveConflict', () => {
  it('treats status 409 as a version conflict and reads its version', () => {
    const withVersion = Object.assign(new ChatHttpError(409, 'version_conflict', false), { data: { version: 9 } })
    expect(isVersionConflict(withVersion)).toBe(true)
    expect(isVersionConflict(new ChatHttpError(409, 'version_conflict', false))).toBe(true)
    expect(isVersionConflict({ status: 409 })).toBe(true)
    expect(isVersionConflict(new ChatHttpError(500, 'http_500', true))).toBe(false)
    expect(isVersionConflict(new ChatHttpError(404, 'chat_not_found', false))).toBe(false)
    expect(isVersionConflict({ status: '409' })).toBe(false)
    expect(isVersionConflict(null)).toBe(false)
    expect(isVersionConflict(undefined)).toBe(false)
    expect(isVersionConflict(new Error('409'))).toBe(false)
    expect(conflictVersion(withVersion)).toBe(9)
    expect(conflictVersion({ status: 409, data: { version: 4 } })).toBe(4)
    expect(conflictVersion({ status: 500, data: { version: 3 } })).toBe(3)
    expect(conflictVersion({ status: 409, data: { version: 0 } })).toBe(0)
    expect(conflictVersion({ status: 409 })).toBe(0)
    expect(conflictVersion({ status: 409, data: {} })).toBe(0)
    expect(conflictVersion({ status: 409, data: { version: null } })).toBe(0)
    expect(conflictVersion({ status: 409, data: { version: '9' } })).toBe(0)
    expect(conflictVersion(new ChatHttpError(409, 'version_conflict', false))).toBe(0)
    expect(conflictVersion(null)).toBe(0)
  })

  it('reports failure and a retry turn when the resync history lacks the turn', () => {
    const local = [userRow('opt', turnId, 'sending', 'milk')]
    const server: ChatMessage[] = [{ id: 'old', role: 'assistant', content: 'earlier', status: 'sent' }]
    const outbound: ChatMessage[] = [{ role: 'user', content: 'milk' }]
    const resolved = resolveConflict(local, server, turnId, outbound)
    expect(resolved.ok).toBe(false)
    expect(resolved.retryTurn).toEqual({ turnId, messages: outbound })
    expect(resolved.messages).toEqual(mergeResync(local, server, turnId).messages)
    expect(resolved.messages.find(message => message.turn_id === turnId)?.status).toBe('error')
  })

  it('reports success and no retry turn when the resync history contains the turn', () => {
    const local = [userRow('opt', turnId, 'sending', 'milk')]
    const server = [userRow('server-t', turnId, 'sent', 'stored')]
    const outbound: ChatMessage[] = [{ role: 'user', content: 'milk' }]
    const resolved = resolveConflict(local, server, turnId, outbound)
    expect(resolved.ok).toBe(true)
    expect(resolved.retryTurn).toBeNull()
    expect(resolved.messages.filter(message => message.turn_id === turnId)).toEqual(server)
  })
})
