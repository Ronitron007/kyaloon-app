import { describe, expect, it } from 'vitest'
import type { ChatMessage, ChatMetadata } from '../chat-types'
import {
  canEndChat,
  chatTitle,
  draftKeyFor,
  HISTORY_PREVIEW_COUNT,
  historyRows,
  isChatDirty,
  NEW_CHAT_DRAFT_KEY,
  putDraft,
  type ChatDraft,
} from './chat-shell'
import { makeEmptyEntry } from './reduce-entry'

const message: ChatMessage = { role: 'user', content: 'hi', created_at: '2026-10-04T00:00:00Z' }

function meta(chatId: string, title: string | null = null): ChatMetadata {
  return { chat_id: chatId, user_id: 'u1', version: 0, title, created_at: '', updated_at: '' }
}

describe('draftKeyFor', () => {
  it('uses the new chat key when no chat is open', () => {
    expect(draftKeyFor(null)).toBe(NEW_CHAT_DRAFT_KEY)
  })

  it('uses the chat id of a saved chat', () => {
    expect(draftKeyFor('c1')).toBe('c1')
  })
})

describe('putDraft', () => {
  const draft: ChatDraft = { html: '<p>hello</p>', text: 'hello' }

  it('adds a draft with text', () => {
    const next = putDraft(new Map(), 'c1', draft)
    expect(next.get('c1')).toEqual(draft)
  })

  it('removes the draft when the text is only white space', () => {
    const next = putDraft(new Map([['c1', draft]]), 'c1', { html: '<p> </p>', text: '  \n' })
    expect(next.has('c1')).toBe(false)
  })

  it('removes the draft for null', () => {
    const next = putDraft(new Map([['c1', draft]]), 'c1', null)
    expect(next.has('c1')).toBe(false)
  })

  it('returns the same map when nothing changes', () => {
    const empty = new Map<string, ChatDraft>()
    expect(putDraft(empty, 'c1', null)).toBe(empty)
    const full = new Map([['c1', draft]])
    expect(putDraft(full, 'c1', { ...draft })).toBe(full)
  })

  it('does not change the map it gets', () => {
    const before = new Map<string, ChatDraft>()
    putDraft(before, 'c1', draft)
    expect(before.size).toBe(0)
  })
})

describe('isChatDirty', () => {
  it('is clean for a new chat with no messages', () => {
    expect(isChatDirty(null, makeEmptyEntry())).toBe(false)
  })

  it('is dirty for a saved chat', () => {
    expect(isChatDirty('c1', makeEmptyEntry())).toBe(true)
  })

  it('is dirty for a chat with a message', () => {
    expect(isChatDirty(null, { ...makeEmptyEntry(), messages: [message] })).toBe(true)
  })
})

describe('canEndChat', () => {
  const withMessage = { ...makeEmptyEntry(), messages: [message] }

  it('is false with no messages', () => {
    expect(canEndChat(makeEmptyEntry())).toBe(false)
  })

  it('is true for a chat with messages', () => {
    expect(canEndChat(withMessage)).toBe(true)
  })

  it('is false while a turn streams', () => {
    expect(canEndChat({ ...withMessage, isStreaming: true })).toBe(false)
  })

  it('is false when the chat has ended', () => {
    expect(canEndChat({ ...withMessage, chatEnded: true })).toBe(false)
  })
})

describe('chatTitle', () => {
  const conversations = [meta('c1', 'Whey for beginners'), meta('c2'), meta('c3', '   ')]

  it('is null for a new chat', () => {
    expect(chatTitle(conversations, null)).toBeNull()
  })

  it('gives the title of the open chat', () => {
    expect(chatTitle(conversations, 'c1')).toBe('Whey for beginners')
  })

  it('is null for a chat with no title or a blank title', () => {
    expect(chatTitle(conversations, 'c2')).toBeNull()
    expect(chatTitle(conversations, 'c3')).toBeNull()
  })

  it('is null for a chat that is not in the list', () => {
    expect(chatTitle(conversations, 'missing')).toBeNull()
  })
})

describe('historyRows', () => {
  const many = Array.from({ length: HISTORY_PREVIEW_COUNT + 4 }, (_, index) => meta(`c${index}`))

  it('shows the first rows and counts the rest', () => {
    const { rows, hiddenCount } = historyRows(many, false)
    expect(rows.map(row => row.chat_id)).toEqual(many.slice(0, HISTORY_PREVIEW_COUNT).map(row => row.chat_id))
    expect(hiddenCount).toBe(4)
  })

  it('shows all rows when the user asks for all', () => {
    expect(historyRows(many, true)).toEqual({ rows: many, hiddenCount: 0 })
  })

  it('hides nothing in a short list', () => {
    const few = many.slice(0, 3)
    expect(historyRows(few, false)).toEqual({ rows: few, hiddenCount: 0 })
  })
})
