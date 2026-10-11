import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const entry = path.join(root, 'src/agent/runtime/index.ts')
const outfile = path.join(root, 'src/agent/runtime/.build/runtime.js')
const swiftFile = path.join(root, 'modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/RuntimeSource.generated.swift')
const maxBytes = 250_000
const check = process.argv.includes('--check')

function fail(message) {
  console.error(`build-agent-runtime: ${message}`)
  process.exit(1)
}

function swiftSource(script) {
  if (script.includes('\r')) fail('the runtime bundle contains a carriage return')
  const longestHashRun = (script.match(/#+/g) ?? []).reduce((longest, run) => Math.max(longest, run.length), 0)
  const hashes = '#'.repeat(longestHashRun + 1)
  return `public enum RuntimeSource {\n  public static let script: String = ${hashes}"""\n${script}\n"""${hashes}\n}\n`
}

const result = await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  format: 'iife',
  target: 'safari17',
  minify: true,
  legalComments: 'external',
  write: false,
})

const bundle = result.outputFiles.find((file) => file.path === outfile)
if (!bundle) fail(`esbuild wrote no ${path.relative(root, outfile)}`)
const script = bundle.text
if (script.includes('zod')) fail('the runtime bundle contains zod')
if (bundle.contents.byteLength > maxBytes) fail(`the runtime bundle has ${bundle.contents.byteLength} bytes, the limit is ${maxBytes}`)
const swift = swiftSource(script)

if (check) {
  const committed = await readFile(swiftFile, 'utf8').catch(() => '')
  if (committed !== swift) fail(`${path.relative(root, swiftFile)} differs from the runtime source. Run npm run build:runtime.`)
  console.log(`build-agent-runtime: ${path.relative(root, swiftFile)} is up to date`)
} else {
  await mkdir(path.dirname(outfile), { recursive: true })
  await Promise.all(result.outputFiles.map((file) => writeFile(file.path, file.contents)))
  await writeFile(swiftFile, swift)
  console.log(`build-agent-runtime: ${bundle.contents.byteLength} bytes, wrote ${path.relative(root, outfile)} and ${path.relative(root, swiftFile)}`)
}
