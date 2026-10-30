import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../chat-types'
import { createLogger, setLogSink } from '../logger'
import { makeEmptyEntry } from './reduce-entry'
import { logTurnSettled, takeBusyDraft } from './turn-settle'

const messages: ChatMessage[] = [
  { id: 'u1', role: 'user', content: 'first', status: 'sent', turn_id: 'T1' },
  { id: 'a1', role: 'assistant', content: 'answer', status: 'sent', turn_id: 'T1' },
  { id: 'u2', role: 'user', content: 'and oat milk?', status: 'sent', turn_id: 'T2' },
]

describe('takeBusyDraft', () => {
  it('removes the rejected turn and returns its text', () => {
    const entry = { ...makeEmptyEntry(), messages, isStreaming: true }
    const taken = takeBusyDraft(entry, 'T2')
    expect(taken?.draft).toBe('and oat milk?')
    expect(taken?.entry.messages.some(message => message.turn_id === 'T2')).toBe(false)
    expect(taken?.entry.messages).toHaveLength(2)
    expect(taken?.entry.isStreaming).toBe(false)
  })

  it('returns an empty draft for non-string content', () => {
    const content = { tool_type: 'x' } as unknown as ChatMessage['content']
    const entry = { ...makeEmptyEntry(), messages: [{ role: 'user' as const, content, turn_id: 'T3' }] }
    expect(takeBusyDraft(entry, 'T3')?.draft).toBe('')
  })

  it('returns null when the turn has no user row', () => {
    expect(takeBusyDraft({ ...makeEmptyEntry(), messages }, 'T9')).toBeNull()
  })
})

describe('logTurnSettled', () => {
  function run(outcome: { turnId: string; stopped: boolean; busy: boolean }) {
    const records: Array<[string, string]> = []
    setLogSink({
      breadcrumb: (level, event) => { records.push([level, event]) },
      captureError: (_error, event) => { records.push(['error', event]) },
      captureMessage: event => { records.push(['message', event]) },
    })
    try {
      logTurnSettled(createLogger({ isDev: false, console }), outcome)
    } finally {
      setLogSink(null)
    }
    return records
  }

  it('records a stop as one info breadcrumb and no error', () => {
    expect(run({ turnId: 'T', stopped: true, busy: false })).toEqual([['info', 'chat.turn_stopped']])
  })

  it('records a busy rejection', () => {
    expect(run({ turnId: 'T', stopped: false, busy: true })).toEqual([['info', 'chat.turn_busy']])
  })

  it('records nothing for a normal turn', () => {
    expect(run({ turnId: 'T', stopped: false, busy: false })).toEqual([])
  })
})
