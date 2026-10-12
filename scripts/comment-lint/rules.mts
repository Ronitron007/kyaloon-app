import type { Comment, Language } from './languages.mts'
import { swiftComments } from './swift-comments.mts'
import { tsComments } from './ts-comments.mts'

const extensions: Record<Language, string[]> = {
  ts: ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'],
  swift: ['.swift'],
}

const excludedPaths = [
  'src/agent/contracts/',
  'src/uniwind-types.d.ts',
  'src/agent/runtime/vendor/',
  'tests/runtime/pages/vendor/',
  'modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/RuntimeSource.generated.swift',
]

const allowedComments: Record<Language, RegExp[]> = {
  ts: [/^\/\/\/\s*<reference\s/],
  swift: [/^\/\/\s*swift-tools-version:/],
}

const isExcluded = (path: string): boolean =>
  excludedPaths.some((excluded) => (excluded.endsWith('/') ? path.startsWith(excluded) : path === excluded))

export const isLanguage = (value: string): value is Language => value === 'ts' || value === 'swift'

export const isChecked = (path: string, language: Language): boolean =>
  extensions[language].some((extension) => path.endsWith(extension)) && !isExcluded(path)

export async function findComments(language: Language, path: string, source: string): Promise<Comment[]> {
  const comments = language === 'ts' ? tsComments(source, path) : await swiftComments(source)
  return comments.filter((comment) => !allowedComments[language].some((pattern) => pattern.test(comment.text)))
}
