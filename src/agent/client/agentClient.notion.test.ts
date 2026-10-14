import fc from 'fast-check'
import { afterEach, describe, expect, it } from 'vitest'
import { parseContract, submissionDigestInput } from '../agent-contracts'
import { CLEAN, STEP_CLICK, STEP_FOUR, STEP_SCROLL, STEP_SEEDS, arbScript, createWorld, payloadText, stepStatuses, type Command, type World } from './testing/world'

const worlds: World[] = []

function track(world: World): World {
  worlds.push(world)
  return world
}

afterEach(async () => {
  for (const world of worlds.splice(0)) await world.dispose()
})

function lastCall(world: World): string {
  const id = world.calls().at(-1)
  if (id === undefined) throw new Error('the world issued no call')
  return id
}

function settledOf(world: World, toolUseId: string): string | null {
  return world.rows().find((row) => row.toolUseId === toolUseId)?.settled ?? null
}

function digestOf(text: string): string {
  const frame = parseContract('BuyingToolResultFrame', JSON.parse(text))
  if (!frame.ok) throw new Error('the text is not a BuyingToolResultFrame')
  return submissionDigestInput(frame.value)
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined
}

describe('the node 21 Notion tests (N21-D5, N21-D17, N21-D40)', () => {
  it('100 random browser_step calls through the fake native layer: each tool_use_id gets exactly one acked result, and step runs at most once per call', async () => {
    const [script] = fc.sample(arbScript({ minCalls: 100, maxCalls: 100, maxFaultsPerCall: 2, seeds: STEP_SEEDS }), { seed: 21, numRuns: 1 })
    if (script === undefined) throw new Error('fast-check gave no script')
    const world = track(createWorld())
    await world.run([...script, { kind: 'heal' }])
    const issued = script.filter((command) => command.kind === 'issue').length
    const steps = world.calls('browser_step')
    expect(issued).toBe(100)
    expect(steps).toHaveLength(100)
    expect(steps.filter((id) => world.worker.dispositions(id).filter((answer) => answer === 'accepted').length !== 1)).toEqual([])
    expect(steps.filter((id) => !['accepted', 'duplicate'].includes(settledOf(world, id) ?? 'none'))).toEqual([])
    expect(steps.filter((id) => world.native.steps(id) > 1)).toEqual([])
    expect(await world.check()).toEqual(CLEAN)
  }, 60_000)

  it('a kill between the frame store and the ack: on relaunch the stored result goes out once with the same digest and step does not run again', async () => {
    const world = track(createWorld())
    await world.run([{ kind: 'issue', call: STEP_CLICK }, { kind: 'lose_ack' }, { kind: 'reply', pick: 0 }])
    const id = lastCall(world)
    const first = world.results(id)
    expect([first.length, settledOf(world, id)]).toEqual([1, null])
    await world.run([{ kind: 'kill', afterWrites: 0, edge: 'after' }, { kind: 'heal' }])
    const sent = world.results(id)
    const relaunched = sent.filter((send) => send.process === 2)
    expect(sent.map((send) => send.process)).toEqual([1, 2])
    expect(relaunched[0]?.text).toBe(first[0]?.text)
    expect(digestOf(relaunched[0]?.text ?? '')).toBe(digestOf(first[0]?.text ?? ''))
    expect(world.worker.dispositions(id)).toEqual(['accepted', 'duplicate'])
    expect([world.native.steps(id), settledOf(world, id)]).toEqual([1, 'duplicate'])
    expect(await world.check()).toEqual(CLEAN)
  })

  it('a kill after the frame store and before the send: on relaunch the stored result goes out once and step does not run again', async () => {
    const world = track(createWorld())
    await world.run([{ kind: 'issue', call: STEP_CLICK }, { kind: 'kill', afterWrites: 1, edge: 'after' }, { kind: 'reply', pick: 0 }])
    const id = lastCall(world)
    const stored = world.rows().find((row) => row.toolUseId === id)?.frame
    expect([world.processes(), typeof stored]).toEqual([2, 'string'])
    await world.run([{ kind: 'heal' }])
    expect(world.results(id).map((send) => [send.process, send.text])).toEqual([[2, stored]])
    expect([world.worker.dispositions(id), world.native.steps(id), settledOf(world, id)]).toEqual([['accepted'], 1, 'accepted'])
    expect(await world.check()).toEqual(CLEAN)
  })

  it('a take-over after action 2 of 4 returns ok, ok, refused_user_control, refused_user_control and a withheld page', async () => {
    const world = track(createWorld())
    await world.run([{ kind: 'issue', call: STEP_FOUR }, { kind: 'touch', afterAction: 2 }, { kind: 'reply', pick: 0 }, { kind: 'heal' }])
    const id = lastCall(world)
    const [sent] = world.results(id)
    const payload = payloadText(sent?.text ?? '')
    expect(stepStatuses(sent?.text ?? '')).toEqual([
      ['ok', null],
      ['ok', null],
      ['refused_user_control', 'user_control'],
      ['refused_user_control', 'user_control'],
    ])
    expect(field(payload, 'withheld')).toBe('user_control')
    expect(String(field(payload, 'observation'))).not.toContain('[last]')
    expect([world.worker.dispositions(id), world.native.steps(id)]).toEqual([['accepted'], 1])
    expect(await world.check()).toEqual(CLEAN)
  })

  it.each<{ readonly name: string; readonly recover: readonly Command[]; readonly process: number }>([
    { name: 'after a relaunch', recover: [{ kind: 'kill', afterWrites: 0, edge: 'after' }], process: 2 },
    { name: 'in the same process', recover: [{ kind: 'reconnect' }], process: 1 },
  ])('a pending redispatch with no receipt never steps, observes and reports outcome_unknown recovery_without_receipt ($name)', async ({ recover, process }) => {
    const world = track(createWorld())
    await world.run([{ kind: 'issue', call: STEP_SCROLL }, { kind: 'heal' }, { kind: 'drop_socket', halfOpen: false }, { kind: 'issue', call: STEP_FOUR }])
    const id = lastCall(world)
    expect(world.rows().some((row) => row.toolUseId === id)).toBe(false)
    await world.run([...recover, { kind: 'heal' }])
    const sent = world.results(id)
    const entries = world.log.entries
    const claimAt = entries.findIndex((entry) => entry.kind === 'sql' && entry.sql.endsWith('ON CONFLICT DO NOTHING') && entry.params[2] === id)
    const observeAt = entries.findIndex((entry, index) => index > claimAt && entry.kind === 'native' && entry.op === 'observe')
    expect(world.native.steps(id)).toBe(0)
    expect([claimAt >= 0, observeAt > claimAt]).toEqual([true, true])
    expect(sent.map((send) => send.process)).toEqual([process])
    expect(stepStatuses(sent[0]?.text ?? '')).toEqual(Array.from({ length: 4 }, () => ['outcome_unknown', 'recovery_without_receipt']))
    expect(world.worker.dispositions(id)).toEqual(['accepted'])
    expect(await world.check()).toEqual(CLEAN)
  })
})
