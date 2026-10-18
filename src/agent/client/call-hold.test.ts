import { describe, expect, it } from 'vitest'
import type { NativeMode } from '../agent-contracts'
import { holdForAgent, type HoldEnd } from './call-hold'

type Read = NativeMode | Error

interface HarnessOptions {
  readonly reads: (index: number) => Read
  readonly advance?: (sleep: number) => number
  readonly stopAfterSleeps?: number
}

interface Harness {
  readonly readsAt: number[]
  readonly sleeps: number[]
  readonly end: HoldEnd
}

async function hold(options: HarnessOptions): Promise<Harness> {
  let clock = 0
  const readsAt: number[] = []
  const sleeps: number[] = []
  const end = await holdForAgent({
    getMode: async () => {
      const read = options.reads(readsAt.length)
      readsAt.push(clock)
      if (read instanceof Error) throw read
      return read
    },
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms)
      clock += options.advance?.(sleeps.length) ?? ms
    },
    stopped: () => options.stopAfterSleeps !== undefined && sleeps.length >= options.stopAfterSleeps,
  })
  return { readsAt, sleeps, end }
}

describe('holdForAgent (CH-D2, CH-D4)', () => {
  it('mode agent at the first read ends the hold at once with one read and no sleep', async () => {
    expect(await hold({ reads: () => 'agent' })).toEqual({ readsAt: [0], sleeps: [], end: 'agent' })
  })

  it('mode user, then agent, polls every 500 ms and ends at the first agent read', async () => {
    expect(await hold({ reads: (index) => (index < 2 ? 'user' : 'agent') })).toEqual({ readsAt: [0, 500, 1000], sleeps: [500, 500], end: 'agent' })
  })

  it('mode user for the whole hold times out at the read at 60 s, after 120 polls of 500 ms', async () => {
    const { readsAt, sleeps, end } = await hold({ reads: () => 'user' })
    expect([end, readsAt.length, readsAt.at(-1), sleeps.length, sleeps.every((ms) => ms === 500)]).toEqual(['timed_out', 121, 60_000, 120, true])
  })

  it('a read at 59 999 ms keeps the hold, and the read at exactly 60 000 ms times out', async () => {
    expect(await hold({ reads: () => 'user', advance: (sleep) => (sleep === 1 ? 59_999 : 1) })).toEqual({ readsAt: [0, 59_999, 60_000], sleeps: [500, 500], end: 'timed_out' })
  })

  it.each([0, 1, 3])('stopped after %i sleeps ends the hold at the next read, with no further sleep', async (after) => {
    const { readsAt, sleeps, end } = await hold({ reads: () => 'user', stopAfterSleeps: after })
    expect([end, readsAt.length, sleeps.length]).toEqual(['stopped', after + 1, after])
  })

  it.each([0, 2])('a read that rejects after %i user reads ends the hold as unknown, with no further sleep', async (users) => {
    const { readsAt, sleeps, end } = await hold({ reads: (index) => (index < users ? 'user' : new Error('no_view')) })
    expect([end, readsAt.length, sleeps.length]).toEqual(['unknown', users + 1, users])
  })
})
