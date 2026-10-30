import { describe, expect, it } from 'vitest'
import { ChatHttpError } from '../../lib/chat/direct-http'
import { shouldForgetLastChat } from './chat-failure'

describe('shouldForgetLastChat', () => {
  it('keeps the saved chat unless the error is a 403 or 404 ChatHttpError', () => {
    expect(shouldForgetLastChat(new Error('Chat API error: 500'))).toBe(false)
    expect(shouldForgetLastChat(new TypeError('Network request failed'))).toBe(false)
    expect(shouldForgetLastChat(Object.assign(new Error('Chat API error: 500'), { status: 500 }))).toBe(false)
    expect(shouldForgetLastChat(new ChatHttpError(500, 'http_500', true))).toBe(false)
    expect(shouldForgetLastChat(new ChatHttpError(0, 'network', true))).toBe(false)
    expect(shouldForgetLastChat(new ChatHttpError(403, 'not_owner', false))).toBe(true)
    expect(shouldForgetLastChat(new ChatHttpError(404, 'chat_not_found', false))).toBe(true)
    expect(shouldForgetLastChat(new ChatHttpError(403, 'not_owner', true))).toBe(true)
  })
})
