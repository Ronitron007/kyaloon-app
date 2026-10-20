import type { NativeMode } from '../agent-contracts'

export const CALL_HOLD_MS = 60_000
export const HOLD_POLL_MS = 500

export type HoldEnd = 'agent' | 'timed_out' | 'stopped' | 'unknown'

export interface HoldDeps {
  readonly getMode: () => Promise<NativeMode>
  readonly now: () => number
  readonly sleep: (ms: number) => Promise<void>
  readonly stopped: () => boolean
}

async function readMode(getMode: HoldDeps['getMode']): Promise<NativeMode | null> {
  try {
    return await getMode()
  } catch {
    return null
  }
}

export async function holdForAgent(deps: HoldDeps): Promise<HoldEnd> {
  const start = deps.now()
  for (;;) {
    const mode = await readMode(deps.getMode)
    if (mode === null) return 'unknown'
    if (mode === 'agent') return 'agent'
    if (deps.stopped()) return 'stopped'
    if (deps.now() - start >= CALL_HOLD_MS) return 'timed_out'
    await deps.sleep(HOLD_POLL_MS)
  }
}
