import type { MentionData } from '../chat-types'

const MAX_LABEL = 300

function isMentionType(value: unknown): value is MentionData['type'] {
  return value === 'product' || value === 'category'
}

export function validMentionItems(items: unknown): MentionData[] {
  if (!Array.isArray(items)) return []
  const out: MentionData[] = []
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    if (typeof row.id !== 'string' || row.id.length === 0) continue
    if (!isMentionType(row.type)) continue
    if (typeof row.label !== 'string' || row.label.length === 0 || row.label.length > MAX_LABEL) continue
    out.push({ id: row.id, type: row.type, label: row.label })
  }
  return out
}

export function uniqueMentions(items: MentionData[], max: number = Number.POSITIVE_INFINITY): MentionData[] {
  const seen = new Set<string>()
  const out: MentionData[] = []
  for (const item of items) {
    if (out.length >= max) break
    const key = `${item.type}:${item.id}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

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
