import { describe, expect, it } from 'vitest'
import { swiftComments } from './swift-comments.mts'

const texts = async (source: string): Promise<string[]> =>
  (await swiftComments(source)).map((comment) => comment.text)

describe('swiftComments', { timeout: 30_000 }, () => {
  it('finds line, doc, block, nested, trailing and MARK comments', async () => {
    const source = [
      '// line',
      '/// doc',
      '/* block */',
      '/* outer /* nested */ still outer */',
      'let a = 1 // trailing',
      '// MARK: Task',
    ].join('\n')
    expect(await texts(source)).toEqual([
      '// line',
      '/// doc',
      '/* block */',
      '/* outer /* nested */ still outer */',
      '// trailing',
      '// MARK: Task',
    ])
  })

  it('ignores comment markers inside plain, raw and interpolated strings', async () => {
    const source = [
      'let a = "not // a comment"',
      'let b = #"raw // "quoted" /* no */"#',
      'let c = "x \\("y // no") z"',
    ].join('\n')
    expect(await texts(source)).toEqual([])
  })

  it('gives the same result on each parse of a raw string with a quote before //', async () => {
    const source = 'let u = #"{"url":"https://zeptonow.com/"}"#'
    expect([await texts(source), await texts(source), await texts(source)]).toEqual([[], [], []])
  })

  it('ignores comment markers inside multi-line strings, also at the start of a line', async () => {
    const source = ['let a = """', '  /* no */ // no', '  // no', '  """', 'let b = 1'].join('\n')
    expect(await texts(source)).toEqual([])
  })

  it('still finds comments in code that the grammar cannot fully parse', async () => {
    expect(await texts('func f() throws(MyError) {} // typed throws\n')).toEqual(['// typed throws'])
  })

  it('reports line numbers and positions that slice back to the comment text after non-ASCII text', async () => {
    const source = 'let rupee = "₹ 😀"\n// after\n'
    const [comment] = await swiftComments(source)
    expect(comment?.line).toBe(2)
    expect(source.slice(comment?.start, comment?.end)).toBe('// after')
    expect(source.slice(comment?.removeStart, comment?.removeEnd)).toBe('// after')
  })
})
