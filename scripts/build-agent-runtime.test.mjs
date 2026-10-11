import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const script = path.join(root, 'scripts/build-agent-runtime.mjs')
const bridge = path.join(root, 'src/agent/runtime/bridge')
const contracts = path.join(root, 'src/agent/agent-contracts')
let directory

beforeAll(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'ky-runtime-build-'))
})

afterAll(() => {
  rmSync(directory, { recursive: true, force: true })
})

function run(args) {
  return spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' })
}

function checkEntry(name, source) {
  const file = path.join(directory, name)
  writeFileSync(file, source)
  return run(['--check', `--entry=${file}`])
}

describe('the runtime build script', () => {
  it('fails when a runtime file imports the typed bridge as a value, and names that file', () => {
    const result = checkEntry('uses-bridge.ts', `import { BRIDGE_VERSION } from '${bridge}'\nglobalThis.version = BRIDGE_VERSION\n`)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('the runtime bundle imports zod')
    expect(result.stderr).toContain('uses-bridge.ts -> src/agent/runtime/bridge.ts -> node_modules/zod/')
  })

  it('names every file on the way from the entry to zod', () => {
    writeFileSync(path.join(directory, 'helper.ts'), `import { SECRET_MARKER } from '${contracts}'\nexport const mark = SECRET_MARKER\n`)
    const result = checkEntry('uses-helper.ts', "import { mark } from './helper'\nglobalThis.mark = mark\n")
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(
      /uses-helper\.ts -> .*helper\.ts -> src\/agent\/agent-contracts\.ts -> src\/agent\/contracts\/agent-contracts\.ts -> node_modules\/zod\//,
    )
  })

  it('accepts a runtime file that imports only types from the bridge', () => {
    const result = checkEntry('types-only.ts', `import type { ObserveCall } from '${bridge}'\nconst call: ObserveCall | undefined = undefined\nglobalThis.call = call\n`)
    expect(result.stderr).not.toContain('zod')
    expect(result.stderr).toContain('differs from the runtime source')
  })

  it('refuses --entry without --check, so another entry never writes the runtime files', () => {
    const result = run([`--entry=${path.join(directory, 'missing.ts')}`])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('--entry works only with --check')
  })
})
