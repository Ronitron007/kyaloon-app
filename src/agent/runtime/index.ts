import type { ObserveCall, ObserveParts, SettleCall, SettleOutcome } from './bridge'
import { observe } from './reader/observe'
import { settle } from './settle'

declare global {
  var __ky: { version: number; observe(call: ObserveCall): ObserveParts; settle(call: SettleCall): Promise<SettleOutcome> }
}

globalThis.__ky = { version: 1, observe, settle }
