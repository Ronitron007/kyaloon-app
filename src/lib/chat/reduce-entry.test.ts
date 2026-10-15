import { describe, expect, it } from 'vitest'
import type { ChatEntry, ChatMessage } from '../chat-types'
import { makeEmptyEntry, reduceEntry, reduceRunEvent } from './reduce-entry'

const T = 'turn-now'

function withMessages(messages: ChatMessage[], pendingToolUseId: string | null = null): ChatEntry {
  return { ...makeEmptyEntry(), messages, pendingToolUseId }
}

const history: ChatMessage = { id: 'h1', role: 'assistant', content: 'old answer', status: 'sent', seq: 3 }
const localUser: ChatMessage = { id: 'u1', role: 'user', content: 'new question', status: 'sending', turn_id: T }

describe('row seqs in live state', () => {
  it('tags a live bubble and a live card with the row seq', () => {
    let entry = reduceEntry(makeEmptyEntry(), { type: 'text', text: 'Hel', append: true, seq: 5 }, T)
    entry = reduceEntry(entry, { type: 'render', tool_use_id: 'c1', component: 'render_products', input: {}, seq: 5 }, T)
    expect(entry.messages.map(message => message.seq)).toEqual([5, 5])
  })
})

describe('rebuild', () => {
  it('removes provisional content of the turn above after_seq, then takes the replayed block', () => {
    let entry = withMessages([history, localUser])
    entry = reduceEntry(entry, { type: 'text', text: 'Magnes', append: true, seq: 5 }, T)
    entry = reduceEntry(entry, { type: 'render_start', tool_use_id: 'c1', component: 'render_products', seq: 5 }, T)
    entry = reduceEntry(entry, { type: 'rebuild', after_seq: 4 }, T)
    expect(entry.messages.map(message => message.id)).toEqual(['h1', 'u1'])

    entry = reduceEntry(entry, { type: 'text', text: 'Magnesium glycinate.', seq: 5 }, T)
    const answers = entry.messages.filter(message => message.role === 'assistant' && message.turn_id === T)
    expect(answers.map(message => message.content)).toEqual(['Magnesium glycinate.'])
  })

  it('keeps content at or below after_seq, user messages, and other turns', () => {
    let entry = withMessages([history, localUser])
    entry = reduceEntry(entry, { type: 'text', text: 'settled', seq: 4 }, T)
    entry = reduceEntry(entry, { type: 'rebuild', after_seq: 4 }, T)
    expect(entry.messages.map(message => message.content)).toEqual(['old answer', 'new question', 'settled'])
  })

  it('keeps the pending human-input card, so its draft answer stays', () => {
    let entry = withMessages([localUser])
    const questions = { title: 'Pick one', questions: [{ question_text: 'Goal?', options: ['Sleep', 'Focus'] }] }
    entry = reduceEntry(entry, { type: 'render', tool_use_id: 'q1', component: 'show_multiple_choice_questions', input: questions, seq: 6 }, T)
    const cardId = entry.messages.find(message => message.role === 'tool_use')?.id
    entry = reduceEntry(entry, { type: 'rebuild', after_seq: 4 }, T)
    expect(entry.pendingToolUseId).toBe('q1')
    expect(entry.messages.find(message => message.role === 'tool_use')?.id).toBe(cardId)

    entry = reduceEntry(entry, { type: 'render', tool_use_id: 'q1', component: 'show_multiple_choice_questions', input: questions, seq: 6 }, T)
    expect(entry.messages.filter(message => message.role === 'tool_use').map(message => message.id)).toEqual([cardId])
  })
})

describe('no duplicate rows', () => {
  it('ignores content whose seq another turn or the history already shows', () => {
    const entry = withMessages([history, localUser])
    expect(reduceEntry(entry, { type: 'text', text: 'old answer', seq: 3 }, T)).toBe(entry)
    expect(reduceEntry(entry, { type: 'agent_activity', tool_use_id: 'a1', name: 'lookup', label: 'Looking up', status: 'complete', seq: 3 }, T)).toBe(entry)
    expect(reduceEntry(entry, { type: 'render', tool_use_id: 'c9', component: 'render_products', input: {}, seq: 3 }, T)).toBe(entry)
  })

  it('still applies content of the same turn with the same seq', () => {
    let entry = reduceEntry(withMessages([localUser]), { type: 'text', text: 'Hel', append: true, seq: 5 }, T)
    entry = reduceEntry(entry, { type: 'text', text: 'Hello', seq: 5 }, T)
    expect(entry.messages.filter(message => message.role === 'assistant').map(message => message.content)).toEqual(['Hello'])
  })
})

describe('reduceRunEvent (N21-D53)', () => {
  it('adds the text of a run to a loaded chat under the run turn_id, and leaves a chat that is not loaded alone', () => {
    const chats = new Map([['chat-1', withMessages([history])]])
    const next = reduceRunEvent(chats, 'chat-1', { type: 'text', text: 'Opening the product.', seq: 21 }, 'run-7')
    expect(next.get('chat-1')?.messages.map(message => [message.content, message.turn_id])).toEqual([['old answer', undefined], ['Opening the product.', 'run-7']])
    expect(reduceRunEvent(chats, 'chat-2', { type: 'text', text: 'Opening the product.', seq: 21 }, 'run-7')).toBe(chats)
  })
})
