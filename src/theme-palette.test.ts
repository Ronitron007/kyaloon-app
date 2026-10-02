import { describe, expect, it } from 'vitest'
import css from '../global.css?raw'

function escape(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function declares(name: string, value: string): boolean {
  return new RegExp(`${escape(name)}:\\s*${escape(value)};`, 'i').test(css)
}

/** Spec 04c, table 5.1: HeroUI variable and Kyaloon value (light theme). */
const LIGHT: Array<[string, string]> = [
  ['--background', '#F6F3EA'],
  ['--foreground', '#1C1C1A'],
  ['--surface', '#FFFFFF'],
  ['--surface-foreground', '#1C1C1A'],
  ['--overlay', '#FFFFFF'],
  ['--overlay-foreground', '#1C1C1A'],
  ['--default', '#F3F4F6'],
  ['--default-foreground', '#1C1C1A'],
  ['--muted', '#4A4A48'],
  ['--field-placeholder', '#8B8B85'],
  ['--accent', '#1B4332'],
  ['--accent-foreground', '#FFFFFF'],
  ['--success', '#769B37'],
  ['--success-foreground', '#FFFFFF'],
  ['--warning', '#8A5A12'],
  ['--warning-foreground', '#FFFFFF'],
  ['--danger', '#9B2C2C'],
  ['--danger-foreground', '#FFFFFF'],
  ['--border', '#E5E1D6'],
  ['--separator', '#E5E1D6'],
  ['--radius', '0.75rem'],
]

/** Kyaloon colors that HeroUI Native does not define (spec 04c R8, spec 04b R3). */
const EXTRA: Array<[string, string]> = [
  ['--color-score-green', '#769B37'],
  ['--color-score-gold', '#d4a843'],
  ['--color-score-orange', '#EA7A0D'],
  ['--color-score-red', '#B42625'],
  ['--color-score-green-ink', '#5B772A'],
  ['--color-score-gold-ink', '#88681F'],
  ['--color-score-orange-ink', '#A95809'],
  ['--color-score-red-ink', '#B42625'],
  ['--color-mention', '#D8F3DC'],
  ['--color-code', '#F4F0E5'],
]

describe('global.css', () => {
  it('sets every value of table 5.1', () => {
    for (const [name, value] of LIGHT) expect(declares(name, value), name).toBe(true)
  })

  it('defines the score, mention, and code colors', () => {
    for (const [name, value] of EXTRA) expect(declares(name, value), name).toBe(true)
  })

  it('imports the kit and scans its classes', () => {
    expect(css).toContain("@import 'heroui-native/styles';")
    expect(css).toContain("@source './node_modules/heroui-native/lib';")
  })

  // Spec 04c AC4: a phone in dark mode still shows the light Kyaloon colors.
  it('repeats the light values in the dark variant', () => {
    const blocks = new Map<string, string>()
    for (const match of css.matchAll(/@variant (light|dark) \{([^}]*)\}/g)) blocks.set(match[1] ?? '', match[2] ?? '')
    const light = blocks.get('light')
    expect(light).toBeTruthy()
    expect(blocks.get('dark')).toBe(light)
  })
})
