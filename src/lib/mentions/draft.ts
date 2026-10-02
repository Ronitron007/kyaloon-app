import type { MentionData } from '../chat-types'
import { mentionsFromHtml } from './html'
import { MAX_MENTIONS, MAX_MESSAGE_CHARS, MESSAGE_COUNTER_FROM, MESSAGE_TOO_LONG } from './rules'
import { findSensitive, SENSITIVE_ALERT_TITLE, sensitiveAlert } from './sensitive'

export type DraftCheck =
  | { kind: 'empty' }
  | { kind: 'too_long'; message: string }
  | { kind: 'confirm'; title: string; body: string; text: string; mentions: MentionData[] }
  | { kind: 'send'; text: string; mentions: MentionData[] }

/** What Send does with the draft (spec 04b R6, R7, R8, R17, R18). Length is in UTF-16 units, as String.length counts. */
export function checkDraft(text: string, html: string): DraftCheck {
  const trimmed = text.trim()
  if (trimmed.length === 0) return { kind: 'empty' }
  if (trimmed.length > MAX_MESSAGE_CHARS) return { kind: 'too_long', message: MESSAGE_TOO_LONG }
  const mentions = mentionsFromHtml(html)
  const kinds = findSensitive(trimmed, mentions)
  if (kinds.length > 0) {
    return { kind: 'confirm', title: SENSITIVE_ALERT_TITLE, body: sensitiveAlert(kinds), text: trimmed, mentions }
  }
  return { kind: 'send', text: trimmed, mentions }
}

/** False when the field already holds 10 mentions (spec 04b R6). */
export function canStartMention(html: string): boolean {
  return mentionsFromHtml(html).length < MAX_MENTIONS
}

function grouped(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** The counter from 7,500 characters on, for example "7,600 / 8,000". Null below that. */
export function counterLabel(length: number): string | null {
  if (length < MESSAGE_COUNTER_FROM) return null
  return `${grouped(length)} / ${grouped(MAX_MESSAGE_CHARS)}`
}
