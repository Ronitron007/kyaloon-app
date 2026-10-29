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

const GLASS_LIGHT: Array<[string, string]> = [
  ['--glass', 'rgba(251, 249, 244, 0.82)'],
  ['--glass-strong', 'rgba(251, 249, 244, 0.9)'],
  ['--glass-accent', 'rgba(27, 67, 50, 0.9)'],
  ['--glass-tint', 'rgba(246, 243, 234, 0.35)'],
  ['--glass-solid', '#FFFFFF'],
  ['--glass-foreground', '#1C1C1A'],
  ['--glass-muted', '#55534D'],
  ['--glass-placeholder', '#615F59'],
  ['--glass-accent-foreground', '#FFFFFF'],
  ['--glass-highlight', 'rgba(255, 255, 255, 0.7)'],
  ['--glass-edge', 'rgba(28, 28, 26, 0.1)'],
  ['--glass-edge-contrast', '#8F8A7C'],
  ['--glass-dim', 'rgba(0, 0, 0, 0.35)'],
  ['--glass-shadow', '0 6px 20px 0 rgba(28, 28, 26, 0.12), 0 1px 2px 0 rgba(28, 28, 26, 0.06)'],
]

const GLASS_DARK: Array<[string, string]> = [
  ['--glass', 'rgba(27, 30, 26, 0.84)'],
  ['--glass-strong', 'rgba(27, 30, 26, 0.92)'],
  ['--glass-accent', 'rgba(143, 207, 166, 0.92)'],
  ['--glass-tint', 'rgba(18, 20, 17, 0.4)'],
  ['--glass-solid', '#1B1E1A'],
  ['--glass-foreground', '#EEEBE2'],
  ['--glass-muted', '#B2AEA3'],
  ['--glass-placeholder', '#A19D93'],
  ['--glass-accent-foreground', '#0B2216'],
  ['--glass-highlight', 'rgba(255, 255, 255, 0.1)'],
  ['--glass-edge', 'rgba(0, 0, 0, 0.4)'],
  ['--glass-edge-contrast', '#6A6F67'],
  ['--glass-dim', 'rgba(0, 0, 0, 0.35)'],
  ['--glass-shadow', '0 8px 24px 0 rgba(0, 0, 0, 0.45)'],
]

const GLASS_THEME_ALIASES: string[] = [
  '--color-glass', '--color-glass-strong', '--color-glass-accent', '--color-glass-solid',
  '--color-glass-foreground', '--color-glass-muted', '--color-glass-placeholder',
  '--color-glass-accent-foreground', '--color-glass-edge', '--color-glass-edge-contrast',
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

  it('declares the glass tokens in the light variant', () => {
    const light = variantBlock('light')
    for (const [name, value] of GLASS_LIGHT) expect(declaresIn(light, name, value), name).toBe(true)
  })

  it('declares the glass tokens in the dark variant', () => {
    const dark = variantBlock('dark')
    for (const [name, value] of GLASS_DARK) expect(declaresIn(dark, name, value), name).toBe(true)
  })

  it('exposes the glass tokens as @theme inline color aliases', () => {
    for (const name of GLASS_THEME_ALIASES) {
      expect(new RegExp(`${escape(name)}:\\s*var\\(${escape(name.replace('--color-', '--'))}\\);`).test(css), name).toBe(true)
    }
  })
})
