import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const runtimeFile = 'src/agent/runtime/.build/runtime.js'
const swiftFile = 'modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/RuntimeSource.generated.swift'
const maxBytes = 250_000

const { outputFiles } = await build({
  absWorkingDir: root,
  entryPoints: ['src/agent/runtime/index.ts'],
  outfile: runtimeFile,
  bundle: true,
  format: 'iife',
  target: 'safari17',
  minify: true,
  legalComments: 'external',
  write: false,
})
const bundle = outputFiles.find((file) => file.path === join(root, runtimeFile))
const bytes = bundle.contents.byteLength

if (/zod/i.test(bundle.text)) fail('The runtime bundle contains zod. Import bridge.ts with import type only.')
if (bytes > maxBytes) fail(`The runtime bundle has ${bytes} bytes. The limit is ${maxBytes} bytes.`)

const swift = Buffer.from(swiftSource(bundle.text))

if (process.argv.includes('--check')) {
  if (!swift.equals(await readFile(join(root, swiftFile)))) fail(`${swiftFile} is not current. Run npm run build:runtime and commit the file.`)
  console.log(`${swiftFile} is current. The runtime bundle has ${bytes} bytes.`)
} else {
  await mkdir(join(root, dirname(runtimeFile)), { recursive: true })
  await Promise.all(outputFiles.map((file) => writeFile(file.path, file.contents)))
  await writeFile(join(root, swiftFile), swift)
  console.log(`Wrote ${runtimeFile} (${bytes} bytes) and ${swiftFile}.`)
}

function swiftSource(script) {
  const longestRun = (script.match(/#+/g) ?? []).reduce((longest, run) => Math.max(longest, run.length), 0)
  const hashes = '#'.repeat(longestRun + 1)
  return `public enum RuntimeSource {\n  public static let script: String = ${hashes}"""\n${script}\n"""${hashes}\n}\n`
}

function fail(message) {
  console.error(message)
  process.exit(1)
}
