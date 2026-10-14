import { fc, test } from '@fast-check/vitest'
import { describe, expect } from 'vitest'
import { CLEAN, CONTROL_SEEDS, STEP_SEEDS, arbScript, createWorld, type Command } from './testing/world'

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
