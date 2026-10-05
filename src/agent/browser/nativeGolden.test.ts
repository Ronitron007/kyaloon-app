import { describe, expect, it } from 'vitest'
import { parseContract, schemaNames } from '../agent-contracts'

// modules/agent-browser/golden/ holds replies that the Swift logic writes (`swift run logic-checks`).
// The file name starts with the node 06 schema name. Every file must pass that schema.
const raw = import.meta.glob<string>('../../../modules/agent-browser/golden/*.json', { eager: true, import: 'default', query: '?raw' })
const files = Object.entries(raw).map(([path, text]) => [path.split('/').pop() ?? path, text] as const)
const schemas = schemaNames()

describe('node 12 golden replies (Swift output against agent-contracts@1)', () => {
  it('has the golden files', () => {
    expect(files.length).toBeGreaterThanOrEqual(19)
  })

  it.each(files)('%s passes its schema', (file, text) => {
    const schema = schemas.find((name) => name === file.split('.')[0])
    expect(schema, `${file} names an unknown schema`).toBeDefined()
    if (schema === undefined) return
    const result = parseContract(schema, JSON.parse(text))
    expect(result.ok ? [] : result.errors).toEqual([])
  })
})
