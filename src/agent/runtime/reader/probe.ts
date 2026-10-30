import type { ProbeCall, ProbeReply } from '../bridge'
import { isField, isSecretField } from './fields'
import { readStage, rememberPaymentHosts } from './stage'

export function probe(call: ProbeCall): ProbeReply {
  rememberPaymentHosts(call.payment_hosts)
  const focused = focusedElement()
  return { stage: readStage(), secret_focused: focused !== null && isField(focused) && isSecretField(focused), href: location.href }
}

function focusedElement(): Element | null {
  let focused = document.activeElement
  for (let inner = innerFocus(focused); inner !== null; inner = innerFocus(focused)) focused = inner
  return focused
}

function innerFocus(element: Element | null): Element | null {
  if (element === null) return null
  if (element.shadowRoot?.activeElement) return element.shadowRoot.activeElement
  if (!isFrame(element)) return null
  const frame = element.contentDocument
  return frame === null || frame.activeElement === frame.body ? null : frame.activeElement
}

function isFrame(element: Element): element is HTMLIFrameElement | HTMLFrameElement {
  return element.localName === 'iframe' || element.localName === 'frame'
}
