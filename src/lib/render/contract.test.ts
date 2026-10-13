import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { LOCK_PATH, MIRROR_FILES, UPSTREAM_REPO, mirrorSource, sha256, type Lock } from '../../../scripts/render-sync/mirror.mts'
import { UNIVERSALS } from './contract/projected-page-schema'
import { parseProjectedPage } from './parse'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const read = (path: string): string => readFileSync(join(root, path), 'utf8')
const lock: Lock = JSON.parse(read(LOCK_PATH))

function pageWithLevels(levels: number[]): unknown {
  return {
    category: 'magnesium',
    pack_file: 'data/v3/packs/magnesium/pack-v1.json',
    layout_id: 'magnesium-v1',
    score_one_liner: 'A page for the contract test.',
    criteria: UNIVERSALS.map((universal, i) => ({
      universal,
      weight: i === 0 ? 0.5 : 0.1,
      level: 5,
      components: [
        { id: `meter_${universal}`, status_authored: true, kind: 'meter', level: levels[i] ?? 5, assessed: true, reference: null },
      ],
    })),
    adjustments: [],
    cost: null,
  }
}

describe('the projected page mirror', () => {
  it('pins every mirrored file to the RealDose commit in the lock', () => {
    expect(lock.repo).toBe(UPSTREAM_REPO)
    expect(lock.commit).toMatch(/^[0-9a-f]{40}$/)
    expect(lock.files.map((f) => f.local)).toEqual(MIRROR_FILES.map((f) => f.local))
    for (const file of lock.files) expect(sha256(read(file.local)), file.local).toBe(file.local_sha256)
  })

  it('holds no comment and no .js import in the mirrored source', async () => {
    for (const file of MIRROR_FILES.filter((f) => f.transform === 'strip-comments')) {
      const source = read(file.local)
      expect(await mirrorSource(source, file), file.local).toBe(source)
    }
  })

  it('keeps the six universals in the fixed order', () => {
    expect(UNIVERSALS).toEqual(['dosage', 'form', 'formulation_cofactors', 'additive_profile', 'safety_interactions', 'communication'])
  })
})

describe('parseProjectedPage', () => {
  it.each([1, 5.5, 6.5, 9.5, 10])('accepts a meter level of %s', (level) => {
    expect(parseProjectedPage(pageWithLevels([level])).criteria[0].components[0]).toMatchObject({ kind: 'meter', level })
  })

  it('refuses a level off the half-step grid or outside 1 to 10', () => {
    expect(() => parseProjectedPage(pageWithLevels([6.25]))).toThrow(/^projected page does not fit the contract: criteria\.0\.components\.0\.level/)
    expect(() => parseProjectedPage(pageWithLevels([10.5]))).toThrow(/contract/)
    expect(() => parseProjectedPage(pageWithLevels([0.5]))).toThrow(/contract/)
  })

  it('refuses a page that is not a page', () => {
    expect(() => parseProjectedPage({ category: 'x' })).toThrow(/^projected page does not fit the contract: /)
  })

  it('fills the defaults a renderer relies on', () => {
    const page = parseProjectedPage(pageWithLevels([]))
    expect(page.answer).toBeNull()
    expect(page.review).toBeNull()
    expect(page.action).toBeNull()
    expect(page.tags).toBeUndefined()
  })
})
