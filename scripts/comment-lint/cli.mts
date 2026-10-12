import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { repoRoot, stagedContent, stagedPaths, trackedPaths } from './git.mts'
import type { Language } from './languages.mts'
import { findComments, isChecked, isLanguage } from './rules.mts'
import { stripComments } from './strip.mts'

type Finding = { file: string; line: number; language: Language; text: string }

const usage = 'Usage: node scripts/comment-lint/cli.mts <ts|swift> [--all] [--json] [--fix]'
const knownFlags = new Set(['--all', '--json', '--fix'])

const isRegularFile = (path: string): boolean => {
  try {
    return lstatSync(path).isFile()
  } catch {
    return false
  }
}

const firstLine = (text: string): string => {
  const [first = ''] = text.split('\n')
  return first === text ? text : `${first} …`
}

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`

const fixFiles = async (root: string, language: Language, files: string[], all: boolean): Promise<number> => {
  let removed = 0
  let changed = 0
  const parsed = await Promise.all(
    files.map(async (file) => {
      const source = readFileSync(join(root, file), 'utf8')
      return { file, source, comments: await findComments(language, file, source) }
    }),
  )
  for (const { file, source, comments } of parsed) {
    if (comments.length === 0) continue
    writeFileSync(join(root, file), stripComments(source, comments))
    removed += comments.length
    changed += 1
  }
  const restage = all || changed === 0 ? '' : ' Stage the files again before you commit.'
  process.stdout.write(
    `comment-lint (${language}): removed ${plural(removed, 'comment')} from ${plural(changed, 'file')}.${restage}\n`,
  )
  return 0
}

const report = (language: Language, findings: Finding[], all: boolean): number => {
  if (findings.length === 0) return 0
  const fixCommand = `npm run lint:comments:${language} -- ${all ? '--all ' : ''}--fix`
  const lines = [
    `comment-lint (${language}): ${plural(findings.length, 'comment')} found. This repo does not allow code comments.`,
    ...findings.map((finding) => `  ${finding.file}:${finding.line}  ${firstLine(finding.text)}`),
    `Remove the comments, or run "${fixCommand}" and stage the files again.`,
  ]
  process.stderr.write(`${lines.join('\n')}\n`)
  return 1
}

const main = async (args: string[]): Promise<number> => {
  const [language, ...flags] = args
  if (language === undefined || !isLanguage(language) || flags.some((flag) => !knownFlags.has(flag))) {
    process.stderr.write(`${usage}\n`)
    return 2
  }
  const all = flags.includes('--all')
  const root = repoRoot(process.cwd())
  const candidates = (all ? trackedPaths(root) : stagedPaths(root)).filter((file) => isChecked(file, language))
  const files = all || flags.includes('--fix') ? candidates.filter((file) => isRegularFile(join(root, file))) : candidates
  if (flags.includes('--fix')) return fixFiles(root, language, files, all)

  const perFile = await Promise.all(
    files.map(async (file) => {
      const source = all ? readFileSync(join(root, file), 'utf8') : stagedContent(root, file)
      const comments = await findComments(language, file, source)
      return comments.map((comment): Finding => ({ file, line: comment.line, language, text: comment.text }))
    }),
  )
  const findings = perFile.flat()
  if (flags.includes('--json')) {
    process.stdout.write(`${JSON.stringify(findings, null, 2)}\n`)
    return findings.length === 0 ? 0 : 1
  }
  return report(language, findings, all)
}

process.exitCode = await main(process.argv.slice(2))
