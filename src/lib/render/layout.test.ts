import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { layoutFor, narrowLayout } from './layout'

const componentsDir = fileURLToPath(new URL('../../components/render/', import.meta.url))

describe('layoutFor', () => {
  it('reads a phone card as narrow and the wide story frame as wide', () => {
    expect(layoutFor(336)).toEqual({ width: 336, roomy: false, wide: false })
    expect(layoutFor(400)).toEqual({ width: 400, roomy: true, wide: false })
    expect(layoutFor(630)).toEqual({ width: 630, roomy: true, wide: true })
  })

  it('keeps a member panel narrow at any width', () => {
    expect(narrowLayout(630)).toEqual({ width: 630, roomy: false, wide: false })
  })
})

describe('the render components', () => {
  const files = readdirSync(componentsDir).filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'))

  it('take every color from a global.css token, never from a hex literal', () => {
    expect(files.length).toBeGreaterThan(10)
    for (const file of files) {
      expect(readFileSync(join(componentsDir, file), 'utf8'), file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    }
  })
})
