import { describe, expect, it } from 'vitest'
import { chatInitKey, retainUser } from './lib/auth-user'

describe('token refresh does not wipe the open chat', () => {
  it('TOKEN_REFRESHED mid-turn keeps the same user and does not touch chats', () => {
    const prev = { id: 'user-1' }
    const refreshed = { id: 'user-1' }
    const chats = new Map<string, { text: string }>([['chat-1', { text: 'partial answer' }]])
    const next = retainUser(prev, refreshed)
    if (chatInitKey(next.id) !== chatInitKey(prev.id)) chats.clear()
    expect(next).toBe(prev)
    expect(chatInitKey(next.id)).toBe('user-1')
    expect(chats.get('chat-1')).toEqual({ text: 'partial answer' })
  })
})
