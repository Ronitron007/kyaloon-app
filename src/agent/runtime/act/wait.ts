import type { NativeAction } from '../../agent-contracts'
import type { RefRegistry } from '../refs'
import { normalizeWhiteSpace } from '../text'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'
import type { Done, Prepared } from './targets'

type WaitAction = Extract<NativeAction, { type: 'wait_for' }>

const POLL_MS = 100
const DOM_QUIET_MS = 300
const FRAME_FALLBACK_MS = 50

export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, FRAME_FALLBACK_MS)
    requestAnimationFrame(() => {
      clearTimeout(timer)
      resolve()
    })
  })
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function poll(timeoutMs: number, holds: () => boolean): Promise<boolean> {
  const end = performance.now() + timeoutMs
  for (;;) {
    if (holds()) return true
    const left = end - performance.now()
    if (left <= 0) return false
    await sleep(Math.min(POLL_MS, left))
  }
}

export async function quietFor(quietMs: number, capMs: number): Promise<boolean> {
  let last = performance.now()
  const observer = new MutationObserver(() => {
    last = performance.now()
  })
  observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
  try {
    return await poll(capMs, () => performance.now() - last >= quietMs)
  } finally {
    observer.disconnect()
  }
}

export function prepareWait(action: WaitAction, registry: RefRegistry): Prepared {
  return { run: () => waitFor(action, registry) }
}

async function waitFor(action: WaitAction, registry: RefRegistry): Promise<Done> {
  const met = 'dom_stable' in action ? await quietFor(DOM_QUIET_MS, action.timeout_ms) : await poll(action.timeout_ms, condition(action, registry))
  return met ? { status: 'ok' } : { status: 'timeout', reason: 'wait_expired' }
}

function condition(action: Exclude<WaitAction, { dom_stable: true }>, registry: RefRegistry): () => boolean {
  if ('text_visible' in action) {
    const needle = normalizeWhiteSpace(action.text_visible).toLowerCase()
    return () => normalizeWhiteSpace(document.body?.innerText ?? '').toLowerCase().includes(needle)
  }
  if ('url_contains' in action) return () => location.href.includes(action.url_contains)
  return () => {
    const element = registry.element(action.ref_gone)
    return element === undefined || !element.isConnected || !isElementVisible(element)
  }
}
