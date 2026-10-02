import type { MentionData } from '../chat-types'

const MAX_LABEL = 300

function isMentionType(value: unknown): value is MentionData['type'] {
  return value === 'product' || value === 'category'
}

/** Keep items the history and the send frame can both trust. */
export function validMentionItems(items: unknown): MentionData[] {
  if (!Array.isArray(items)) return []
  const out: MentionData[] = []
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    if (typeof row.id !== 'string') continue
    if (!isMentionType(row.type)) continue
    if (typeof row.label !== 'string' || row.label.length > MAX_LABEL) continue
    out.push({ id: row.id, type: row.type, label: row.label })
  }
  return out
}

/** Read the first mentions block with v equal to 1. */
export function mentionItemsFromBlocks(content: unknown): MentionData[] {
  if (!Array.isArray(content)) return []
  for (const block of content) {
    if (!block || typeof block !== 'object') continue
    const row = block as Record<string, unknown>
    if (row.type !== 'mentions' || row.v !== 1) continue
    return validMentionItems(row.items)
  }
  return []
}
