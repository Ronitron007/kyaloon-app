import type { SettleCall, SettleOutcome } from './bridge'
import { domQuiet, expectation } from './expectations'
import { readSignals } from './reader/signals'
import { readStage } from './reader/stage'
import { refs } from './refs'

export async function settle(call: SettleCall): Promise<SettleOutcome> {
  const started = performance.now()
  const expect = 'expect' in call.action ? call.action.expect : undefined
  const goal = expect === undefined ? domQuiet(call.quiet_ms) : expectation(expect, call.before, refs)
  const atCap: SettleOutcome['result'] = expect === undefined ? 'ok' : 'expect_failed'
  try {
    for (;;) {
      const ms = performance.now() - started
      if (readSignals().challenge === true) return outcome('challenge', ms)
      if (goal.holds()) return outcome('ok', ms)
      if (ms >= call.cap_ms) return outcome(atCap, ms)
      await sleep(Math.min(call.poll_ms, call.cap_ms - ms))
    }
  } finally {
    goal.stop()
  }
}

function outcome(result: SettleOutcome['result'], ms: number): SettleOutcome {
  return { result, ms: Math.round(ms), stage: readStage() }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
