export type Range = [number, number, number]

export type YAMLError = { message: string; pos: [number, number] }

export declare class LineCounter {
  linePos(offset: number): { line: number; col: number }
}

export type ParseOptions = { keepSourceTokens?: boolean; lineCounter?: LineCounter; prettyErrors?: boolean }

export declare class Scalar<T = unknown> {
  value: T
  range: Range
}

export declare class YAMLMap<K = unknown, V = unknown> {
  items: { key: K; value: V }[]
  range: Range
}

export declare class YAMLSeq<T = unknown> {
  items: T[]
  range: Range
}

export declare function parseDocument(
  source: string,
  options?: ParseOptions,
): { contents: Scalar | YAMLMap | YAMLSeq | null; errors: YAMLError[] }
