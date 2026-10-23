import type { ProbeCall, ProbeReply } from '../bridge'
import { isField, isSecretField } from './fields'
import { readStage, rememberPaymentHosts } from './stage'

export function probe(call: ProbeCall): ProbeReply {
  rememberPaymentHosts(call.payment_hosts)
  const focused = focusedElement()
  return { stage: readStage(), secret_focused: focused !== null && isField(focused) && isSecretField(focused) }
}

function focusedElement(): Element | null {
  let focused = document.activeElement
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement
  return focused
}
