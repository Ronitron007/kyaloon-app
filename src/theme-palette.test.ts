import { describe, expect, it } from 'vitest'
import css from '../global.css?raw'

function escape(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function declaresIn(block: string, name: string, value: string): boolean {
  return new RegExp(`${escape(name)}:\\s*${escape(value)};`, 'i').test(block)
}

function declares(name: string, value: string): boolean {
  return new RegExp(`${escape(name)}:\\s*${escape(value)};`, 'i').test(css)
}

function variantBlock(mode: 'light' | 'dark'): string {
  const blocks = new Map<string, string>()
  for (const match of css.matchAll(/@variant (light|dark) \{([^}]*)\}/g)) blocks.set(match[1] ?? '', match[2] ?? '')
  const block = blocks.get(mode)
  expect(block).toBeTruthy()
  return block ?? ''
}

const LIGHT: Array<[string, string]> = [
  ['--background', '#F6F3EA'],
  ['--foreground', '#1C1C1A'],
  ['--surface', '#FFFFFF'],
  ['--surface-foreground', '#1C1C1A'],
  ['--surface-secondary', '#EFEBE0'],
  ['--overlay', '#FFFFFF'],
  ['--overlay-foreground', '#1C1C1A'],
  ['--default', '#EFEBE0'],
  ['--default-foreground', '#1C1C1A'],
  ['--muted', '#55534D'],
  ['--field-placeholder', '#706E67'],
  ['--field-border', '#8F8A7C'],
  ['--accent', '#1B4332'],
  ['--accent-foreground', '#FFFFFF'],
  ['--secondary', '#DCE9DF'],
  ['--secondary-foreground', '#1B4332'],
  ['--success', '#3F6E1F'],
  ['--success-foreground', '#FFFFFF'],
  ['--warning', '#8A5A12'],
  ['--warning-foreground', '#FFFFFF'],
  ['--danger', '#9B2C2C'],
  ['--danger-foreground', '#FFFFFF'],
  ['--border', '#E5E1D6'],
  ['--separator', '#DDD8CB'],
  ['--radius', '0.75rem'],
]

const DARK: Array<[string, string]> = [
  ['--background', '#121411'],
  ['--foreground', '#EEEBE2'],
  ['--surface', '#1B1E1A'],
  ['--muted', '#B2AEA3'],
  ['--accent', '#8FCFA6'],
  ['--accent-foreground', '#0B2216'],
  ['--secondary', '#22392B'],
  ['--secondary-foreground', '#CFE7D7'],
  ['--field-border', '#6A6F67'],
  ['--success', '#A3C966'],
  ['--danger', '#F2A097'],
  ['--border', '#2F342E'],
  ['--separator', '#3A4039'],
]

const EXTRA_LIGHT: Array<[string, string]> = [
  ['--color-score-green', '#769B37'],
  ['--color-score-gold', '#D4A843'],
  ['--color-score-orange', '#EA7A0D'],
  ['--color-score-red', '#B42625'],
  ['--color-score-green-ink', '#4E6B1F'],
  ['--color-score-gold-ink', '#80611A'],
  ['--color-score-orange-ink', '#A35407'],
  ['--color-score-red-ink', '#B42625'],
  ['--color-mention', '#DCE9DF'],
  ['--color-code', '#F4F0E5'],
]

const EXTRA_DARK: Array<[string, string]> = [
  ['--color-score-green-ink', '#A3C966'],
  ['--color-mention', '#22392B'],
  ['--color-code', '#242823'],
]

describe('global.css', () => {
  it('sets every value of table 5.1 (light)', () => {
    for (const [name, value] of LIGHT) expect(declares(name, value), name).toBe(true)
  })

  it('defines the score, mention, and code colors (light)', () => {
    for (const [name, value] of EXTRA_LIGHT) expect(declares(name, value), name).toBe(true)
  })

  it('imports the kit and scans its classes', () => {
    expect(css).toContain("@import 'heroui-native/styles';")
    expect(css).toContain("@source './node_modules/heroui-native/lib';")
  })

  it('declares Forest & Cream dark values in the dark variant', () => {
    const dark = variantBlock('dark')
    for (const [name, value] of DARK) expect(declaresIn(dark, name, value), name).toBe(true)
    for (const [name, value] of EXTRA_DARK) expect(declaresIn(dark, name, value), name).toBe(true)
  })
})
