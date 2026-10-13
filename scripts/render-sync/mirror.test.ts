import { describe, expect, it } from 'vitest'
import { MIRROR_FILES, mirrorSource, sha256 } from './mirror.mts'

const schemaFile = MIRROR_FILES[0]
const fixtureFile = MIRROR_FILES[2]

describe('mirrorSource', () => {
  it('strips every comment and drops the .js from relative imports', async () => {
    const upstream = [
      "import { z } from 'zod'",
      "import { UNIVERSALS, type UniversalId } from './universals.js'",
      '',
      '// THE FRONTEND CONTRACT.',
      'const STATUS = z.enum([\'ok\'])   // five members',
      '',
      '/** The one value shape. */',
      'export const ValueSchema = z.object({ status: STATUS })',
      '',
    ].join('\n')
    expect(await mirrorSource(upstream, schemaFile)).toBe(
      [
        "import { z } from 'zod'",
        "import { UNIVERSALS, type UniversalId } from './universals'",
        '',
        "const STATUS = z.enum(['ok'])",
        '',
        'export const ValueSchema = z.object({ status: STATUS })',
        '',
      ].join('\n'),
    )
  })

  it('copies a fixture byte for byte', async () => {
    const json = '{ "page": { "x": "// not a comment" } }\n'
    expect(await mirrorSource(json, fixtureFile)).toBe(json)
  })

  it('hashes with sha256 hex', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})
