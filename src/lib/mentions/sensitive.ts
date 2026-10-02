import { luhn, verhoeff } from 'cdigit'
import type { MentionData } from '../chat-types'

export type SensitiveKind = 'card' | 'aadhaar' | 'pan' | 'code'

export const SENSITIVE_ALERT_TITLE = 'Send this message?'

const PHRASE: Record<SensitiveKind, string> = {
  card: 'a card number',
  aadhaar: 'an Aadhaar number',
  pan: 'a PAN',
  code: 'a one-time code or PIN',
}

const KEYWORD = /\b(one time password|verification code|passcode|upi pin|mpin|cvv|cvc|otp|pin)\b/gi
const PAN = /(?:^|[^A-Za-z0-9])([A-Za-z]{3}[ABCFGHJLPTabcfghjlpt][A-Za-z][0-9]{4}[A-Za-z])(?![A-Za-z0-9])/g
const CODE_DIGITS = /(?<!\d)\d{3,8}(?!\d)/g

function isDigit(char: string | undefined): boolean {
  return char != null && char >= '0' && char <= '9'
}

function maskMentions(text: string, mentions: MentionData[]): string {
  const labels = mentions
    .map(mention => mention.label)
    .filter(label => label.length > 0)
    .sort((a, b) => b.length - a.length)
  let masked = text
  for (const label of labels) {
    const token = `@${label}`
    masked = masked.split(token).join(' '.repeat(token.length))
  }
  return masked
}

interface DigitToken {
  digits: string
  groups: number[]
}

function digitTokens(text: string): DigitToken[] {
  const tokens: DigitToken[] = []
  let i = 0
  while (i < text.length) {
    if (!isDigit(text[i])) {
      i += 1
      continue
    }
    let digits = ''
    const groups: number[] = []
    let groupLen = 0
    while (i < text.length) {
      if (isDigit(text[i])) {
        digits += text[i]
        groupLen += 1
        i += 1
        continue
      }
      const sep = text[i]
      if ((sep === ' ' || sep === '-') && isDigit(text[i + 1]) && groupLen > 0) {
        groups.push(groupLen)
        groupLen = 0
        i += 1
        continue
      }
      break
    }
    if (groupLen > 0) groups.push(groupLen)
    tokens.push({ digits, groups })
  }
  return tokens
}

function groupParts(token: DigitToken): string[] {
  const parts: string[] = []
  let offset = 0
  for (const size of token.groups) {
    parts.push(token.digits.slice(offset, offset + size))
    offset += size
  }
  return parts
}

interface DigitSpan {
  start: number
  end: number
}

function spans(parts: string[], maxLength: number, accept: (digits: string, groups: number[]) => boolean): DigitSpan[] {
  const found: DigitSpan[] = []
  for (let start = 0; start < parts.length; start += 1) {
    let digits = ''
    const groups: number[] = []
    for (let end = start; end < parts.length; end += 1) {
      const part = parts[end] ?? ''
      digits += part
      groups.push(part.length)
      if (digits.length > maxLength) break
      if (accept(digits, groups)) found.push({ start, end: end + 1 })
    }
  }
  return found
}

function overlaps(span: DigitSpan, other: DigitSpan): boolean {
  return span.start < other.end && other.start < span.end
}

function cardSpans(parts: string[]): DigitSpan[] {
  return spans(parts, 19, digits => digits.length >= 13 && luhn.validate(digits))
}

function hasCard(text: string): boolean {
  return digitTokens(text).some(token => cardSpans(groupParts(token)).length > 0)
}

function hasAadhaar(text: string): boolean {
  for (const token of digitTokens(text)) {
    const parts = groupParts(token)
    const cards = cardSpans(parts)
    const hits = spans(parts, 12, (digits, groups) => {
      if (digits.length !== 12) return false
      const first = digits[0]
      if (first == null || first < '2' || first > '9') return false
      const plain = groups.length === 1 && groups[0] === 12
      const grouped = groups.length === 3 && groups.every(size => size === 4)
      return (plain || grouped) && verhoeff.validate(digits)
    })
    if (hits.some(hit => cards.every(card => !overlaps(hit, card)))) return true
  }
  return false
}

function hasPan(text: string): boolean {
  PAN.lastIndex = 0
  return PAN.test(text)
}

function hasCode(text: string): boolean {
  KEYWORD.lastIndex = 0
  for (const match of text.matchAll(KEYWORD)) {
    const word = match[0].toLowerCase()
    const after = text.slice((match.index ?? 0) + match[0].length)
    if (word === 'pin' && /^[\s-]*code\b/i.test(after)) continue
    CODE_DIGITS.lastIndex = 0
    for (const digits of after.matchAll(CODE_DIGITS)) {
      if ((digits.index ?? 0) >= 20) break
      return true
    }
  }
  return false
}

/** Kinds present in the text. Mention labels are not checked. */
export function findSensitive(text: string, mentions: MentionData[] = []): SensitiveKind[] {
  const masked = maskMentions(text, mentions)
  const kinds: SensitiveKind[] = []
  if (hasCard(masked)) kinds.push('card')
  if (hasAadhaar(masked)) kinds.push('aadhaar')
  if (hasPan(masked)) kinds.push('pan')
  if (hasCode(masked)) kinds.push('code')
  return kinds
}

function joinPhrases(phrases: string[]): string {
  if (phrases.length <= 1) return phrases[0] ?? ''
  if (phrases.length === 2) return `${phrases[0]} and ${phrases[1]}`
  return `${phrases.slice(0, -1).join(', ')}, and ${phrases[phrases.length - 1]}`
}

/** Body of the send alert. The title is SENSITIVE_ALERT_TITLE. */
export function sensitiveAlert(kinds: SensitiveKind[]): string {
  const phrases = kinds.map(kind => PHRASE[kind])
  return `It looks like it has ${joinPhrases(phrases)}. Kyaloon does not need this in the chat.`
}
