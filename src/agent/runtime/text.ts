import { normalizeWhiteSpace } from './vendor/playwright/isomorphic/stringUtils'

export const LABEL_UNITS = 120
export const TEXT_UNITS = 300
export const LANDMARK_UNITS = 40

const PAGE_LESS_THAN = '‹'
const PAGE_LEFT_BRACE = '｛'
const ELLIPSIS = '…'

export function sanitizePageText(raw: string): string {
  return raw.replace(/</g, PAGE_LESS_THAN).replace(/\{/g, PAGE_LEFT_BRACE)
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff
}

export function cutUnits(value: string, max: number): string {
  if (value.length <= max) return value
  if (max < 1) return ''
  let end = max - 1
  if (end > 0 && isHighSurrogate(value.charCodeAt(end - 1))) end -= 1
  return `${value.slice(0, end).trimEnd()}${ELLIPSIS}`
}

export function pageString(raw: string, max: number): string {
  return cutUnits(sanitizePageText(normalizeWhiteSpace(raw).toWellFormed()), max)
}
