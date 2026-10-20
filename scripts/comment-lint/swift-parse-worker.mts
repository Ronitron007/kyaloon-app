import { createRequire } from 'node:module'
import { parentPort, workerData } from 'node:worker_threads'
import { Language as Grammar, Parser, type Node } from 'web-tree-sitter'
import type { Comment } from './languages.mts'

const commentTypes = ['comment', 'multiline_comment']

const insideString = (node: Node): boolean => {
  for (let parent = node.parent; parent !== null; parent = parent.parent) {
    if (parent.type.endsWith('string_literal')) return true
  }
  return false
}

const source: unknown = workerData
if (typeof source !== 'string') throw new Error('The Swift parser worker needs the source text.')
if (parentPort === null) throw new Error('The Swift parser worker must run in a worker thread.')

await Parser.init()
const parser = new Parser()
parser.setLanguage(await Grammar.load(createRequire(import.meta.url).resolve('@repomix/tree-sitter-wasms/out/tree-sitter-swift.wasm')))
const tree = parser.parse(source)
if (tree === null) throw new Error('The Swift parser returned no syntax tree.')
const comments: Comment[] = tree.rootNode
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
parentPort.postMessage(comments)
