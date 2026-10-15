import { posix } from 'node:path'
import { describe, expect, it } from 'vitest'

const sources: Readonly<Record<string, string>> = {
  ...import.meta.glob<string>('/src/**/*.{ts,tsx}', { eager: true, import: 'default', query: '?raw' }),
  ...import.meta.glob<string>('/app/**/*.{ts,tsx}', { eager: true, import: 'default', query: '?raw' }),
  ...import.meta.glob<string>('/modules/**/*.{ts,tsx}', { eager: true, import: 'default', query: '?raw' }),
}

const CLIENT = '/src/agent/client/'
const INDEX = `${CLIENT}index.ts`
const NATIVE_ENTRIES = new Set([`${CLIENT}production.ts`, `${CLIENT}expo-sql.ts`])
const TESTING = `${CLIENT}testing/`

const STATIC_IMPORT = /(?:^|[\n;])\s*(?:import|export)\s+(type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?['"]([^'"\n]+)['"]/g
const DYNAMIC_IMPORT = /\b(?:require|import)\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g

interface Edge {
  readonly from: string
  readonly specifier: string
  readonly target: string | null
  readonly typeOnly: boolean
}

function resolve(from: string, specifier: string): string | null {
  const base = specifier.startsWith('@/') ? `/src/${specifier.slice(2)}` : specifier.startsWith('.') ? posix.join(posix.dirname(from), specifier) : null
  if (base === null) return null
  const found = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((candidate) => sources[candidate] !== undefined)
  return found ?? (base.endsWith('.json') ? base : `unresolved:${base}`)
}

function edgesOf(from: string): Edge[] {
  const text = sources[from] ?? ''
  const edges: Edge[] = []
  for (const match of text.matchAll(STATIC_IMPORT)) {
    const specifier = match[2] ?? ''
    edges.push({ from, specifier, target: resolve(from, specifier), typeOnly: match[1] !== undefined })
  }
  for (const match of text.matchAll(DYNAMIC_IMPORT)) {
    const specifier = match[1] ?? ''
    edges.push({ from, specifier, target: resolve(from, specifier), typeOnly: false })
  }
  return edges
}

const EDGES = Object.keys(sources).flatMap(edgesOf)

function isTest(path: string): boolean {
  return /\.test\.tsx?$/.test(path)
}

function describeEdge(edge: Edge): string {
  return `${edge.from} -> ${edge.specifier}`
}

function runtimeClosure(entry: string): { readonly files: Set<string>; readonly packages: Set<string> } {
  const files = new Set<string>([entry])
  const packages = new Set<string>()
  const queue = [entry]
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    for (const edge of edgesOf(file)) {
      if (edge.typeOnly) continue
      if (edge.target === null) packages.add(edge.specifier)
      else if (!files.has(edge.target)) {
        files.add(edge.target)
        if (sources[edge.target] !== undefined) queue.push(edge.target)
      }
    }
  }
  return { files, packages }
}

describe('the agent client module boundary (N21-D36)', () => {
  it('the import scan sees the known edges into the client folder', () => {
    const known = EDGES.filter((edge) => edge.target?.startsWith(CLIENT) === true && !edge.from.startsWith(CLIENT)).map(describeEdge)
    expect(known).toEqual(expect.arrayContaining(['/src/lib/chat-api.ts -> ../agent/client', '/src/agent/lab/AgentLab.tsx -> ../client/expo-sql', '/app/_layout.tsx -> ../src/agent/client/production']))
  })

  it('boundary: no file outside src/agent/client imports a file inside it other than index.ts', () => {
    const allowed = (target: string) => target === INDEX || NATIVE_ENTRIES.has(target) || target.startsWith(TESTING)
    const broken = EDGES.filter((edge) => !edge.from.startsWith(CLIENT) && edge.target !== null && edge.target.startsWith(CLIENT) && !allowed(edge.target))
    expect(broken.map(describeEdge)).toEqual([])
  })

  it('boundary: only files under app/ and src/agent/lab/, and tests that mock the native module, import production.ts or expo-sql.ts', () => {
    const broken = EDGES.filter(
      (edge) => edge.target !== null && NATIVE_ENTRIES.has(edge.target) && !NATIVE_ENTRIES.has(edge.from) && !isTest(edge.from) && !edge.from.startsWith('/app/') && !edge.from.startsWith('/src/agent/lab/'),
    )
    expect(broken.map(describeEdge)).toEqual([])
  })

  it('boundary: only tests, the lab worker and scripts/agent-lab import src/agent/client/testing/', () => {
    const broken = EDGES.filter((edge) => edge.target?.startsWith(TESTING) === true && !isTest(edge.from) && !edge.from.startsWith(TESTING))
    expect(broken.map(describeEdge)).toEqual([])
  })

  it('boundary: index.ts imports no native module, expo-sqlite or production.ts', () => {
    const { files, packages } = runtimeClosure(INDEX)
    expect(files.has(`${CLIENT}agentClient.ts`)).toBe(true)
    expect([...files].filter((file) => NATIVE_ENTRIES.has(file) || file.startsWith('/modules/') || file.startsWith('unresolved:') || file.startsWith(TESTING))).toEqual([])
    expect([...packages].sort()).toEqual(['zod/v4'])
  })
})
