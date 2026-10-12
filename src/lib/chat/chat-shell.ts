import type { ChatEntry, ChatMetadata } from '../chat-types'

export interface ChatDraft {
  html: string
  text: string
}

export const NEW_CHAT_DRAFT_KEY = 'new'

export const HISTORY_PREVIEW_COUNT = 8

export function draftKeyFor(activeChatId: string | null): string {
  return activeChatId ?? NEW_CHAT_DRAFT_KEY
}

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

export function isChatDirty(activeChatId: string | null, entry: ChatEntry): boolean {
  return activeChatId !== null || entry.messages.length > 0
}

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
