import { execFileSync } from 'node:child_process'

const git = (cwd: string, args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

const splitPaths = (output: string): string[] => output.split('\0').filter((path) => path !== '')

export const repoRoot = (cwd: string): string => git(cwd, ['rev-parse', '--show-toplevel']).trim()

export const stagedPaths = (root: string): string[] =>
  splitPaths(git(root, ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']))

export const trackedPaths = (root: string): string[] => splitPaths(git(root, ['ls-files', '-z']))

export const stagedContent = (root: string, path: string): string => git(root, ['cat-file', 'blob', `:${path}`])
