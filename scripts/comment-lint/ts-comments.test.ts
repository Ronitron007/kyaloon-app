import { describe, expect, it } from 'vitest'
import { tsComments } from './ts-comments.mts'

const texts = (source: string, fileName = 'file.tsx'): string[] =>
  tsComments(source, fileName).map((comment) => comment.text)

describe('tsComments', () => {
  it('finds line, block, doc, trailing and end-of-file comments', () => {
    const source = [
      '// line',
      '/* block */',
      '/** doc */',
      'export const a = 1 // trailing',
      'export const b = { c: 2 /* inline */ }',
      '// last',
    ].join('\n')
    expect(texts(source)).toEqual([
      '// line',
      '/* block */',
      '/** doc */',
      '// trailing',
      '/* inline */',
      '// last',
    ])
  })

  it('finds a multi-line block comment once, with its first line number', () => {
    const source = 'const a = 1\n/**\n * one\n * two\n */\nconst b = 2\n'
    expect(tsComments(source, 'file.ts')).toEqual([
      { line: 2, text: '/**\n * one\n * two\n */', start: 12, end: 33, removeStart: 12, removeEnd: 33 },
    ])
  })

  it('finds a comment that is the only content of a JSX expression', () => {
    const source = 'export const C = () => <View>{/* jsx */}</View>\n'
    const [comment] = tsComments(source, 'file.tsx')
    expect(comment?.text).toBe('/* jsx */')
    expect(source.slice(comment?.removeStart, comment?.removeEnd)).toBe('{/* jsx */}')
  })

  it('ignores comment markers inside strings, templates, regex and JSX text', () => {
    const source = [
      "const a = 'http://example.com // no'",
      'const b = "/* no */"',
      'const c = `x ${"// no"} /* no */`',
      'const d = /\\/\\/no/g',
      'export const C = () => <Text>// no {a} /* no */</Text>',
    ].join('\n')
    expect(texts(source)).toEqual([])
  })

  it('finds a JSDoc comment with tags once, and ignores comment markers inside it', () => {
    const source = '/**\n * @param a see http://example.com // not separate\n */\nexport function f(a: string) {}\n'
    expect(texts(source, 'file.ts')).toEqual(['/**\n * @param a see http://example.com // not separate\n */'])
  })

  it('parses .js files that contain JSX', () => {
    expect(texts('export const C = () => <View /> // js\n', 'file.js')).toEqual(['// js'])
  })

  it('reports positions that slice back to the comment text after non-ASCII text', () => {
    const source = "const rupee = '₹ 😀'\n// after\n"
    const [comment] = tsComments(source, 'file.ts')
    expect(comment?.line).toBe(2)
    expect(source.slice(comment?.start, comment?.end)).toBe('// after')
  })
})
