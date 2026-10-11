import type { Expect } from '../agent-contracts'
import type { ActBefore, SettleCall, SettleOutcome } from './bridge'
import { readSignals } from './reader/signals'
import { classifyStage, readStageFacts } from './reader/stage'
import { refs } from './refs'
import { normalizeWhiteSpace } from './text'
import { isElementVisible } from './vendor/playwright/injected/domUtils'

type Goal = { reached(): boolean; atCap: SettleOutcome['result']; stop(): void }

export async function settle(call: SettleCall): Promise<SettleOutcome> {
  const started = performance.now()
  const goal = goalOf(call)
  try {
    for (;;) {
      const ms = performance.now() - started
      if (readSignals().challenge === true) return outcome('challenge', ms)
      if (goal.reached()) return outcome('ok', ms)
      if (ms >= call.cap_ms) return outcome(goal.atCap, ms)
      await sleep(Math.min(call.poll_ms, call.cap_ms - ms))
    }
  } finally {
    goal.stop()
  }
}

function goalOf(call: SettleCall): Goal {
  const expect = 'expect' in call.action ? call.action.expect : undefined
  if (expect !== undefined) return { reached: () => holds(expect, call.before), atCap: 'expect_failed', stop: () => undefined }
  let changed = performance.now()
  const observer = new MutationObserver(() => {
    changed = performance.now()
  })
  observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
  return { reached: () => performance.now() - changed >= call.quiet_ms, atCap: 'ok', stop: () => observer.disconnect() }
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
      return element === undefined || !isElementVisible(element)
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

function outcome(result: SettleOutcome['result'], ms: number): SettleOutcome {
  return { result, ms: Math.round(ms), stage: classifyStage(readStageFacts([])) }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
