import { fc, test } from '@fast-check/vitest'
import { describe, expect, it } from 'vitest'
import { CLEAN, CONTROL_SEEDS, STEP_CLICK, STEP_SEEDS, arbScript, createWorld, stepStatuses, type Command } from './testing/world'

const SEED = process.env.FC_SEED === undefined || process.env.FC_SEED === '' ? null : Number(process.env.FC_SEED)

function params(numRuns: number): { readonly numRuns: number; readonly seed?: number } {
  return SEED === null ? { numRuns } : { numRuns, seed: SEED }
}

async function holds(script: readonly Command[], sqlTicks: number): Promise<void> {
  const world = createWorld({ sqlTicks })
  try {
    await world.run([...script, { kind: 'heal' }])
    expect(await world.check()).toEqual(CLEAN)
  } finally {
    await world.dispose()
  }
}

describe('the exactly-once properties over random scripts (N21-D40)', () => {
  test.prop([arbScript({ minCalls: 100, maxCalls: 100, maxFaultsPerCall: 2, seeds: [...STEP_SEEDS, ...CONTROL_SEEDS] }), fc.nat(3)], params(100))(
    'P1 to P5 hold for scripts of exactly 100 issue commands and up to 200 fault commands',
    holds,
    120_000,
  )

  test.prop([arbScript({ minCalls: 1, maxCalls: 12, maxFaultsPerCall: 5, seeds: [...STEP_SEEDS, ...CONTROL_SEEDS] }), fc.nat(3)], params(1000))(
    'P1 to P5 hold for scripts of up to 12 calls',
    holds,
    120_000,
  )
})

describe('a fail command before a browser_step (N21-D40)', () => {
  it('fails the configureTask of that step, so the step sends not_run not_sent and no native step', async () => {
    const world = createWorld()
    try {
      await world.run([{ kind: 'issue', call: STEP_CLICK }, { kind: 'heal' }, { kind: 'fail', code: 'busy' }, { kind: 'issue', call: STEP_CLICK }, { kind: 'heal' }])
      const id = world.calls('browser_step')[1] ?? ''
      expect([world.native.steps(id), stepStatuses(world.results(id)[0]?.text ?? ''), world.worker.dispositions(id)]).toEqual([0, [['not_run', 'not_sent']], ['accepted']])
      expect(await world.check()).toEqual(CLEAN)
    } finally {
      await world.dispose()
    }
  })
})
