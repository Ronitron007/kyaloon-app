import type { ActCall, ActOutcome, ChoreCall, LocateCall, LocateOutcome, ObserveCall, ObserveParts, SettleCall, SettleOutcome, Signals } from './bridge'
import { act, locate } from './act'
import type { ChoreFacts } from './chore-facts'
import { readChore } from './reader/chore'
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
    chore(call: ChoreCall): ChoreFacts
  }
}

if (typeof Element.prototype.checkVisibility !== 'function') {
  Element.prototype.checkVisibility = function (this: Element): boolean {
    return this.getClientRects().length > 0
  }
}

globalThis.__ky = { version: 1, observe, act, locate, settle, signals: readSignals, chore: readChore }
