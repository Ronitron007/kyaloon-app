import type { Expect } from '../agent-contracts'
import type { ActBefore } from './bridge'
import { readSignals } from './reader/signals'
import type { RefRegistry } from './refs'
import { normalizeWhiteSpace } from './text'
import { isElementVisible } from './vendor/playwright/injected/domUtils'

export type Condition = { holds(): boolean; stop(): void }

export function expectation(expect: Expect, before: ActBefore | undefined, registry: RefRegistry): Condition {
  return { holds: () => holds(expect, before, registry), stop: () => undefined }
}

export function domQuiet(quietMs: number): Condition {
  let changed = performance.now()
  const observer = new MutationObserver(() => {
    changed = performance.now()
  })
  observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
  return { holds: () => performance.now() - changed >= quietMs, stop: () => observer.disconnect() }
}

function holds(expect: Expect, before: ActBefore | undefined, registry: RefRegistry): boolean {
  switch (expect.kind) {
    case 'url_changes':
      return before === undefined || location.href !== before.href
    case 'url_contains':
      return location.href.includes(expect.value)
    case 'value_equals':
      return valueOf(registry.element(expect.ref)) === expect.value
    case 'gone': {
      const element = registry.element(expect.ref)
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
  if (element instanceof HTMLSelectElement) return element.selectedOptions[0]?.text ?? ''
  if (element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && element.type !== 'password')) return element.value
  return undefined
}

function pageText(): string {
  return normalizeWhiteSpace(document.body?.innerText ?? '').toLowerCase()
}
