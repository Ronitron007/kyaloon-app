import type { ObserveCall, ObserveParts } from '../../../src/agent/runtime/bridge'
import { observeWith } from '../../../src/agent/runtime/reader/observe'
import { DOCUMENT_REF_SPAN, RefRegistry } from '../../../src/agent/runtime/refs'

declare global {
  var __kyNearFull: { observe(call: ObserveCall): ObserveParts } | undefined
}

const registry = new RefRegistry(DOCUMENT_REF_SPAN - 3)
globalThis.__kyNearFull = { observe: (call) => observeWith(call, registry) }
