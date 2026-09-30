import type { ReactNode } from 'react'
import { Text, View, type TextStyle } from 'react-native'
import { useChatContext } from './ChatProvider'
import { colors } from './theme'

type InlineKind = 'bold' | 'italic' | 'code' | 'footnote'

function parseInline(text: string, base: TextStyle): ReactNode[] {
  const parts: React.ReactNode[] = []
  let remaining = text
  let key = 0

  while (remaining.length > 0) {
    const boldMatch = remaining.match(/\*\*(.+?)\*\*/)
    const italicMatch = remaining.match(/(^|[^*])\*(?!\*)([^*]+?)\*(?!\*)/)
    const codeMatch = remaining.match(/`(.+?)`/)
    const footMatch = remaining.match(/(^|[^\w])\[(\d+)\](?!\()/)

    const candidates: Array<{ type: InlineKind; index: number; length: number; inner: string }> = []
    if (boldMatch) candidates.push({ type: 'bold', index: boldMatch.index ?? 0, length: boldMatch[0].length, inner: boldMatch[1] ?? '' })
    if (italicMatch) {
      const lead = italicMatch[1] ?? ''
      candidates.push({ type: 'italic', index: (italicMatch.index ?? 0) + lead.length, length: italicMatch[0].length - lead.length, inner: italicMatch[2] ?? '' })
    }
    if (codeMatch) candidates.push({ type: 'code', index: codeMatch.index ?? 0, length: codeMatch[0].length, inner: codeMatch[1] ?? '' })
    if (footMatch) {
      const lead = footMatch[1] ?? ''
      candidates.push({ type: 'footnote', index: (footMatch.index ?? 0) + lead.length, length: footMatch[0].length - lead.length, inner: footMatch[2] ?? '' })
    }
    candidates.sort((a, b) => a.index - b.index)
    if (candidates.length === 0) {
      parts.push(remaining)
      break
    }
    const earliest = candidates[0]
    if (earliest.index > 0) parts.push(remaining.slice(0, earliest.index))
    if (earliest.type === 'bold') parts.push(<Text key={key++} style={[base, { fontWeight: '600' }]}>{earliest.inner}</Text>)
    else if (earliest.type === 'italic') parts.push(<Text key={key++} style={[base, { fontStyle: 'italic', color: colors.muted }]}>{earliest.inner}</Text>)
    else if (earliest.type === 'code') parts.push(<Text key={key++} style={[base, { fontFamily: 'monospace', backgroundColor: '#F4F0E5', fontSize: 13 }]}>{earliest.inner}</Text>)
    else parts.push(<Text key={key++} style={{ color: colors.danger, fontSize: 10, fontWeight: '700' }}>{earliest.inner}</Text>)
    remaining = remaining.slice(earliest.index + earliest.length)
  }
  return parts
}

interface FenceBlock { type: 'fence'; name: string; attrs: Record<string, string>; body: string }
interface HeadingBlock { type: 'heading'; level: 1 | 2 | 3; text: string }
interface ParagraphBlock { type: 'paragraph'; text: string }
interface ListBlock { type: 'list'; ordered: boolean; items: string[] }
interface QuoteBlock { type: 'blockquote'; text: string }
type Block = FenceBlock | HeadingBlock | ParagraphBlock | ListBlock | QuoteBlock | { type: 'blank' }

const KNOWN_FENCE_NAMES = new Set(['finding', 'note', 'dose', 'refusal', 'no_data'])

function parseFenceAttrs(attrString: string): { attrs: Record<string, string>; trailingBody: string } {
  const attrs: Record<string, string> = {}
  const re = /(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\}|(\S+))/g
  let match: RegExpExecArray | null
  let lastEnd = 0
  while ((match = re.exec(attrString)) !== null) {
    attrs[match[1]] = (match[2] ?? match[3] ?? match[4] ?? match[5] ?? '').trim()
    lastEnd = match.index + match[0].length
  }
  return { attrs, trailingBody: attrString.slice(lastEnd).trim() }
}

function normalizeFenceLines(rawLines: string[]): string[] {
  const out: string[] = []
  for (const line of rawLines) {
    if (line.trim().startsWith(':::')) {
      out.push(line)
      continue
    }
    const re = /:::(\w+)/g
    let match: RegExpExecArray | null
    let splitIdx = -1
    while ((match = re.exec(line)) !== null) {
      if (KNOWN_FENCE_NAMES.has(match[1])) {
        splitIdx = match.index
        break
      }
    }
    if (splitIdx > 0) {
      out.push(line.slice(0, splitIdx))
      out.push(line.slice(splitIdx))
    } else {
      out.push(line)
    }
  }
  return out
}

function tokenize(content: string): Block[] {
  const lines = normalizeFenceLines(content.split('\n'))
  const blocks: Block[] = []
  let index = 0
  while (index < lines.length) {
    const trimmed = lines[index].trim()
    if (trimmed === '') {
      blocks.push({ type: 'blank' })
      index++
      continue
    }
    const fenceOpen = trimmed.match(/^:::\s*(\w+)\s*(.*)$/)
    if (fenceOpen) {
      const name = fenceOpen[1]
      const { attrs, trailingBody } = parseFenceAttrs(fenceOpen[2] ?? '')
      const bodyLines: string[] = []
      if (trailingBody) bodyLines.push(trailingBody)
      index++
      while (index < lines.length && lines[index].trim() !== ':::') {
        bodyLines.push(lines[index])
        index++
      }
      if (index < lines.length && lines[index].trim() === ':::') index++
      blocks.push({ type: 'fence', name, attrs, body: bodyLines.join('\n').trim() })
      continue
    }
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)/)
    if (headingMatch) {
      blocks.push({ type: 'heading', level: headingMatch[1].length as 1 | 2 | 3, text: headingMatch[2] })
      index++
      continue
    }
    if (/^>\s+/.test(trimmed)) {
      const quoteLines: string[] = []
      while (index < lines.length && /^>\s+/.test(lines[index].trim())) {
        quoteLines.push(lines[index].trim().replace(/^>\s+/, ''))
        index++
      }
      blocks.push({ type: 'blockquote', text: quoteLines.join(' ') })
      continue
    }
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = []
      while (index < lines.length && /^[-*]\s+/.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^[-*]\s+/, ''))
        index++
      }
      blocks.push({ type: 'list', ordered: false, items })
      continue
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = []
      while (index < lines.length && /^\d+\.\s+/.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^\d+\.\s+/, ''))
        index++
      }
      blocks.push({ type: 'list', ordered: true, items })
      continue
    }
    const paragraphLines = [trimmed]
    index++
    while (
      index < lines.length
      && lines[index].trim() !== ''
      && !/^(#{1,3}\s|:::|[-*]\s|>\s|\d+\.\s)/.test(lines[index].trim())
    ) {
      paragraphLines.push(lines[index].trim())
      index++
    }
    blocks.push({ type: 'paragraph', text: paragraphLines.join(' ') })
  }
  return blocks
}

const bodyStyle: TextStyle = { fontSize: 16, lineHeight: 24, color: colors.ink }

function Card({ label, body, action }: { label: string; body: string; action?: { title: string; onPress: () => void } }) {
  return (
    <View style={{ marginVertical: 8, padding: 14, borderRadius: 10, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.line, gap: 8 }}>
      <Text style={{ fontSize: 10, letterSpacing: 1.2, textTransform: 'uppercase', color: colors.faint }}>{label}</Text>
      <Text style={{ fontSize: 15, lineHeight: 22, color: colors.muted }}>{body}</Text>
      {action ? (
        <Text onPress={action.onPress} style={{ color: colors.brand, fontWeight: '700', marginTop: 4 }}>{action.title}</Text>
      ) : null}
    </View>
  )
}

export function ChatMarkdown({ content }: { content: string }) {
  const { sendMessage } = useChatContext()
  const blocks = tokenize(content)
  let lastH2: string | null = null
  return (
    <View>
      {blocks.map((block, index) => {
        if (block.type === 'blank') return null
        if (block.type === 'heading') {
          if (block.level === 2) lastH2 = block.text
          const sources = block.level === 2 && /^sources?\b/i.test(block.text)
          return (
            <Text key={index} style={{
              marginTop: block.level === 1 ? 4 : 14,
              marginBottom: 6,
              color: sources ? colors.faint : block.level === 1 ? colors.ink : colors.brand,
              fontSize: block.level === 1 ? 26 : block.level === 3 ? 15 : 12,
              fontWeight: block.level === 1 ? '500' : '700',
              letterSpacing: block.level === 2 ? 1.4 : 0,
              textTransform: block.level === 2 ? 'uppercase' : 'none',
            }}>
              {parseInline(block.text, bodyStyle)}
            </Text>
          )
        }
        if (block.type === 'fence' || block.type === 'blockquote') {
          if (block.type === 'blockquote' || block.name === 'finding') {
            return <Card key={index} label="Key finding" body={block.type === 'blockquote' ? block.text : block.body} />
          }
          if (block.name === 'note') return <Card key={index} label="Note" body={block.body} />
          if (block.name === 'dose') {
            return <Card key={index} label={block.attrs.label || 'Dose'} body={[block.attrs.value, block.body].filter(Boolean).join('\n')} />
          }
          if (block.name === 'refusal') {
            return (
              <Card
                key={index}
                label="Out of scope"
                body={block.body}
                action={block.attrs.pivot_to ? { title: block.attrs.pivot_to, onPress: () => sendMessage(block.attrs.pivot_to) } : undefined}
              />
            )
          }
          if (block.name === 'no_data') return <Card key={index} label={block.attrs.target || 'No data yet'} body={block.body} />
          return <Text key={index} style={[bodyStyle, { fontStyle: 'italic', color: colors.muted, marginVertical: 6 }]}>{block.body}</Text>
        }
        if (block.type === 'list') {
          const sources = block.ordered && lastH2 !== null && /^sources?\b/i.test(lastH2)
          return (
            <View key={index} style={{ marginVertical: 6, gap: 4, borderLeftWidth: block.ordered ? 0 : 2, borderLeftColor: colors.line, paddingLeft: block.ordered ? 0 : 12 }}>
              {block.items.map((item, itemIndex) => (
                <Text key={itemIndex} style={[bodyStyle, sources ? { fontSize: 12, color: colors.muted } : null]}>
                  {block.ordered ? `${itemIndex + 1}. ` : '→ '}
                  {parseInline(item, bodyStyle)}
                </Text>
              ))}
            </View>
          )
        }
        return (
          <Text key={index} style={[bodyStyle, { marginBottom: 10 }]}>
            {parseInline(block.text, bodyStyle)}
          </Text>
        )
      })}
    </View>
  )
}
