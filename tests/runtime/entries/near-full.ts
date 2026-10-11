import { actWith } from '../../../src/agent/runtime/act'
import type { ActCall, ObserveCall } from '../../../src/agent/runtime/bridge'
import { observeWith } from '../../../src/agent/runtime/observe'
import { DOCUMENT_REF_SPAN, RefRegistry } from '../../../src/agent/runtime/refs'

const registry = new RefRegistry(DOCUMENT_REF_SPAN - 3)
const nearFull = { observe: (call: ObserveCall) => observeWith(call, registry), act: (call: ActCall) => actWith(call, registry) }

declare global {
  var __kyNearFull: typeof nearFull | undefined
}

globalThis.__kyNearFull = nearFull
