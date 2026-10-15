import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JsonObject } from '../agent-contracts'
import { ACK_TIMEOUT_MS } from './agentClient'
import { RIG_CHAT, createRig, rigDelivery, rigResumeComplete, rigTask, rigUuid, type Rig, type RigLink, type RigProcess } from './testing/client-rig'

const CLICK: JsonObject = { status_line: 'Open the product', actions: [{ type: 'click', ref: 3 }] }

const rigs: Rig[] = []

function track(rig: Rig): Rig {
  rigs.push(rig)
  return rig
}

afterEach(() => {
  for (const rig of rigs.splice(0)) rig.dispose()
})

async function row(process: RigProcess, toolUseId: string): Promise<Readonly<Record<string, unknown>> | null> {
  const [found] = await process.sql.all('SELECT frame_json, submission_id, settled FROM agent_call WHERE chat_id = ? AND tool_use_id = ?', [RIG_CHAT, toolUseId])
  return found ?? null
}

function submissions(link: RigLink): unknown[] {
  return link.sent.map((text) => JSON.parse(text)).filter((frame) => frame.type === 'tool_result').map((frame) => frame.turn_id)
}

async function wired(rig: Rig): Promise<{ readonly process: RigProcess; readonly link: RigLink }> {
  const process = rig.process()
  const link = await process.connect()
  if (link === null) throw new Error('the client gave no link')
  await rig.serverStart(process, link)
  return { process, link }
}

async function unacked(rig: Rig): Promise<{ readonly process: RigProcess; readonly link: RigLink; readonly id: string; readonly submission: string }> {
  const { process, link } = await wired(rig)
  rig.worker.loseNextAck()
  const id = rig.issue('browser_step', CLICK)
  await rig.heal()
  const stored = await row(process, id)
  const submission = stored?.['submission_id']
  if (typeof submission !== 'string' || stored?.['settled'] !== null) throw new Error('the call has no unsettled frame')
  return { process, link, id, submission }
}

describe('acks (N21-D26)', () => {
  it('an ack that names the stored submission settles the row', async () => {
    const rig = track(createRig())
    const { process } = await wired(rig)
    const id = rig.issue('browser_step', CLICK)
    await rig.heal()
    expect(rig.worker.dispositions(id)).toEqual(['accepted'])
    expect((await row(process, id))?.['settled']).toBe('accepted')
  })

  it('an ack with another turn_id settles nothing', async () => {
    const rig = track(createRig())
    const { process, link, id, submission } = await unacked(rig)
    const ack = { type: 'tool_result_ack', turn_id: rigUuid(555_000), tool_use_id: id, disposition: 'accepted', result_seq: 9 }
    expect(process.receive(link, ack)).toBe('consumed')
    await rig.settle()
    expect((await row(process, id))?.['settled']).toBeNull()
    process.receive(link, { ...ack, turn_id: submission })
    await rig.settle()
    expect((await row(process, id))?.['settled']).toBe('accepted')
  })

  it.each(['result_conflict', 'turn_conflict'])('result_conflict and turn_conflict settle the row as that code (%s)', async (code) => {
    const rig = track(createRig())
    const { process, link, id, submission } = await unacked(rig)
    expect(process.receive(link, { type: 'error', code, message: 'This question has another answer.', turn_id: submission })).toBe('consumed')
    await rig.settle()
    expect((await row(process, id))?.['settled']).toBe(code)
  })

  it('tool_pending settles the row as unknown_call', async () => {
    const rig = track(createRig())
    const { process, link } = await wired(rig)
    const executorId = (await process.hello()).executor_id
    process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_404_0', input: CLICK }))
    await rig.heal()
    expect(rig.worker.dispositions('tu_404_0')).toEqual(['tool_pending'])
    expect((await row(process, 'tu_404_0'))?.['settled']).toBe('unknown_call')
  })

  it('executor_mismatch with a turn_id keeps the row owed, and the next ready link resends', async () => {
    const rig = track(createRig())
    const { process, link } = await wired(rig)
    const id = rig.issue('browser_step', CLICK)
    await rig.settle()
    const thief = rig.worker.openSocket()
    rig.worker.receive(thief.connectionId, JSON.stringify({ type: 'resume', last_seq: 0, agent: await process.hello() }))
    await rig.release()
    expect(rig.worker.dispositions(id)).toEqual(['executor_mismatch'])
    expect((await row(process, id))?.['settled']).toBeNull()
    rig.worker.closeSocket(thief.connectionId)
    const next = await process.connect()
    await rig.heal()
    const sent = rig.results(id)
    expect(sent.map((send) => send.connectionId)).toEqual([link.connectionId, next?.connectionId])
    expect(new Set(sent.map((send) => send.text)).size).toBe(1)
    expect(rig.worker.dispositions(id)).toEqual(['executor_mismatch', 'accepted'])
    expect([(await row(process, id))?.['settled'], rig.native.steps(id)]).toEqual(['accepted', 1])
  })

  it('a Start row that the Worker answers with executor_mismatch settles, so the chat is not held and no later link resends it', async () => {
    const rig = track(createRig())
    const process = rig.process()
    const executorId = (await process.hello()).executor_id
    const pending = { tool_use_id: 'tu_1_0', name: 'start_purchase_task', phase: 'start', expires_at: rig.now() + 600_000 } as const
    const base = { executorId, settings: null, active_run_id: null, executor: null }
    const first = process.link(rigUuid(700_000))
    process.receive(first, rigResumeComplete(rigTask({ ...base, connectionId: first.connectionId, status: 'created', pending })))
    await rig.settle()
    expect(await process.client.cancelStart(RIG_CHAT, 'tu_1_0')).toBe('cancelled')
    const [submission] = submissions(first)
    expect(process.receive(first, { type: 'error', code: 'executor_mismatch', message: 'This phone does not run this task.', turn_id: submission })).toBe('consumed')
    await rig.settle()
    first.live = false
    const next = process.link(rigUuid(700_001))
    process.receive(next, rigResumeComplete(rigTask({ ...base, connectionId: next.connectionId, status: 'expired', pending: null, revision: 4 })))
    await rig.settle()
    expect([(await row(process, 'tu_1_0'))?.['settled'], process.client.holds(RIG_CHAT), submissions(next)]).toEqual(['executor_mismatch', false, []])
  })
})

describe('the ack timer', () => {
  it('an unacked result on a live link replaces the link after ACK_TIMEOUT_MS, and an acked result replaces nothing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      const rig = track(createRig())
      const { link } = await wired(rig)
      const acked = rig.issue('browser_step', CLICK)
      await rig.heal()
      await vi.advanceTimersByTimeAsync(2 * ACK_TIMEOUT_MS)
      expect([rig.worker.dispositions(acked), link.replaced]).toEqual([['accepted'], []])
      rig.worker.loseNextAck()
      rig.issue('browser_step', CLICK)
      await rig.heal()
      await vi.advanceTimersByTimeAsync(ACK_TIMEOUT_MS - 1)
      expect(link.replaced).toEqual([])
      await vi.advanceTimersByTimeAsync(ACK_TIMEOUT_MS)
      expect(link.replaced).toEqual(['ack_timeout'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('a result error that leaves the row owed replaces the link after ACK_TIMEOUT_MS, so the next resume resends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      const rig = track(createRig())
      const { process, link } = await wired(rig)
      const id = rig.issue('browser_step', CLICK)
      await rig.settle()
      const thief = rig.worker.openSocket()
      rig.worker.receive(thief.connectionId, JSON.stringify({ type: 'resume', last_seq: 0, agent: await process.hello() }))
      await rig.release()
      expect([rig.worker.dispositions(id), (await row(process, id))?.['settled'], link.replaced]).toEqual([['executor_mismatch'], null, []])
      await vi.advanceTimersByTimeAsync(2 * ACK_TIMEOUT_MS)
      expect(link.replaced).toEqual(['ack_timeout'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('a row that each resend leaves owed replaces the link once after ACK_TIMEOUT_MS, and no later ready link replaces again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      const rig = track(createRig())
      const process = rig.process()
      const executorId = (await process.hello()).executor_id
      let link = process.link(rigUuid(700_000))
      process.receive(link, rigResumeComplete(rigTask({ executorId, connectionId: link.connectionId })))
      await rig.settle()
      process.receive(link, rigDelivery({ link, executorId, toolUseId: 'tu_1_0', input: CLICK }))
      await rig.heal()
      const [submission] = submissions(link)
      const replaced: string[][] = []
      for (let round = 1; round <= 3; round += 1) {
        expect(submissions(link)).toEqual([submission])
        expect(process.receive(link, { type: 'error', code: 'task_not_running', message: 'This task is not running.', turn_id: submission })).toBe('consumed')
        await rig.settle()
        await vi.advanceTimersByTimeAsync(ACK_TIMEOUT_MS)
        replaced.push([...link.replaced])
        link.live = false
        link = process.link(rigUuid(700_000 + round))
        process.receive(link, rigResumeComplete(rigTask({ executorId, connectionId: link.connectionId, revision: 3 + round })))
        await rig.settle()
      }
      expect(replaced).toEqual([['ack_timeout'], [], []])
    } finally {
      vi.useRealTimers()
    }
  })

  it('a result sent while the ack timer of an earlier, acked result runs still gets its own ack deadline', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      const rig = track(createRig())
      const { link } = await wired(rig)
      const acked = rig.issue('browser_step', CLICK)
      await rig.heal()
      await vi.advanceTimersByTimeAsync(ACK_TIMEOUT_MS / 2)
      rig.worker.loseNextAck()
      rig.issue('browser_step', CLICK)
      await rig.heal()
      await vi.advanceTimersByTimeAsync(ACK_TIMEOUT_MS / 2)
      expect([rig.worker.dispositions(acked), link.replaced]).toEqual([['accepted'], []])
      await vi.advanceTimersByTimeAsync(ACK_TIMEOUT_MS)
      expect(link.replaced).toEqual(['ack_timeout'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('a dead link gets no replace from the ack timer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      const rig = track(createRig())
      const { link } = await wired(rig)
      rig.worker.loseNextAck()
      rig.issue('browser_step', CLICK)
      await rig.heal()
      rig.drop(link)
      await vi.advanceTimersByTimeAsync(2 * ACK_TIMEOUT_MS)
      expect(link.replaced).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('frames that end no chat turn (constraint 14)', () => {
  it('a heartbeat error with no ID is consumed and ends no chat turn', async () => {
    const rig = track(createRig())
    const { process, link } = await wired(rig)
    expect(process.receive(link, { type: 'error', code: 'executor_mismatch', message: 'This phone does not run this task.' })).toBe('consumed')
    expect(process.receive(link, { type: 'error', code: 'task_not_running', message: 'This task is not running.' })).toBe('consumed')
    expect(process.receive(link, { type: 'error', code: 'internal_error', message: 'Something failed.' })).toBe('pass')
    expect(process.receive(link, { type: 'error', code: 'tool_pending', message: 'Answer the open question first.', turn_id: rigUuid(555_001) })).toBe('pass')
  })

  it.each(['result_conflict', 'invalid_tool_result'])('an error with code %s that names a chat turn goes to the chat, so an MCQ answer error ends its turn at once', async (code) => {
    const rig = track(createRig())
    const { process, link } = await wired(rig)
    const chatTurn = rigUuid(555_003)
    expect(process.receive(link, { type: 'error', code, message: 'This answer is not accepted.', turn_id: chatTurn })).toBe('pass')
    expect(process.receive(link, { type: 'error', code, message: 'This answer is not accepted.' })).toBe('consumed')
  })

  it('a cancel_step frame is consumed and changes nothing', async () => {
    const rig = track(createRig())
    const { process, link } = await wired(rig)
    const id = rig.issue('browser_step', CLICK)
    await rig.settle()
    expect(process.receive(link, { type: 'cancel_step', task_id: rig.worker.taskState()?.task_id, tool_use_id: id })).toBe('consumed')
    await rig.heal()
    expect([rig.native.steps(id), rig.worker.dispositions(id)]).toEqual([1, ['accepted']])
    expect(process.events.map((event) => event.event)).toContain('agent_client.cancel_step')
  })

  it('a turn_end with a sent submission ID is consumed', async () => {
    const rig = track(createRig())
    const { process, link, submission } = await unacked(rig)
    expect(process.receive(link, { type: 'turn_end', turn_id: submission, seq: 9, resume_seq: 9 })).toBe('consumed')
    expect(process.receive(link, { type: 'turn_end', turn_id: rigUuid(555_002), seq: 9, resume_seq: 9 })).toBe('pass')
    expect(process.receive(process.link(rigUuid(700_009)), { type: 'turn_end', turn_id: submission, seq: 9, resume_seq: 9 })).toBe('pass')
  })
})
