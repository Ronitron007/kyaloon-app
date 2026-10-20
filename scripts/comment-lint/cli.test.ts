import { spawnSync, type SpawnSyncReturns } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const scriptsDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(scriptsDir, '..')
const cli = join(scriptsDir, 'comment-lint', 'cli.mts')

const cleanEnv: NodeJS.ProcessEnv = { ...process.env }
for (const key of Object.keys(cleanEnv)) if (key.startsWith('GIT_')) delete cleanEnv[key]

const repos: string[] = []

const git = (cwd: string, ...args: string[]): string => {
  const result = spawnSync('git', args, { cwd, env: cleanEnv, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`)
  return result.stdout
}

const write = (cwd: string, path: string, content: string): void => {
  mkdirSync(dirname(join(cwd, path)), { recursive: true })
  writeFileSync(join(cwd, path), content)
}

const makeRepo = (files: Record<string, string> = {}): string => {
  const cwd = mkdtempSync(join(tmpdir(), 'comment-lint-'))
  repos.push(cwd)
  git(cwd, 'init', '-q', '-b', 'main')
  git(cwd, 'config', 'user.name', 'Test')
  git(cwd, 'config', 'user.email', 'test@example.com')
  git(cwd, 'config', 'commit.gpgsign', 'false')
  git(cwd, 'config', 'core.hooksPath', '.git/hooks')
  for (const [path, content] of Object.entries(files)) write(cwd, path, content)
  if (Object.keys(files).length > 0) {
    git(cwd, 'add', '-A')
    git(cwd, 'commit', '-q', '-m', 'base')
  }
  return cwd
}

const stage = (cwd: string, files: Record<string, string>): void => {
  for (const [path, content] of Object.entries(files)) write(cwd, path, content)
  git(cwd, 'add', '-A')
}

const run = (cwd: string, ...args: string[]): SpawnSyncReturns<string> =>
  spawnSync('node', [cli, ...args], { cwd, env: cleanEnv, encoding: 'utf8' })

afterEach(() => {
  for (const cwd of repos.splice(0)) rmSync(cwd, { recursive: true, force: true })
})

describe('comment-lint CLI, staged files', { timeout: 30_000 }, () => {
  it('fails and lists each TypeScript comment with its file and line', () => {
    const cwd = makeRepo({ 'src/a.ts': 'export const a = 1\n' })
    stage(cwd, { 'src/a.ts': 'export const a = 1\n// note\nexport const b = 2 /* why */\n' })
    const result = run(cwd, 'ts')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('src/a.ts:2  // note')
    expect(result.stderr).toContain('src/a.ts:3  /* why */')
    expect(result.stderr).toContain('2 comments')
  })

  it('passes and prints nothing when the staged files have no comments', () => {
    const cwd = makeRepo({ 'src/a.ts': 'export const a = 1\n' })
    stage(cwd, { 'src/a.ts': 'export const a = "// text"\n' })
    const result = run(cwd, 'ts')
    expect(result.status).toBe(0)
    expect(result.stdout + result.stderr).toBe('')
  })

  it('checks the staged content, not the working tree', () => {
    const cwd = makeRepo({ 'a.ts': 'export const a = 1\n', 'b.ts': 'export const b = 1\n' })
    stage(cwd, { 'a.ts': 'export const a = 2 // staged\n', 'b.ts': 'export const b = 2\n' })
    write(cwd, 'a.ts', 'export const a = 2\n')
    write(cwd, 'b.ts', 'export const b = 2 // not staged\n')
    const result = run(cwd, 'ts')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('a.ts:1  // staged')
    expect(result.stderr).not.toContain('not staged')
  })

  it('fails on an old comment in a file that the commit changes', () => {
    const cwd = makeRepo({ 'a.ts': '// old\nexport const a = 1\n' })
    stage(cwd, { 'a.ts': '// old\nexport const a = 2\n' })
    const result = run(cwd, 'ts')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('a.ts:1  // old')
  })

  it('passes when the commit deletes a file that has comments', () => {
    const cwd = makeRepo({ 'a.ts': '// old\nexport const a = 1\n' })
    git(cwd, 'rm', '-q', 'a.ts')
    expect(run(cwd, 'ts').status).toBe(0)
  })

  it('checks .tsx, .mts and .js files too', () => {
    const cwd = makeRepo()
    stage(cwd, {
      'a.tsx': 'export const A = () => <View>{/* x */}</View>\n',
      'b.mts': '// b\n',
      'c.js': 'module.exports = {} // c\n',
    })
    const result = run(cwd, 'ts')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('3 comments')
  })

  it('works on the first commit of a repo', () => {
    const cwd = makeRepo()
    stage(cwd, { 'a.ts': '// first\n' })
    const result = run(cwd, 'ts')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('a.ts:1  // first')
  })

  it('checks only files of the language that it gets', () => {
    const cwd = makeRepo()
    stage(cwd, { 'a.ts': '// ts\n', 'B.swift': '// swift\n' })
    const swift = run(cwd, 'swift')
    expect(swift.status).toBe(1)
    expect(swift.stderr).toContain('B.swift:1  // swift')
    expect(swift.stderr).not.toContain('a.ts')
  })

  it('skips the contracts mirror and the generated Uniwind types file', () => {
    const cwd = makeRepo()
    stage(cwd, {
      'src/agent/contracts/tool.ts': '// mirrored from kyaloonAI\n',
      'src/uniwind-types.d.ts': '// NOTE: This file is generated by uniwind\n',
    })
    expect(run(cwd, 'ts').status).toBe(0)
  })

  it('skips third-party code with license headers and the generated runtime source', () => {
    const cwd = makeRepo()
    stage(cwd, {
      'src/agent/runtime/vendor/playwright/injected/domUtils.ts': '/*! Copyright (c) Microsoft Corporation. */\nexport const a = 1\n',
      'tests/runtime/pages/vendor/react18/react.production.min.js': '/** @license React */\nvar a=1\n',
      'modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/RuntimeSource.generated.swift':
        '// made by scripts/build-agent-runtime.mjs\npublic enum RuntimeSource {}\n',
      'src/agent/runtime/reader/layout.ts': '// not third-party\n',
    })
    const ts = run(cwd, 'ts')
    expect(ts.status).toBe(1)
    expect(ts.stderr).toContain('src/agent/runtime/reader/layout.ts:1')
    expect(ts.stderr).not.toContain('vendor')
    expect(run(cwd, 'swift').status).toBe(0)
  })

  it('allows the TypeScript reference directive and the Swift tools version line', () => {
    const cwd = makeRepo()
    stage(cwd, {
      'src/types.d.ts': '/// <reference types="uniwind/types" />\n',
      'Package.swift': '// swift-tools-version: 6.0\nimport PackageDescription\n',
    })
    expect(run(cwd, 'ts').status).toBe(0)
    expect(run(cwd, 'swift').status).toBe(0)
  })

  it('shows only the first line of a multi-line comment', () => {
    const cwd = makeRepo()
    stage(cwd, { 'a.ts': '/**\n * one\n * two\n */\nexport const a = 1\n' })
    const result = run(cwd, 'ts')
    expect(result.stderr).toContain('a.ts:1  /** …')
    expect(result.stderr).not.toContain('two')
  })
})

describe('comment-lint CLI, options', { timeout: 30_000 }, () => {
  it('--all checks every tracked file in the working tree', () => {
    const cwd = makeRepo({ 'a.ts': '// a\n', 'b.ts': 'export const b = 1\n' })
    write(cwd, 'b.ts', 'export const b = 1 // edited\n')
    write(cwd, 'untracked.ts', '// untracked\n')
    const result = run(cwd, 'ts', '--all')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('a.ts:1  // a')
    expect(result.stderr).toContain('b.ts:1  // edited')
    expect(result.stderr).not.toContain('untracked')
  })

  it('--json prints one record for each comment', () => {
    const cwd = makeRepo({ 'a.ts': 'export const a = 1\n/* b\n c */\n', 'D.swift': 'let d = 1 // d\n' })
    expect(JSON.parse(run(cwd, 'ts', '--all', '--json').stdout)).toEqual([
      { file: 'a.ts', line: 2, language: 'ts', text: '/* b\n c */' },
    ])
    expect(JSON.parse(run(cwd, 'swift', '--all', '--json').stdout)).toEqual([
      { file: 'D.swift', line: 1, language: 'swift', text: '// d' },
    ])
  })

  it('--fix removes the comments from the working tree files', () => {
    const cwd = makeRepo({ 'a.ts': '// a\nexport const a = 1 // b\n', 'C.swift': '/// c\nlet c = 1\n' })
    expect(run(cwd, 'ts', '--all', '--fix').status).toBe(0)
    expect(run(cwd, 'swift', '--all', '--fix').status).toBe(0)
    expect(readFileSync(join(cwd, 'a.ts'), 'utf8')).toBe('export const a = 1\n')
    expect(readFileSync(join(cwd, 'C.swift'), 'utf8')).toBe('let c = 1\n')
    expect(run(cwd, 'ts', '--all').status).toBe(0)
  })

  it('--fix keeps the allowed directives', () => {
    const cwd = makeRepo({ 'Package.swift': '// swift-tools-version: 6.0\n// note\nimport PackageDescription\n' })
    run(cwd, 'swift', '--all', '--fix')
    expect(readFileSync(join(cwd, 'Package.swift'), 'utf8')).toBe(
      '// swift-tools-version: 6.0\nimport PackageDescription\n',
    )
  })

  it('fails with a usage message for an unknown language', () => {
    const result = run(makeRepo(), 'kotlin')
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('Usage')
  })
})

describe('pre-commit hook', { timeout: 30_000 }, () => {
  const makeHookedRepo = (): string => {
    const cwd = makeRepo({ 'a.ts': 'export const a = 1\n' })
    symlinkSync(scriptsDir, join(cwd, 'scripts'))
    symlinkSync(join(repoRoot, 'node_modules'), join(cwd, 'node_modules'))
    writeFileSync(join(cwd, '.git', 'info', 'exclude'), 'scripts\nnode_modules\n')
    const hook = join(cwd, '.git', 'hooks', 'pre-commit')
    writeFileSync(hook, `#!/bin/sh\nexec sh -e "${join(repoRoot, '.husky', 'pre-commit')}"\n`)
    chmodSync(hook, 0o755)
    return cwd
  }

  const commit = (cwd: string): SpawnSyncReturns<string> =>
    spawnSync('git', ['commit', '-q', '-m', 'change'], { cwd, env: cleanEnv, encoding: 'utf8' })

  it('blocks a commit that adds a TypeScript comment', () => {
    const cwd = makeHookedRepo()
    stage(cwd, { 'a.ts': 'export const a = 2 // why\n' })
    const result = commit(cwd)
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('a.ts:1  // why')
    expect(git(cwd, 'rev-list', '--count', 'HEAD').trim()).toBe('1')
  })

  it('blocks a commit that adds a Swift comment, also when the TypeScript check passes', () => {
    const cwd = makeHookedRepo()
    stage(cwd, { 'a.ts': 'export const a = 2\n', 'B.swift': 'let b = 1 /* why */\n' })
    const result = commit(cwd)
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('B.swift:1  /* why */')
    expect(git(cwd, 'rev-list', '--count', 'HEAD').trim()).toBe('1')
  })

  it('reports both languages in one commit attempt', () => {
    const cwd = makeHookedRepo()
    stage(cwd, { 'a.ts': '// ts\n', 'B.swift': '// swift\n' })
    const result = commit(cwd)
    expect(result.stderr).toContain('a.ts:1  // ts')
    expect(result.stderr).toContain('B.swift:1  // swift')
  })

  it('allows a commit with no comments', () => {
    const cwd = makeHookedRepo()
    stage(cwd, { 'a.ts': 'export const a = 2\n', 'B.swift': 'let b = 1\n' })
    expect(commit(cwd).status).toBe(0)
    expect(git(cwd, 'rev-list', '--count', 'HEAD').trim()).toBe('2')
  })
})
