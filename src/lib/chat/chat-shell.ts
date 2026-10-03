import type { ChatEntry, ChatMetadata } from '../chat-types'

/** The unsent text of one chat. The HTML keeps the mentions (spec chat shell R19 to R22). */
export interface ChatDraft {
  html: string
  text: string
}

/** The draft key of a chat that has no chat id yet. */
export const NEW_CHAT_DRAFT_KEY = 'new'

/** The history drawer shows this many chats before "See all…" (spec chat shell R10). */
export const HISTORY_PREVIEW_COUNT = 8

export function draftKeyFor(activeChatId: string | null): string {
  return activeChatId ?? NEW_CHAT_DRAFT_KEY
}

/** Returns the same map when nothing changes, so React does not render again. */
export function putDraft(
  drafts: ReadonlyMap<string, ChatDraft>,
  key: string,
  draft: ChatDraft | null,
): ReadonlyMap<string, ChatDraft> {
  const keep = draft !== null && draft.text.trim().length > 0
  const current = drafts.get(key)
  if (!keep) {
    if (!current) return drafts
    const next = new Map(drafts)
    next.delete(key)
    return next
  }
  if (current && current.html === draft.html && current.text === draft.text) return drafts
  return new Map(drafts).set(key, draft)
}

/** Spec chat shell R5: the New chat button shows for a saved chat or a chat with messages. */
export function isChatDirty(activeChatId: string | null, entry: ChatEntry): boolean {
  return activeChatId !== null || entry.messages.length > 0
}

/** Spec chat shell R6: End chat needs messages, no turn in progress, and a chat that has not ended. */
export function canEndChat(entry: ChatEntry): boolean {
  return entry.messages.length > 0 && !entry.isStreaming && !entry.chatEnded
}

export function chatTitle(conversations: ChatMetadata[], activeChatId: string | null): string | null {
  if (!activeChatId) return null
  const title = conversations.find(conversation => conversation.chat_id === activeChatId)?.title?.trim()
  return title ? title : null
}

export function historyRows(conversations: ChatMetadata[], showAll: boolean): { rows: ChatMetadata[]; hiddenCount: number } {
  if (showAll || conversations.length <= HISTORY_PREVIEW_COUNT) return { rows: conversations, hiddenCount: 0 }
  return {
    rows: conversations.slice(0, HISTORY_PREVIEW_COUNT),
    hiddenCount: conversations.length - HISTORY_PREVIEW_COUNT,
  }
}
