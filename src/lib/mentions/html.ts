import type { MentionData } from '../chat-types'
import { uniqueMentions, validMentionItems } from './items'

const MENTION_TAG = /<mention\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi
const ATTR = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

function decodeAttr(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|quot|apos|lt|gt|nbsp);/g, entity => {
    switch (entity) {
      case '&amp;': return '&'
      case '&quot;': return '"'
      case '&apos;': return "'"
      case '&lt;': return '<'
      case '&gt;': return '>'
      case '&nbsp;': return '\u00A0'
      default: {
        const hex = /^&#x([0-9a-fA-F]+);$/.exec(entity)
        const dec = /^&#(\d+);$/.exec(entity)
        const code = hex ? Number.parseInt(hex[1] ?? '', 16) : dec ? Number.parseInt(dec[1] ?? '', 10) : Number.NaN
        if (!Number.isFinite(code) || code < 0 || code > 0x10FFFF) return entity
        return String.fromCodePoint(code)
      }
    }
  })
}

function readAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const match of source.matchAll(ATTR)) {
    const name = match[1]
    const value = match[2] ?? match[3] ?? ''
    if (name) attrs[name] = decodeAttr(value)
  }
  return attrs
}

/**
 * Read mention tags from the editor HTML.
 * One item per tag, in text order. The label is the text attribute without the leading @.
 */
export function mentionsFromHtml(html: string): MentionData[] {
  const raw: MentionData[] = []
  for (const match of html.matchAll(MENTION_TAG)) {
    const attrs = readAttrs(match[1] ?? '')
    const id = attrs['data-id']
    const type = attrs['data-type']
    const text = attrs.text
    if (!id || (type !== 'product' && type !== 'category') || text == null) continue
    const label = text.startsWith('@') ? text.slice(1) : text
    raw.push({ id, type, label })
  }
  return uniqueMentions(validMentionItems(raw))
}

function escapeText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, '&quot;')
}

function isWordChar(char: string | undefined): boolean {
  return char != null && /[\p{L}\p{N}_]/u.test(char)
}

function findBounded(text: string, token: string, from: number): number {
  let index = text.indexOf(token, from)
  while (index >= 0) {
    const before = !isWordChar(text[index - 1])
    const after = index + token.length
    if (before && !isWordChar(text[after])) return index
    index = text.indexOf(token, index + 1)
  }
  return -1
}

function paragraphs(inline: string): string {
  if (inline.length === 0) return '<html>\n<p></p>\n</html>'
  const lines = inline.split('\n').map(line => (line.length > 0 ? `<p>${line}</p>` : '<br>'))
  return `<html>\n${lines.join('\n')}\n</html>`
}

function mentionTag(mention: MentionData): string {
  const shown = `@${mention.label}`
  return `<mention text="${escapeAttr(shown)}" indicator="@" data-id="${escapeAttr(mention.id)}" data-type="${mention.type}">${escapeText(shown)}</mention>`
}

/**
 * Build the HTML a sent bubble can give to EnrichedText.
 * Mentions are applied in list order. Each @label must stand on its own.
 */
export function htmlForMentions(text: string, mentions: MentionData[]): string {
  let html = ''
  let cursor = 0
  for (const mention of mentions) {
    if (mention.label.length === 0) continue
    const at = findBounded(text, `@${mention.label}`, cursor)
    if (at < 0) continue
    html += escapeText(text.slice(cursor, at))
    html += mentionTag(mention)
    cursor = at + mention.label.length + 1
  }
  html += escapeText(text.slice(cursor))
  return paragraphs(html)
}
