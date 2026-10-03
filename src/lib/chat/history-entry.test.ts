import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../chat-types'
import { entryFromHistory } from './history-entry'

function question(submitted?: []): ChatMessage {
  return {
    id: 'q',
    role: 'tool_use',
    content: { tool_type: 'multiple_choice_questions', tool_use_id: 'q1', title: 'Pick', questions: [], ...(submitted && { submitted }) },
    status: 'sent',
  }
}

describe('entryFromHistory', () => {
  it('uses the resume cursor as the entry version and finds the open question', () => {
    const entry = entryFromHistory({ version: 9, resumeSeq: 6, messages: [question()] })
    expect({ version: entry.version, pendingToolUseId: entry.pendingToolUseId, needsReload: entry.needsReload, loadError: entry.loadError })
      .toEqual({ version: 6, pendingToolUseId: 'q1', needsReload: false, loadError: null })
  })

  it('has no open question when the question has answers', () => {
    expect(entryFromHistory({ version: 9, resumeSeq: 9, messages: [question([])] }).pendingToolUseId).toBeNull()
  })
})
