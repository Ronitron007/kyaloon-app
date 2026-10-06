import ts from 'typescript'
import type { Comment } from './languages.mts'

const isJsDoc = (node: ts.Node): boolean =>
  node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode

const isEmptyJsxExpression = (node: ts.Node): node is ts.JsxExpression =>
  ts.isJsxExpression(node) && node.expression === undefined

export function tsComments(source: string, fileName: string): Comment[] {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true)
  const found = new Map<number, Comment>()

  const collect = (token: ts.Node, emptyJsx: ts.JsxExpression | undefined): void => {
    const ranges = [
      ...(ts.getTrailingCommentRanges(source, token.pos) ?? []),
      ...(ts.getLeadingCommentRanges(source, token.pos) ?? []),
    ]
    for (const range of ranges) {
      if (found.has(range.pos)) continue
      const jsx = emptyJsx !== undefined && range.pos >= emptyJsx.getStart(sourceFile) ? emptyJsx : undefined
      found.set(range.pos, {
        line: sourceFile.getLineAndCharacterOfPosition(range.pos).line + 1,
        text: source.slice(range.pos, range.end),
        start: range.pos,
        end: range.end,
        removeStart: jsx === undefined ? range.pos : jsx.getStart(sourceFile),
        removeEnd: jsx === undefined ? range.end : jsx.end,
      })
    }
  }

  const visit = (node: ts.Node, emptyJsx: ts.JsxExpression | undefined): void => {
    if (isJsDoc(node) || node.kind === ts.SyntaxKind.JsxText) return
    const jsx = isEmptyJsxExpression(node) ? node : emptyJsx
    const children = node.getChildren(sourceFile)
    if (children.length === 0 || node.kind === ts.SyntaxKind.EndOfFileToken) {
      collect(node, jsx)
      return
    }
    for (const child of children) visit(child, jsx)
  }

  visit(sourceFile, undefined)
  return [...found.values()].sort((a, b) => a.start - b.start)
}
