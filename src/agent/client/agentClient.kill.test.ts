import { afterEach, describe, expect, it } from 'vitest'
import { RIG_CHAT, RIG_SETTINGS, createRig, rigSpec, type Rig } from './testing/client-rig'
import { CLEAN, HANDOFF_LOGIN, STEP_CLICK, createWorld, payloadText, stepStatuses, type Command, type KillEdge, type World } from './testing/world'

interface Scenario {
  readonly name: string
  readonly script: readonly Command[]
  readonly sqlTicks: number
}

const STEP_CALL: readonly Command[] = [{ kind: 'issue', call: STEP_CLICK }, { kind: 'reply', pick: 0 }, { kind: 'heal' }]
const HANDOFF_CALL: readonly Command[] = [{ kind: 'issue', call: HANDOFF_LOGIN }, { kind: 'answer', pick: 0, choice: 0 }, { kind: 'reply', pick: 0 }, { kind: 'heal' }]

const SCENARIOS: readonly Scenario[] = [
  { name: 'browser_step', script: STEP_CALL, sqlTicks: 0 },
  { name: 'browser_step with async SQL', script: STEP_CALL, sqlTicks: 2 },
  { name: 'request_handoff', script: HANDOFF_CALL, sqlTicks: 0 },
]

const worlds: World[] = []
const rigs: Rig[] = []

function track(world: World): World {
  worlds.push(world)
  return world
}

afterEach(async () => {
  for (const world of worlds.splice(0)) await world.dispose()
  for (const rig of rigs.splice(0)) rig.dispose()
})

async function fullCallWrites(scenario: Scenario): Promise<number> {
  const world = createWorld({ sqlTicks: scenario.sqlTicks })
  try {
    await world.run(scenario.script)
    expect(await world.check()).toEqual(CLEAN)
    return world.writes()
  } finally {
    await world.dispose()
  }
}

const COUNTED = await Promise.all(SCENARIOS.map(async (scenario) => ({ scenario, writes: await fullCallWrites(scenario) })))

function cases(edge: KillEdge): Array<[string, number, Scenario]> {
  return COUNTED.flatMap(({ scenario, writes }) =>
    Array.from({ length: edge === 'after' ? writes + 1 : writes }, (_, k): [string, number, Scenario] => [scenario.name, k, scenario]),
  )
}

async function killed(scenario: Scenario, afterWrites: number, edge: KillEdge): Promise<World> {
  const world = track(createWorld({ sqlTicks: scenario.sqlTicks }))
  await world.run([{ kind: 'kill', afterWrites, edge }, ...scenario.script])
  return world
}

describe('a kill at each SQL write of one call (N21-D41)', () => {
  it('one full call, from the first open to the settled result, makes more than ten SQL writes in each scenario', () => {
    expect(COUNTED.map(({ scenario, writes }) => [scenario.name, writes > 10])).toEqual(SCENARIOS.map((scenario) => [scenario.name, true]))
  })

  it.each(cases('after'))('%s: for each k in 0..N, a kill after write %i, a reopen and a heal keep P1 to P5', async (_name, k, scenario) => {
    const world = await killed(scenario, k, 'after')
    expect(world.processes()).toBe(2)
    expect(await world.check()).toEqual(CLEAN)
  })

  it.each(cases('before'))('%s: a kill at the attempt of the write after write %i, after every side effect before it, keeps P1 to P5', async (_name, k, scenario) => {
    const world = await killed(scenario, k, 'before')
    expect(world.processes()).toBe(2)
    expect(await world.check()).toEqual(CLEAN)
  })

  it('a kill while the native step is held keeps P1 to P5, and the next process reports app_restarted with no second step', async () => {
    const world = track(createWorld())
    await world.run([{ kind: 'issue', call: STEP_CLICK }, { kind: 'kill', afterWrites: 0, edge: 'after' }, { kind: 'heal' }])
    const id = world.calls('browser_step')[0] ?? ''
    const sent = world.results(id)
    expect([world.processes(), world.native.steps(id)]).toEqual([2, 1])
    expect(sent.map((send) => send.process)).toEqual([2])
    expect(stepStatuses(sent[0]?.text ?? '')).toEqual([['outcome_unknown', 'app_restarted']])
    expect(await world.check()).toEqual(CLEAN)
  })

  it('a kill while the Start load is held loads once, cancels that Start and runs the next call on a new task', async () => {
    const world = track(createWorld())
    await world.run([{ kind: 'start' }, { kind: 'kill', afterWrites: 0, edge: 'after' }, ...STEP_CALL])
    const starts = world.calls('start_purchase_task')
    const loads = world.log.entries.filter((entry) => entry.kind === 'native' && entry.op === 'loadUrl')
    expect([world.processes(), starts.length, loads.length]).toEqual([2, 2, 2])
    expect(starts.map((id) => world.worker.acceptedPayloads(id).map((payload) => Reflect.get(Object(payload), 'status')))).toEqual([['cancelled'], ['started']])
    expect(await world.check()).toEqual(CLEAN)
  })

  it('a kill while the UI sheet of a control call is open asks again with the next process and sends one answer', async () => {
    const world = track(createWorld())
    await world.run([{ kind: 'issue', call: HANDOFF_LOGIN }, { kind: 'kill', afterWrites: 0, edge: 'after' }, { kind: 'heal' }])
    const id = world.calls('request_handoff')[0] ?? ''
    expect(world.results(id).map((send) => send.process)).toEqual([2])
    expect(world.worker.acceptedPayloads(id).map((payload) => Reflect.get(Object(payload), 'outcome'))).toEqual(['resolved'])
    expect(await world.check()).toEqual(CLEAN)
  })

  it('a kill between the frame store and the send sends nothing from the dead process, and the next process sends the stored text once', async () => {
    const world = track(createWorld())
    await world.run([{ kind: 'issue', call: STEP_CLICK }, { kind: 'kill', afterWrites: 1, edge: 'after' }, { kind: 'reply', pick: 0 }, { kind: 'heal' }])
    const id = world.calls('browser_step')[0] ?? ''
    const stored = world.rows().find((row) => row.toolUseId === id)?.frame
    expect(world.results(id).map((send) => [send.process, send.text])).toEqual([[2, stored]])
    expect([world.native.steps(id), world.worker.dispositions(id), payloadText(stored ?? '') !== undefined]).toEqual([1, ['accepted'], true])
    expect(await world.check()).toEqual(CLEAN)
  })

  it.fails('a restart with a granted Start and no row cancels that Start even when the UI presses Start before the ready-link reconcile reads the ledger', async () => {
    const rig = createRig()
    rigs.push(rig)
    const first = rig.process()
    const firstLink = await first.connect()
    if (firstLink === null) throw new Error('the first process gave no link')
    rig.pump(rig.worker.createTask(rigSpec()))
    await rig.settle()
    const start = rig.worker.taskState()?.pending?.tool_use_id ?? ''
    void first.client.start({ chatId: RIG_CHAT, toolUseId: start, targetId: 't1', settings: RIG_SETTINGS })
    rig.drop(firstLink)
    rig.kill(first)
    await rig.settle()
    expect([rig.worker.taskState()?.start_grant === undefined, rig.results(start)]).toEqual([false, []])
    const second = rig.process()
    await second.connect()
    const outcome = second.client.start({ chatId: RIG_CHAT, toolUseId: start, targetId: 't1', settings: RIG_SETTINGS })
    await rig.heal()
    expect(await outcome).toEqual({ kind: 'refused', code: 'task_busy' })
    expect([rig.worker.openCalls(), rig.results(start).length, rig.worker.taskState()?.status]).toEqual([[], 1, 'abandoned'])
  })
})
