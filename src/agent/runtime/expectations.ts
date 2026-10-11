import type { Expect } from '../agent-contracts'
import type { ActBefore } from './bridge'
import { controlValue, isPasswordInput } from './reader/fields'
import { readSignals } from './reader/signals'
import { refs } from './refs'
import { normalizeWhiteSpace } from './text'
import { isElementVisible } from './vendor/playwright/injected/domUtils'

export type Condition = { holds(): boolean; stop(): void }

export function expectation(expect: Expect, before: ActBefore | undefined): Condition {
  return { holds: () => holds(expect, before), stop: () => undefined }
}

export function domQuiet(quietMs: number): Condition {
  let changed = performance.now()
  const observer = new MutationObserver(() => {
    changed = performance.now()
  })
  observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
  return { holds: () => performance.now() - changed >= quietMs, stop: () => observer.disconnect() }
}

function holds(expect: Expect, before: ActBefore | undefined): boolean {
  switch (expect.kind) {
    case 'url_changes':
      return before === undefined || location.href !== before.href
    case 'url_contains':
      return location.href.includes(expect.value)
    case 'value_equals':
      return valueOf(refs.element(expect.ref)) === expect.value
    case 'gone': {
      const element = refs.element(expect.ref)
      return element === undefined || !element.isConnected || !isElementVisible(element)
    }
    case 'appears':
      return pageText().includes(normalizeWhiteSpace(expect.text).toLowerCase())
    case 'cart_count_delta': {
      const count = readSignals().cart_count
      return before?.cart_count !== undefined && count !== undefined && count - before.cart_count === expect.delta
    }
  }
}

function valueOf(element: Element | undefined): string | undefined {
  return element === undefined || isPasswordInput(element) ? undefined : controlValue(element)
}

function pageText(): string {
  return normalizeWhiteSpace(document.body?.innerText ?? '').toLowerCase()
}
