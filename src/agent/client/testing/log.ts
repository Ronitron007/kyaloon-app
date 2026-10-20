import type { SqlValue } from '../sql'

export type NativeOp = 'configureTask' | 'loadUrl' | 'observe' | 'step' | 'clearTask' | 'takeOver' | 'resume'

export type LogEntry =
  | { readonly kind: 'sql'; readonly process: number; readonly sql: string; readonly params: readonly SqlValue[] }
  | { readonly kind: 'native'; readonly process: number; readonly op: NativeOp; readonly id: string | null }
  | { readonly kind: 'send'; readonly process: number; readonly connectionId: string; readonly text: string }

export interface SharedLog {
  readonly entries: LogEntry[]
  push(entry: LogEntry): void
}

export function createSharedLog(): SharedLog {
  const entries: LogEntry[] = []
  return {
    entries,
    push: (entry) => {
      entries.push(entry)
    },
  }
}
