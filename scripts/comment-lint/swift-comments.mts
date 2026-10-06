import { createRequire } from 'node:module'
import { Language as Grammar, Parser, type Node } from 'web-tree-sitter'
import type { Comment } from './languages.mts'

const commentTypes = ['comment', 'multiline_comment']

let parser: Promise<Parser> | undefined

const loadParser = async (): Promise<Parser> => {
  await Parser.init()
  const wasm = createRequire(import.meta.url).resolve('@repomix/tree-sitter-wasms/out/tree-sitter-swift.wasm')
  const instance = new Parser()
  instance.setLanguage(await Grammar.load(wasm))
  return instance
}

const insideString = (node: Node): boolean => {
  for (let parent = node.parent; parent !== null; parent = parent.parent) {
    if (parent.type.endsWith('string_literal')) return true
  }
  return false
}

export async function swiftComments(source: string): Promise<Comment[]> {
  parser ??= loadParser()
  const tree = (await parser).parse(source)
  if (tree === null) throw new Error('The Swift parser returned no syntax tree.')
  try {
    return tree.rootNode
      .descendantsOfType(commentTypes)
      .filter((node) => !insideString(node))
      .map((node) => ({
        line: node.startPosition.row + 1,
        text: node.text,
        start: node.startIndex,
        end: node.endIndex,
        removeStart: node.startIndex,
        removeEnd: node.endIndex,
      }))
  } finally {
    tree.delete()
  }
}
