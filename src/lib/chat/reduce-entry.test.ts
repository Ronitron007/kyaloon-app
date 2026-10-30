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

describe('the answer card (render_answer_card)', () => {
  const card = {
    find_id: 'find_1',
    outcome: 'no_fit',
    headline: 'No product meets everything you asked for.',
    items: [],
    left_out: [{ reason: 'over ₹2,000', count: 7 }],
    notes: [],
  }

  it('a live render_answer_card takes the place of its skeleton as one answer_card with the parsed card', () => {
    let entry = reduceEntry(makeEmptyEntry(), { type: 'render_start', tool_use_id: 'a1', component: 'render_answer_card', seq: 7 }, T)
    entry = reduceEntry(entry, { type: 'render', tool_use_id: 'a1', component: 'render_answer_card', input: card, seq: 7 }, T)
    expect(entry.messages.map(message => message.content)).toStrictEqual([{ tool_type: 'answer_card', tool_use_id: 'a1', card }])
  })

  it('a live render_answer_card that fails RenderAnswerCardInput gives an answer_card with card null', () => {
    const entry = reduceEntry(makeEmptyEntry(), { type: 'render', tool_use_id: 'a1', component: 'render_answer_card', input: { ...card, outcome: 'maybe' }, seq: 7 }, T)
    expect(entry.messages.map(message => message.content)).toStrictEqual([{ tool_type: 'answer_card', tool_use_id: 'a1', card: null }])
  })
})

describe('product render streaming', () => {
  it('stops the skeleton on product_render cards of the finished turn only', () => {
    const other = reduceEntry(makeEmptyEntry(), { type: 'render_start', tool_use_id: 'other', component: 'render_products', seq: 2 }, 'turn-other')
    const otherCard = other.messages[0]
    let entry = withMessages([otherCard, localUser])
    entry = reduceEntry(entry, { type: 'render_start', tool_use_id: 'p1', component: 'render_products', seq: 5 }, T)
    entry = reduceEntry(entry, { type: 'done', version: 9 }, T)
    expect(entry.version).toBe(9)
    expect(entry.messages[0]).toBe(otherCard)
    expect(entry.messages[0]?.content).toMatchObject({ tool_type: 'product_render', tool_use_id: 'other', streaming: true })
    expect(entry.messages[2]?.content).toMatchObject({ tool_type: 'product_render', tool_use_id: 'p1', products: [], streaming: false })
  })

  it('stops the skeleton when the turn ends with an error', () => {
    let entry = withMessages([localUser])
    entry = reduceEntry(entry, { type: 'render_start', tool_use_id: 'p1', component: 'render_products', seq: 5 }, T)
    entry = reduceEntry(entry, { type: 'error', message: 'boom', recoverable: false }, T)
    expect(entry.messages[1]?.content).toMatchObject({ tool_type: 'product_render', tool_use_id: 'p1', streaming: false })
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

describe('stopped turns', () => {
  const user: ChatMessage = { id: 'u1', role: 'user', content: 'hi', status: 'sent', turn_id: T }

  it('keeps the streamed text and marks the last assistant text row stopped', () => {
    let entry = reduceEntry(withMessages([user]), { type: 'text', text: 'Hello wor', append: true }, T)
    entry = reduceEntry(entry, { type: 'done', version: 2, stopped: true }, T)
    const assistant = entry.messages.filter(message => message.role === 'assistant')
    expect(assistant).toHaveLength(1)
    expect(assistant[0].content).toBe('Hello wor')
    expect(assistant[0].stopped).toBe(true)
    expect(entry.messages.find(message => message.role === 'user')?.status).toBe('sent')
  })

  it('appends an empty stopped assistant row when the turn has no text', () => {
    const entry = reduceEntry(withMessages([user]), { type: 'done', version: 2, stopped: true }, T)
    const last = entry.messages[entry.messages.length - 1]
    expect(last).toMatchObject({ role: 'assistant', content: '', stopped: true, turn_id: T })
    expect(entry.messages[0].status).toBe('sent')
  })

  it('does not mark any row on a plain done event', () => {
    let entry = reduceEntry(withMessages([user]), { type: 'text', text: 'Hello', append: true }, T)
    entry = reduceEntry(entry, { type: 'done', version: 2 }, T)
    expect(entry.messages.some(message => message.stopped)).toBe(false)
  })
})
