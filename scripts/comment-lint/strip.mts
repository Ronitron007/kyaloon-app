import type { Comment } from './languages.mts'

const isBlank = (text: string): boolean => text.trim() === ''
const isWordChar = (char: string | undefined): boolean => char !== undefined && /[\w$]/.test(char)
const opensBlock = (line: string): boolean => /[{([]$/.test(line.trimEnd())
const closesBlock = (line: string): boolean => /^[})\]]/.test(line.trimStart())

const lineStartAt = (source: string, index: number): number => source.lastIndexOf('\n', index - 1) + 1

const lineEndAt = (source: string, index: number): number => {
  const newline = source.indexOf('\n', index)
  return newline === -1 ? source.length : newline
}

const removeLine = (source: string, start: number): string =>
  source.slice(0, start) + source.slice(Math.min(lineEndAt(source, start) + 1, source.length))

const tidyAround = (source: string, lineStart: number): string => {
  if (lineStart === 0) {
    let result = source
    while (result.includes('\n') && isBlank(result.slice(0, lineEndAt(result, 0)))) result = removeLine(result, 0)
    return result
  }
  const previousStart = lineStartAt(source, lineStart - 1)
  const previous = source.slice(previousStart, lineStart - 1)
  const atEnd = lineStart >= source.length
  const current = source.slice(lineStart, lineEndAt(source, lineStart))
  if (isBlank(previous) && (atEnd || isBlank(current) || closesBlock(current))) return removeLine(source, previousStart)
  if (previous.trimEnd().endsWith('{') && current.trimStart().startsWith('}')) {
    return source.slice(0, previousStart + previous.trimEnd().length) + source.slice(lineStart + current.length - current.trimStart().length)
  }
  if (opensBlock(previous) && !atEnd && isBlank(current)) return removeLine(source, lineStart)
  return source
}

const removeRange = (source: string, start: number, end: number): string => {
  const lineStart = lineStartAt(source, start)
  const lineEnd = lineEndAt(source, end)
  const before = source.slice(lineStart, start)
  const after = source.slice(end, lineEnd)
  const spaceAfter = after.length - after.trimStart().length

  if (isBlank(before) && isBlank(after)) {
    return tidyAround(source.slice(0, lineStart) + source.slice(Math.min(lineEnd + 1, source.length)), lineStart)
  }
  if (isBlank(after)) return source.slice(0, lineStart + before.trimEnd().length) + source.slice(lineEnd)
  if (isBlank(before)) return source.slice(0, start) + source.slice(end + spaceAfter)
  if (before.trimEnd().endsWith('{') && after.trimStart().startsWith('}')) {
    return source.slice(0, lineStart + before.trimEnd().length) + source.slice(end + spaceAfter)
  }

  const cutStart = spaceAfter > 0 ? start : lineStart + before.trimEnd().length
  const cutEnd = end + spaceAfter
  const joint = isWordChar(source[cutStart - 1]) && isWordChar(source[cutEnd]) ? ' ' : ''
  return source.slice(0, cutStart) + joint + source.slice(cutEnd)
}

export function stripComments(source: string, comments: Comment[]): string {
  const ranges = new Map<string, Comment>()
  for (const comment of comments) ranges.set(`${comment.removeStart}:${comment.removeEnd}`, comment)
  return [...ranges.values()]
    .sort((a, b) => b.removeStart - a.removeStart)
    .reduce((result, comment) => removeRange(result, comment.removeStart, comment.removeEnd), source)
}
