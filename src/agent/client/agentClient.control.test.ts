import { afterEach, describe, expect, it } from 'vitest'
import type { JsonObject } from '../agent-contracts'
import {
  RIG_CHAT,
  createRig,
  rigPayload,
  rigPort,
  rigResumeComplete,
  rigTask,
  rigUuid,
  type Rig,
  type RigLink,
  type RigProcess,
} from './testing/client-rig'

const LISTING: JsonObject = { status_line: 'Check the pack size', verdict: 'different_pack', evidence: 'The page shows a 2 kg pack.' }
const HANDOFF: JsonObject = { status_line: 'Log in to continue', kind: 'login', reason: 'The store asks for a login.' }
const OTHER_EXEC = '1f0e2d3c-4b5a-4968-8778-695a4b3c2d1e'

const rigs: Rig[] = []

function track(rig: Rig): Rig {
  rigs.push(rig)
  return rig
}

afterEach(() => {
  for (const rig of rigs.splice(0)) rig.dispose()
})

async function row(process: RigProcess, toolUseId: string): Promise<Readonly<Record<string, unknown>> | null> {
  const [found] = await process.sql.all('SELECT frame_json, settled FROM agent_call WHERE chat_id = ? AND tool_use_id = ?', [RIG_CHAT, toolUseId])
  return found ?? null
}

async function wired(rig: Rig): Promise<{ readonly process: RigProcess; readonly link: RigLink }> {
  const process = rig.process()
  const link = await process.connect()
  if (link === null) throw new Error('the client gave no link')
  await rig.serverStart(process, link)
  return { process, link }
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined
}

function observes(rig: Rig): number {
  return rig.log.entries.filter((entry) => entry.kind === 'native' && entry.op === 'observe').length
}

describe('control tools through the UI port (N21-D1, N21-D5, N21-D25)', () => {
  it('a control call asks the port and sends the answer', async () => {
    const rig = track(createRig())
    const { process } = await wired(rig)
    const { port, asks } = rigPort({ confirm_listing: async () => ({ tool: 'confirm_listing', decision: 'user_accepted' }) })
    process.client.attachUi(port)
    const id = rig.issue('confirm_listing', LISTING)
    await rig.heal()
    expect(asks.map((ask) => [ask.request.tool, ask.request.chatId, ask.request.toolUseId, ask.request.recovered, ask.request.input])).toEqual([['confirm_listing', RIG_CHAT, id, false, LISTING]])
    expect(field(rigPayload(rig.results(id)[0]?.text ?? ''), 'decision')).toBe('user_accepted')
    expect([rig.worker.dispositions(id), observes(rig)]).toEqual([['accepted'], 0])
  })

  it('a control call waits for attachUi when no port is attached', async () => {
    const rig = track(createRig())
    const { process } = await wired(rig)
    process.detachUi()
    const id = rig.issue('confirm_listing', LISTING)
    await rig.heal()
    expect([rig.results(id), (await row(process, id))?.['frame_json']]).toEqual([[], null])
    const { port, asks } = rigPort({ confirm_listing: async () => ({ tool: 'confirm_listing', decision: 'user_rejected' }) })
    process.client.attachUi(port)
    await rig.heal()
    expect(asks).toHaveLength(1)
    expect(field(rigPayload(rig.results(id)[0]?.text ?? ''), 'decision')).toBe('user_rejected')
    expect(rig.worker.dispositions(id)).toEqual(['accepted'])
  })

  it('request_handoff resolved observes and sends a page', async () => {
    const rig = track(createRig())
    const { process } = await wired(rig)
    process.client.attachUi(rigPort({ request_handoff: async () => ({ tool: 'request_handoff', outcome: 'resolved', user_ms: 4200 }) }).port)
    const id = rig.issue('request_handoff', HANDOFF)
    await rig.heal()
    const payload = rigPayload(rig.results(id)[0]?.text ?? '')
    expect([field(payload, 'outcome'), field(payload, 'user_ms'), field(field(payload, 'page'), 'url'), observes(rig)]).toEqual(['resolved', 4200, 'https://blinkit.com/prn/whey/prid/1', 1])
    expect(rig.worker.dispositions(id)).toEqual(['accepted'])
  })

  it('a rejected ask stores and sends cancelled at once', async () => {
    const rig = track(createRig())
    const { process } = await wired(rig)
    process.client.attachUi(
      rigPort({
        request_handoff: async () => {
          throw new Error('the user closed the sheet')
        },
      }).port,
    )
    const id = rig.issue('request_handoff', HANDOFF)
    await rig.heal()
    const payload = rigPayload(rig.results(id)[0]?.text ?? '')
    expect([field(payload, 'outcome'), field(payload, 'page'), observes(rig)]).toEqual(['cancelled', undefined, 0])
    expect([rig.worker.dispositions(id), (await row(process, id))?.['settled']]).toEqual([['accepted'], 'accepted'])
  })

  it('a final task_state aborts the ask and stores nothing', async () => {
    const rig = track(createRig())
    const { process } = await wired(rig)
    const { port, asks } = rigPort({
      request_handoff: (ask) =>
        new Promise((_, reject) => {
          ask.signal.addEventListener('abort', () => reject(new Error('aborted')))
        }),
    })
    process.client.attachUi(port)
    const id = rig.issue('request_handoff', HANDOFF)
    await rig.heal()
    expect(asks.map((ask) => ask.signal.aborted)).toEqual([false])
    rig.pump(rig.worker.expire(id))
    await rig.heal()
    expect(asks.map((ask) => ask.signal.aborted)).toEqual([true])
    expect([rig.results(id), (await row(process, id))?.['frame_json'], process.client.task(RIG_CHAT)?.status]).toEqual([[], null, 'expired'])
  })

  it('a task snapshot with a lower revision is ignored, an equal one replaces', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const link = process.link(rigUuid(700_000))
    process.receive(link, rigResumeComplete(null))
    const snapshot = (revision: number, status: 'running' | 'needs_user') => ({ type: 'task_state', task: rigTask({ executorId: OTHER_EXEC, connectionId: link.connectionId, revision, status }) })
    let notified = 0
    process.client.subscribe(() => {
      notified += 1
    })
    expect(process.receive(link, snapshot(5, 'running'))).toBe('consumed')
    process.receive(link, snapshot(4, 'needs_user'))
    expect([process.client.task(RIG_CHAT)?.revision, process.client.task(RIG_CHAT)?.status, notified]).toEqual([5, 'running', 1])
    process.receive(link, snapshot(5, 'needs_user'))
    expect([process.client.task(RIG_CHAT)?.revision, process.client.task(RIG_CHAT)?.status, notified]).toEqual([5, 'needs_user', 2])
  })
})
