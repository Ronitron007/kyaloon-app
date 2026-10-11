import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outfile = path.join(root, 'src/agent/runtime/.build/runtime.js')
const swiftFile = path.join(root, 'modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/RuntimeSource.generated.swift')
const maxBytes = 250_000
const zodInput = /(^|\/)node_modules\/zod\//
const check = process.argv.includes('--check')
const entryOption = process.argv.find((arg) => arg.startsWith('--entry='))

function fail(message) {
  console.error(`build-agent-runtime: ${message}`)
  process.exit(1)
}

if (entryOption !== undefined && !check) fail('--entry works only with --check, because a build of another entry must not write the runtime files')
const entry = entryOption === undefined ? path.join(root, 'src/agent/runtime/index.ts') : path.resolve(entryOption.slice('--entry='.length))

function swiftSource(script) {
  if (script.includes('\r')) fail('the runtime bundle contains a carriage return')
  const longestHashRun = (script.match(/#+/g) ?? []).reduce((longest, run) => Math.max(longest, run.length), 0)
  const hashes = '#'.repeat(longestHashRun + 1)
  return `public enum RuntimeSource {\n  public static let script: String = ${hashes}"""\n${script}\n"""${hashes}\n}\n`
}

function zodImportChain(metafile) {
  const entryKey = Object.values(metafile.outputs).find((output) => output.entryPoint !== undefined)?.entryPoint
  if (entryKey === undefined) return undefined
  const queue = [[entryKey]]
  const seen = new Set(queue[0])
  while (queue.length > 0) {
    const chain = queue.shift()
    for (const imported of metafile.inputs[chain[chain.length - 1]]?.imports ?? []) {
      if (seen.has(imported.path)) continue
      seen.add(imported.path)
      if (zodInput.test(imported.path)) return [...chain, imported.path]
      queue.push([...chain, imported.path])
    }
  }
  return undefined
}

const result = await build({
  absWorkingDir: root,
  entryPoints: [entry],
  outfile,
  bundle: true,
  format: 'iife',
  target: 'safari17',
  minify: true,
  legalComments: 'external',
  tsconfigRaw: { compilerOptions: { useDefineForClassFields: false, alwaysStrict: true } },
  metafile: true,
  write: false,
})

const bundle = result.outputFiles.find((file) => file.path === outfile)
if (!bundle) fail(`esbuild wrote no ${path.relative(root, outfile)}`)
const script = bundle.text
const zodInputs = Object.keys(result.metafile.inputs).filter((input) => zodInput.test(input))
if (zodInputs.length > 0) fail(`the runtime bundle imports zod: ${(zodImportChain(result.metafile) ?? zodInputs.slice(0, 1)).join(' -> ')}`)
if (script.includes('zod')) fail('the runtime bundle contains zod')
if (bundle.contents.byteLength > maxBytes) fail(`the runtime bundle has ${bundle.contents.byteLength} bytes, the limit is ${maxBytes}`)
const swift = swiftSource(script)

if (check) {
  const committed = await readFile(swiftFile, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })
  if (committed !== swift) fail(`${path.relative(root, swiftFile)} differs from the runtime source. Run npm run build:runtime.`)
  console.log(`build-agent-runtime: ${path.relative(root, swiftFile)} is up to date`)
} else {
  await mkdir(path.dirname(outfile), { recursive: true })
  await Promise.all(result.outputFiles.map((file) => writeFile(file.path, file.contents)))
  await writeFile(swiftFile, swift)
  console.log(`build-agent-runtime: ${bundle.contents.byteLength} bytes, wrote ${path.relative(root, outfile)} and ${path.relative(root, swiftFile)}`)
}
