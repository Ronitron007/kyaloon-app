export const LABEL_UNITS = 120
export const TEXT_UNITS = 300
export const LANDMARK_UNITS = 40

const PAGE_LESS_THAN = '‹'
const PAGE_LEFT_BRACE = '｛'
const ELLIPSIS = '…'

export function sanitizePageText(raw: string): string {
  return raw.replace(/</g, PAGE_LESS_THAN).replace(/\{/g, PAGE_LEFT_BRACE)
}

export function cutUnits(value: string, max: number): string {
  if (value.length <= max) return value
  let end = max - 1
  if (isHighSurrogate(value.charCodeAt(end - 1))) end -= 1
  return value.slice(0, end) + ELLIPSIS
}

export function pageString(raw: string, max: number): string {
  return cutUnits(sanitizePageText(raw.toWellFormed()), max)
}

export function normalizeWhiteSpace(raw: string): string {
  return raw.replace(/[​­]/g, '').trim().replace(/\s+/g, ' ')
}

function isHighSurrogate(unit: number): boolean {
  return unit >= 0xd800 && unit <= 0xdbff
}
