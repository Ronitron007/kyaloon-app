import type { NativeAction } from '../../agent-contracts'
import { domQuiet, expectation, type Condition } from '../expectations'
import { refs } from '../refs'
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

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function until(condition: Condition, capMs: number): Promise<boolean> {
  const end = performance.now() + capMs
  try {
    for (;;) {
      if (condition.holds()) return true
      const left = end - performance.now()
      if (left <= 0) return false
      await sleep(Math.min(POLL_MS, left))
    }
  } finally {
    condition.stop()
  }
}

export function quietFor(quietMs: number, capMs: number): Promise<boolean> {
  return until(domQuiet(quietMs), capMs)
}

/** A `ref_gone` with a ref that this document never gave (another document, or no such number) does not run (spec 5.1). */
export function prepareWait(action: WaitAction): Prepared {
  if ('ref_gone' in action && !refs.knows(action.ref_gone)) return { status: 'not_run', reason: 'ref_unknown' }
  return { run: () => waitFor(action) }
}

async function waitFor(action: WaitAction): Promise<Done> {
  const met = await until(conditionOf(action), action.timeout_ms)
  return met ? { status: 'ok' } : { status: 'timeout', reason: 'wait_expired' }
}

function conditionOf(action: WaitAction): Condition {
  if ('dom_stable' in action) return domQuiet(DOM_QUIET_MS)
  if ('text_visible' in action) return expectation({ kind: 'appears', text: action.text_visible }, undefined)
  if ('url_contains' in action) return expectation({ kind: 'url_contains', value: action.url_contains }, undefined)
  return expectation({ kind: 'gone', ref: action.ref_gone }, undefined)
}
