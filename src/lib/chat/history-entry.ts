import type { ChatEntry, ChatMessage, MultipleChoiceQuestionsContent } from '../chat-types'
import { makeEmptyEntry } from './reduce-entry'

/** The last question card that has no answers yet. */
function openQuestionId(messages: ChatMessage[]): string | null {
  const open = [...messages].reverse().find(
    message => typeof message.content !== 'string'
      && (message.content as { tool_type?: string }).tool_type === 'multiple_choice_questions'
      && (message.content as MultipleChoiceQuestionsContent).submitted === undefined,
  )
  return open && typeof open.content !== 'string'
    ? (open.content as MultipleChoiceQuestionsContent).tool_use_id
    : null
}

/** A chat entry from a decoded history. The entry version is the resume cursor. */
export function entryFromHistory(decoded: { version: number; resumeSeq: number; messages: ChatMessage[] }): ChatEntry {
  return {
    ...makeEmptyEntry(),
    version: decoded.resumeSeq,
    messages: decoded.messages,
    pendingToolUseId: openQuestionId(decoded.messages),
  }
}
