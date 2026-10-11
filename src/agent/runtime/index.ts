import type { ActCall, ActOutcome, LocateCall, LocateOutcome, ObserveCall, ObserveParts, SettleCall, SettleOutcome } from './bridge'
import { act, locate } from './act'
import { observe } from './reader/observe'
import { settle } from './settle'

declare global {
  var __ky: {
    version: number
    observe(call: ObserveCall): ObserveParts
    act(call: ActCall): Promise<ActOutcome>
    locate(call: LocateCall): LocateOutcome
    settle(call: SettleCall): Promise<SettleOutcome>
  }
}

globalThis.__ky = { version: 1, observe, act, locate, settle }
