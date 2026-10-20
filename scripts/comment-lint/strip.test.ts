import { describe, expect, it } from 'vitest'
import { stripComments } from './strip.mts'
import { swiftComments } from './swift-comments.mts'
import { tsComments } from './ts-comments.mts'

const stripTs = (source: string, fileName = 'file.tsx'): string =>
  stripComments(source, tsComments(source, fileName))

const stripSwift = async (source: string): Promise<string> =>
  stripComments(source, await swiftComments(source))

describe('stripComments', { timeout: 30_000 }, () => {
  it('removes a whole-line comment and its line', () => {
    expect(stripTs('const a = 1\n// note\nconst b = 2\n')).toBe('const a = 1\nconst b = 2\n')
  })

  it('removes all lines of a multi-line block comment', () => {
    expect(stripTs('const a = 1\n  /**\n   * doc\n   */\nconst b = 2\n')).toBe('const a = 1\nconst b = 2\n')
  })

  it('removes a trailing comment and the spaces before it', () => {
    expect(stripTs('const a = 1 // note\nconst b = 2\n')).toBe('const a = 1\nconst b = 2\n')
  })

  it('removes a comment before code on the same line and keeps the indent', () => {
    expect(stripTs('if (a) {\n  /* note */ run()\n}\n')).toBe('if (a) {\n  run()\n}\n')
  })

  it('removes a comment in the middle of a line without a double space', () => {
    expect(stripTs('run(/* a */ b)\nrun(a /* b */, c)\nconst d = a /* e */ + b\n')).toBe(
      'run(b)\nrun(a, c)\nconst d = a + b\n',
    )
  })

  it('keeps a space between two words that a comment separated', () => {
    expect(stripTs('function f() { return/* x */value }\n', 'file.ts')).toBe('function f() { return value }\n')
  })

  it('removes two comments on one line', () => {
    expect(stripTs('/* a */ /* b */\nconst c = 1\n')).toBe('const c = 1\n')
  })

  it('removes an empty JSX expression with its braces', () => {
    const source = 'export const C = () => (\n  <View>\n    {/* note */}\n    <Text />\n  </View>\n)\n'
    expect(stripTs(source)).toBe('export const C = () => (\n  <View>\n    <Text />\n  </View>\n)\n')
  })

  it('leaves {} where a comment was the only content of a one-line block', () => {
    expect(stripTs('try { run() } catch { /* ignore */ }\n', 'file.ts')).toBe('try { run() } catch {}\n')
  })

  it('joins a multi-line block that only had a comment into {}', () => {
    expect(stripTs('try {\n  run()\n} catch {\n  // ignore\n}\n', 'file.ts')).toBe('try {\n  run()\n} catch {}\n')
  })

  it('leaves one blank line where a comment stood between two blank lines', () => {
    expect(stripTs('const a = 1\n\n// note\n\nconst b = 2\n')).toBe('const a = 1\n\nconst b = 2\n')
  })

  it('leaves no blank line after an opening brace', () => {
    expect(stripTs('function f() {\n  // note\n\n  run()\n}\n')).toBe('function f() {\n  run()\n}\n')
  })

  it('leaves no blank line before a closing brace', () => {
    expect(stripTs('function f() {\n  run()\n\n  // note\n}\n')).toBe('function f() {\n  run()\n}\n')
  })

  it('leaves no blank lines at the start of the file', () => {
    expect(stripTs('// header\n\nimport a from "a"\n')).toBe('import a from "a"\n')
  })

  it('leaves no blank lines at the end of the file', () => {
    expect(stripTs('const a = 1\n\n// end\n')).toBe('const a = 1\n')
  })

  it('removes a last comment line that has no newline', () => {
    expect(stripTs('const a = 1\n// end')).toBe('const a = 1\n')
  })

  it('changes nothing when the file has no comments', () => {
    const source = 'const a = "// not a comment"\n\n\nconst b = `\n\n`\n'
    expect(stripTs(source)).toBe(source)
  })

  it('removes Swift doc, MARK and trailing comments', async () => {
    const source = [
      'final class A {',
      '  // MARK: Task',
      '',
      '  /// Runs the task.',
      '  func run() {} // trailing',
      '}',
      '',
    ].join('\n')
    expect(await stripSwift(source)).toBe('final class A {\n  func run() {}\n}\n')
  })

  it('keeps Swift multi-line string content that looks like a comment', async () => {
    const source = 'let a = """\n  // kept\n  """\n'
    expect(await stripSwift(source)).toBe(source)
  })
})
