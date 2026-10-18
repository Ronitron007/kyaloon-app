import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOLD_POLL_MS } from './call-hold'
import { RIG_CHAT, createRig, rigDelivery, rigResumeComplete, rigTask, rigUuid, type Rig, type RigProcess, type RigProcessOptions } from './testing/client-rig'
import { STEP_CLICK, stepStatuses } from './testing/world'

const rigs: Rig[] = []

function track(rig: Rig): Rig {
  rigs.push(rig)
  return rig
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
})

afterEach(() => {
  vi.useRealTimers()
  for (const rig of rigs.splice(0)) rig.dispose()
})

async function wired(rig: Rig, options: RigProcessOptions = {}): Promise<RigProcess> {
  const process = rig.process(options)
  const link = await process.connect()
  if (link === null) throw new Error('the client gave no link')
  await rig.serverStart(process, link)
  return process
}

async function elapse(rig: Rig, ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= HOLD_POLL_MS) {
    rig.advance(HOLD_POLL_MS)
    await vi.advanceTimersByTimeAsync(HOLD_POLL_MS)
    await rig.settle()
  }
}

function holds(process: RigProcess): Record<string, unknown>[] {
  return process.events.filter((event) => event.event === 'agent.call_hold').map((event) => event.fields)
}

function nativeSteps(rig: Rig): number {
  return rig.log.entries.filter((entry) => entry.kind === 'native' && entry.op === 'step').length
}

async function settledOf(process: RigProcess, toolUseId: string): Promise<unknown> {
  const [found] = await process.sql.all('SELECT settled FROM agent_call WHERE chat_id = ? AND tool_use_id = ?', [RIG_CHAT, toolUseId])
  return found?.['settled']
}

function resends(process: RigProcess, toolUseId: string): number {
  return process.delivered.filter((frame) => {
    const block = frame['block']
    return frame['type'] === 'tool_use' && frame['pending'] === true && typeof block === 'object' && block !== null && 'id' in block && block.id === toolUseId
  }).length
}

function sentIds(rig: Rig, ids: readonly string[]): string[] {
  return ids.filter((id) => rig.results(id).length > 0)
}

async function heldStep(rig: Rig, process: RigProcess): Promise<string> {
  rig.native.touchPage(process.id)
  const id = rig.issue('browser_step', STEP_CLICK.input)
  await rig.heal()
  return id
}

describe('the 60 s call hold of a browser_step (CH-D1 to CH-D6)', () => {
  it('a step in agent mode reaches the native step with no timer and logs no call hold', async () => {
    const rig = track(createRig())
    const process = await wired(rig)
    const id = rig.issue('browser_step', STEP_CLICK.input)
    await rig.heal()
    expect([rig.native.steps(id), stepStatuses(rig.results(id)[0]?.text ?? ''), holds(process)]).toEqual([1, [['ok', null]], []])
  })

  it('a step in user mode reaches the native step only after the mode is agent, and sends one ok result', async () => {
    const rig = track(createRig())
    const process = await wired(rig)
    const id = await heldStep(rig, process)
    await elapse(rig, 2_000)
    const held = [rig.native.steps(id), rig.results(id)]
    await rig.native.modeFor(process.id).resume()
    await elapse(rig, HOLD_POLL_MS)
    await rig.heal()
    expect(held).toEqual([0, []])
    expect([rig.native.steps(id), rig.results(id).length, stepStatuses(rig.results(id)[0]?.text ?? ''), rig.worker.dispositions(id)]).toEqual([1, 1, [['ok', null]], ['accepted']])
    expect(holds(process)).toEqual([{ chat_id: RIG_CHAT, tool_use_id: id, end: 'agent', held_ms: 2_500 }])
  })

  it('with no resume, the step reaches the native step at 60 s and sends refused_user_control', async () => {
    const rig = track(createRig())
    const process = await wired(rig)
    const id = await heldStep(rig, process)
    await elapse(rig, 59_500)
    const held = [rig.native.steps(id), rig.results(id)]
    await elapse(rig, HOLD_POLL_MS)
    await rig.heal()
    expect(held).toEqual([0, []])
    expect([rig.native.steps(id), stepStatuses(rig.results(id)[0]?.text ?? ''), rig.worker.dispositions(id)]).toEqual([1, [['refused_user_control', 'user_control']], ['accepted']])
    expect(holds(process)).toEqual([{ chat_id: RIG_CHAT, tool_use_id: id, end: 'timed_out', held_ms: 60_000 }])
  })

  it('an end of the task during the hold sends no native step and no result, and settles the row task_final', async () => {
    const rig = track(createRig())
    const process = await wired(rig)
    const id = await heldStep(rig, process)
    await elapse(rig, 1_000)
    rig.pump(rig.worker.expire(id))
    await rig.settle()
    await elapse(rig, 60_000)
    await rig.heal()
    expect([nativeSteps(rig), rig.results(id), await settledOf(process, id), process.client.task(RIG_CHAT)?.status]).toEqual([0, [], 'task_final', 'expired'])
    expect(holds(process)).toEqual([{ chat_id: RIG_CHAT, tool_use_id: id, end: 'stopped', held_ms: 1_500 }])
  })

  it('a stop of the client during the hold ends the hold at the next poll and sends no native step', async () => {
    const rig = track(createRig())
    let reads = 0
    const process = await wired(rig, {
      wrapNative: (native) => ({
        ...native,
        getMode: () => {
          reads += 1
          return native.getMode()
        },
      }),
    })
    const id = await heldStep(rig, process)
    await elapse(rig, 1_000)
    const before = reads
    await process.client.stop({ forget: false })
    await elapse(rig, 60_000)
    await rig.heal()
    expect([before, reads - before, nativeSteps(rig), rig.results(id)]).toEqual([3, 1, 0, []])
  })

  it('a kill during the hold sends no native step, and the next process recovers the claimed row as outcome_unknown app_restarted', async () => {
    const rig = track(createRig())
    const first = await wired(rig)
    const id = await heldStep(rig, first)
    await elapse(rig, 1_000)
    rig.kill(first)
    const second = rig.process()
    await second.connect()
    await rig.heal()
    await elapse(rig, 60_000)
    await rig.heal()
    const sent = rig.results(id)
    expect([nativeSteps(rig), sent.map((send) => send.process), stepStatuses(sent[0]?.text ?? '')]).toEqual([0, [2], [['outcome_unknown', 'app_restarted']]])
    expect([rig.worker.dispositions(id), await settledOf(second, id)]).toEqual([['accepted'], 'accepted'])
  })

  it('a resend with pending: true during the hold attaches to the held step, so one native step and one accepted result go out (CH-D1)', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const first = await process.connect()
    if (first === null) throw new Error('the client gave no link')
    await rig.serverStart(process, first)
    const id = await heldStep(rig, process)
    await elapse(rig, 1_000)
    rig.drop(first)
    const second = await process.connect()
    if (second === null) throw new Error('the client gave no second link')
    await rig.settle()
    await elapse(rig, 1_000)
    const held = [resends(process, id), rig.native.steps(id), rig.results(id)]
    await rig.native.modeFor(process.id).resume()
    await elapse(rig, HOLD_POLL_MS)
    await rig.heal()
    expect(held).toEqual([1, 0, []])
    expect([nativeSteps(rig), rig.results(id).map((send) => send.connectionId), stepStatuses(rig.results(id)[0]?.text ?? ''), rig.worker.dispositions(id)]).toEqual([
      1,
      [second.connectionId],
      [['ok', null]],
      ['accepted'],
    ])
  })

  it('a native observe for the recovery of another call ends while a step holds, so the hold is outside native() (CH-D1)', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const executorId = (await process.hello()).executor_id
    const link = process.link(rigUuid(700_000))
    process.receive(link, rigResumeComplete(null))
    await rig.settle()
    process.receive(link, { type: 'task_state', task: rigTask({ executorId, connectionId: link.connectionId }) })
    await rig.settle()
    rig.native.touchPage(process.id)
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_1_0', input: STEP_CLICK.input }))
    await rig.heal()
    await elapse(rig, 1_000)
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_2_0', input: STEP_CLICK.input, pending: true }))
    await rig.heal()
    const during = [rig.native.steps('tu_1_0'), sentIds(rig, ['tu_1_0', 'tu_2_0']), stepStatuses(rig.results('tu_2_0')[0]?.text ?? '')]
    await rig.native.modeFor(process.id).resume()
    await elapse(rig, HOLD_POLL_MS)
    await rig.heal()
    expect(during).toEqual([0, ['tu_2_0'], [['outcome_unknown', 'recovery_without_receipt']]])
    expect([rig.native.steps('tu_1_0'), sentIds(rig, ['tu_1_0', 'tu_2_0']), stepStatuses(rig.results('tu_1_0')[0]?.text ?? '')]).toEqual([1, ['tu_1_0', 'tu_2_0'], [['ok', null]]])
  })
})
