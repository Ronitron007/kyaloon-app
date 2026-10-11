import type { ActCall, ActOutcome, LocateCall, LocateOutcome, ObserveCall, ObserveParts, SettleCall, SettleOutcome, Signals } from './bridge'
import { act, locate } from './act'
import { observe } from './reader/observe'
import { readSignals } from './reader/signals'
import { settle } from './settle'

declare global {
  var __ky: {
    version: number
    observe(call: ObserveCall): ObserveParts
    act(call: ActCall): Promise<ActOutcome>
    locate(call: LocateCall): LocateOutcome
    settle(call: SettleCall): Promise<SettleOutcome>
    signals(): Signals
  }
}

globalThis.__ky = { version: 1, observe, act, locate, settle, signals: readSignals }
