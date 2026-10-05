import { describe, expect, it } from 'vitest'
import { CONTRACT_MAJOR, CONTRACT_NAME, canonicalJson, runContractFixture, schemaNames } from './agent-contracts'

const PREFIX = './contracts/'
const LOCK = 'contracts.lock.json'
const raw = import.meta.glob<string>('./contracts/**/*', { eager: true, import: 'default', query: '?raw' })
const files = new Map(Object.entries(raw).map(([path, text]) => [path.slice(PREFIX.length), text] as const))
const lock = JSON.parse(files.get(LOCK) ?? '{}') as { name: string; major: number; hash: string; files: Record<string, string> }

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

describe('agent-contracts mirror (C1)', () => {
  it('names this contract', () => {
    expect([lock.name, lock.major]).toEqual([CONTRACT_NAME, CONTRACT_MAJOR])
  })

  it('every file matches the lock, and the content hash matches (spec 3.3)', async () => {
    const map: Record<string, string> = {}
    const paths = [...files.keys()].filter((path) => path !== LOCK).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    for (const path of paths) {
      const text = files.get(path) ?? ''
      expect(text.includes('\r'), `${path} has a CR byte`).toBe(false)
      map[path] = await sha256(text)
    }
    expect(map).toEqual(lock.files)
    expect(`sha256:${await sha256(canonicalJson({ name: CONTRACT_NAME, major: CONTRACT_MAJOR, files: map }))}`).toBe(lock.hash)
  })
})

describe('agent-contracts fixtures (C2)', () => {
  // JSON.parse keeps a "__proto__" key as data. A JSON module import would not.
  const fixtures = [...files]
    .filter(([path]) => path.startsWith('examples/'))
    .flatMap(([, text]) => JSON.parse(text) as Array<{ fixture_id: string }>)

  it('loads the corpus', () => {
    expect(fixtures.length).toBeGreaterThan(500)
    expect(schemaNames().length).toBeGreaterThan(150)
  })

  it.each(fixtures.map((fixture) => [fixture.fixture_id, fixture] as const))('%s', (_id, fixture) => {
    expect(runContractFixture(fixture).problems).toEqual([])
  })
})
