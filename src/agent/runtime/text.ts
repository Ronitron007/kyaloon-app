export const LABEL_UNITS = 120
export const TEXT_UNITS = 300
export const LANDMARK_UNITS = 40
export const MAX_LAYERS = 8
export const MAX_LAYER_ITEMS = 30
export const MAX_LANDMARKS = 5
export const MAX_FRAMES = 10
export const MAX_OPTIONS = 20

const PAGE_LESS_THAN = '‹'
const PAGE_LEFT_BRACE = '｛'
const ELLIPSIS = '…'
const READABLE_CHARACTER = /^[\p{Nd}\p{Sc}A-Za-z+\-−–×%½]$/u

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

export function isIconGlyph(text: string): boolean {
  const characters = Array.from(text.trim())
  return characters.length === 1 && !READABLE_CHARACTER.test(characters[0] ?? '')
}

export function wrapUnits(value: string, max: number): string[] {
  const pieces: string[] = []
  let rest = value
  while (rest.length > max) {
    let end = rest.lastIndexOf(' ', max)
    if (end < max / 2) end = isHighSurrogate(rest.charCodeAt(max - 1)) ? max - 1 : max
    pieces.push(rest.slice(0, end))
    rest = rest.slice(end).trimStart()
  }
  if (rest) pieces.push(rest)
  return pieces
}

function isHighSurrogate(unit: number): boolean {
  return unit >= 0xd800 && unit <= 0xdbff
}
