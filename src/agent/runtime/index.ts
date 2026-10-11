import type { ObserveCall, ObserveParts } from './bridge'
import { observe } from './reader/observe'

declare global {
  var __ky: { version: number; observe(call: ObserveCall): ObserveParts }
}

globalThis.__ky = { version: 1, observe }
