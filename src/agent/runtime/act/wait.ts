import type { Action } from '../../agent-contracts'
import type { ActOutcome } from '../bridge'
import { findLine } from '../reader/lines'
import type { RefRegistry } from '../refs'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'

type WaitFor = Extract<Action, { type: 'wait_for' }>

const POLL_MS = 100
const QUIET_MS = 300
// A web view that the app does not show runs no animation frame, so a timer ends each frame wait.
const FRAME_FALLBACK_MS = 100

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** The next animation frame, or at most 100 ms when the browser runs no frame. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, FRAME_FALLBACK_MS)
    requestAnimationFrame(() => {
      clearTimeout(timer)
      resolve()
    })
  })
}

// The same text walker as the reads, so a wait never sees the value of a field.
function textVisible(text: string): boolean {
  const body = document.body
  return body !== null && findLine(body, text) !== undefined
}

function refGone(ref: number, registry: RefRegistry): boolean {
  const element = registry.element(ref)
  return element === undefined || !element.isConnected || !isElementVisible(element)
}

/**
 * Polls the condition every 100 ms until it holds or `timeout_ms` ends. `dom_stable` means no DOM change for 300 ms.
 * A `ref_gone` with a ref that this document never gave (another document, or no such number) does not run.
 */
export async function waitFor(action: WaitFor, registry: RefRegistry): Promise<ActOutcome> {
  if ('ref_gone' in action && !registry.knows(action.ref_gone)) return { status: 'not_run', reason: 'ref_unknown' }
  const start = performance.now()
  let lastChange = start
  const observer = new MutationObserver(() => {
    lastChange = performance.now()
  })
  let holds: () => boolean
  if ('dom_stable' in action) {
    observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
    holds = () => performance.now() - lastChange >= QUIET_MS
  } else if ('text_visible' in action) {
    holds = () => textVisible(action.text_visible)
  } else if ('url_contains' in action) {
    holds = () => location.href.includes(action.url_contains)
  } else {
    holds = () => refGone(action.ref_gone, registry)
  }
  try {
    for (;;) {
      if (holds()) return { status: 'ok' }
      const left = action.timeout_ms - (performance.now() - start)
      if (left <= 0) return { status: 'timeout', reason: 'wait_expired' }
      await sleep(Math.min(POLL_MS, left))
    }
  } finally {
    observer.disconnect()
  }
}
