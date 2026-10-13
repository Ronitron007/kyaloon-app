import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { repoRoot } from '../comment-lint/git.mts'
import { LOCK_PATH, MIRROR_FILES, UPSTREAM_REPO, mirrorSource, sha256, type Lock, type LockEntry } from './mirror.mts'

const usage = 'Usage: node scripts/render-sync/cli.mts --source <RealDose checkout> [--ref <git ref>] [--write]'

const git = (cwd: string, args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

const readLocal = (root: string, path: string): string | null => {
  try {
    return readFileSync(join(root, path), 'utf8')
  } catch {
    return null
  }
}

const flagValue = (args: string[], flag: string): string | undefined => {
  const index = args.indexOf(flag)
  return index === -1 ? undefined : args[index + 1]
}

const main = async (args: string[]): Promise<number> => {
  const source = flagValue(args, '--source')
  const ref = flagValue(args, '--ref') ?? 'origin/staging'
  const write = args.includes('--write')
  if (source === undefined) {
    process.stderr.write(`${usage}\n`)
    return 2
  }
  const root = repoRoot(process.cwd())
  const commit = git(source, ['rev-parse', `${ref}^{commit}`]).trim()
  const entries: LockEntry[] = []
  const drift: string[] = []
  for (const file of MIRROR_FILES) {
    const upstream = git(source, ['show', `${commit}:${file.upstream}`])
    const local = await mirrorSource(upstream, file)
    entries.push({ ...file, upstream_sha256: sha256(upstream), local_sha256: sha256(local) })
    if (readLocal(root, file.local) === local) continue
    drift.push(file.local)
    if (!write) continue
    mkdirSync(dirname(join(root, file.local)), { recursive: true })
    writeFileSync(join(root, file.local), local)
  }
  const lock: Lock = { repo: UPSTREAM_REPO, ref, commit, files: entries }
  const lockText = `${JSON.stringify(lock, null, 2)}\n`
  const lockChanged = readLocal(root, LOCK_PATH) !== lockText
  if (write) {
    if (lockChanged) writeFileSync(join(root, LOCK_PATH), lockText)
    process.stdout.write(`render-sync: ${drift.length} file(s) written from ${UPSTREAM_REPO}@${commit.slice(0, 12)}.\n`)
    return 0
  }
  if (drift.length === 0 && !lockChanged) {
    process.stdout.write(`render-sync: in step with ${UPSTREAM_REPO}@${commit.slice(0, 12)}.\n`)
    return 0
  }
  const lines = [
    `render-sync: the mirror is not in step with ${UPSTREAM_REPO}@${commit.slice(0, 12)} (${ref}).`,
    ...drift.map((path) => `  ${path}`),
    ...(lockChanged ? [`  ${LOCK_PATH}`] : []),
    'Run the same command with --write, then check the diff.',
  ]
  process.stderr.write(`${lines.join('\n')}\n`)
  return 1
}

process.exitCode = await main(process.argv.slice(2))
