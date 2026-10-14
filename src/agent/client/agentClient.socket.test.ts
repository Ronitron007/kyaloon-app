import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseContract, type JsonObject } from '../agent-contracts'
import { goldenText } from '../browser/testSupport'
import { FakeSocket, makeSession } from '../../lib/chat/stream/direct-test-kit'
import { AGENT_CONTRACT } from './contract'
import { RIG_CHAT, RIG_SETTINGS, RIG_START_MS, RIG_TASK, createRig, rigSpec, rigUuid, type Rig, type RigProcess } from './testing/client-rig'
import type { WorkerOut } from './testing/fake-worker'

const CLICK: JsonObject = { status_line: 'Open the product', actions: [{ type: 'click', ref: 3 }] }

const rigs: Rig[] = []

beforeEach(() => {
  vi.useFakeTimers({ now: RIG_START_MS, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
})

afterEach(() => {
  vi.useRealTimers()
  for (const rig of rigs.splice(0)) rig.dispose()
})

interface Bridge {
  readonly rig: Rig
  readonly process: RigProcess
  flow(): Promise<void>
  deliver(out: readonly WorkerOut[]): void
  connection(socket: FakeSocket | undefined): string
  results(socket: FakeSocket | undefined): string[]
  serverStart(): Promise<string>
}

function bridge(options: { readonly expiresInS?: number } = {}): Bridge {
  const rig = createRig()
  rigs.push(rig)
  const process = rig.process()
  const connections = new Map<FakeSocket, string>()
  const forwarded = new Map<FakeSocket, number>()
  const closed = new Set<string>()

  const deliver = (out: readonly WorkerOut[]) => {
    for (const item of out) {
      for (const [socket, connectionId] of connections) {
        if (connectionId === item.connectionId && socket.readyState === 1) socket.emit(item.frame)
      }
    }
  }

  const flow = async (): Promise<void> => {
    for (let round = 0; round < 200; round += 1) {
      await new Promise<void>((resolve) => setImmediate(resolve))
      let moved = false
      for (const socket of [...FakeSocket.all]) {
        const connectionId = connections.get(socket)
        if (connectionId === undefined) {
          const ready = rig.worker.openSocket()
          connections.set(socket, ready.connectionId)
          socket.open()
          const expires = options.expiresInS === undefined ? {} : { expires_at: Math.floor(Date.now() / 1000) + options.expiresInS }
          socket.emit({ ...ready.frame, ...expires })
          moved = true
          continue
        }
        if (socket.readyState === 3) {
          if (!closed.has(connectionId)) rig.worker.closeSocket(connectionId)
          closed.add(connectionId)
          continue
        }
        const from = forwarded.get(socket) ?? 0
        const texts = socket.sent.slice(from)
        forwarded.set(socket, socket.sent.length)
        for (const text of texts) deliver(rig.worker.receive(connectionId, text))
        if (texts.length > 0) moved = true
      }
      if (!moved) return
    }
    throw new Error('the bridge did not settle')
  }

  const connection = (socket: FakeSocket | undefined): string => {
    const id = socket === undefined ? undefined : connections.get(socket)
    if (id === undefined) throw new Error('the socket has no connection')
    return id
  }

  const serverStart = async (): Promise<string> => {
    const hello = await process.hello()
    const socket = [...connections.keys()].find((candidate) => candidate.readyState === 1)
    const connectionId = connection(socket)
    deliver(rig.worker.createTask(rigSpec()))
    await flow()
    const start = rig.worker.taskState()?.pending?.tool_use_id ?? ''
    const request = { type: 'task_start', request_id: rigUuid(900_000), task_id: RIG_TASK, tool_use_id: start, executor_id: hello.executor_id, contracts: AGENT_CONTRACT, target_id: 't1', settings: RIG_SETTINGS }
    deliver(rig.worker.receive(connectionId, JSON.stringify(request)))
    const loaded = parseContract('LoadUrlReply', JSON.parse(goldenText('LoadUrlReply.ok.json')))
    if (!loaded.ok) throw new Error('LoadUrlReply.ok.json fails its schema')
    const payload = { source: 'phone', tool_use_id: start, status: 'started', contracts: AGENT_CONTRACT, settings: RIG_SETTINGS, target_id: 't1', page: loaded.value.page }
    const result = { type: 'tool_result', turn_id: rigUuid(900_001), tool_use_id: start, agent: { task_id: RIG_TASK, executor_id: hello.executor_id }, content: [{ type: 'tool_result', tool_use_id: start, content: [{ type: 'json', json: payload }] }] }
    deliver(rig.worker.receive(connectionId, JSON.stringify(result)))
    await flow()
    if (rig.worker.taskState()?.status !== 'running') throw new Error('the server Start did not run the task')
    return start
  }

  return {
    rig,
    process,
    flow,
    deliver,
    connection,
    results: (socket) => (socket?.sent ?? []).filter((text) => JSON.parse(text).type === 'tool_result'),
    serverStart,
  }
}

describe('the client through a real DirectChatSession (N21-D28)', () => {
  it('with session_ready.agent, a real DirectChatSession sends the hello of the client in the resume', async () => {
    const world = bridge()
    const { session } = makeSession({ chatId: RIG_CHAT, agent: () => world.process.client, lifecycle: world.rig.lifecycle })
    session.preconnect()
    await world.flow()
    const resume: unknown = JSON.parse(FakeSocket.all[0]?.sent[0] ?? '{}')
    expect(resume).toEqual({ type: 'resume', last_seq: 0, agent: await world.process.client.hello() })
    expect(parseContract('AgentResume', resume).ok).toBe(true)
    session.close()
  })

  it('a device call outside any turn runs and gets an ack through a real DirectChatSession and FakeSocket', async () => {
    const world = bridge()
    const { session } = makeSession({ chatId: RIG_CHAT, agent: () => world.process.client, lifecycle: world.rig.lifecycle })
    session.preconnect()
    await world.flow()
    await world.serverStart()
    const issued = world.rig.worker.issue('browser_step', CLICK)
    world.deliver(issued.out)
    await world.flow()
    world.rig.native.release()
    await world.flow()
    const [found] = await world.process.sql.all('SELECT frame_json, settled FROM agent_call WHERE tool_use_id = ?', [issued.toolUseId])
    expect([world.rig.worker.dispositions(issued.toolUseId), found?.['settled'], session.inFlight]).toEqual([['accepted'], 'accepted', false])
    expect(world.results(FakeSocket.all[0])).toEqual([found?.['frame_json']])
    session.close()
  })

  it('a renewal replaces the socket, and the result goes out only on the new connection', async () => {
    const world = bridge({ expiresInS: 120 })
    const { session } = makeSession({ chatId: RIG_CHAT, agent: () => world.process.client, lifecycle: world.rig.lifecycle })
    session.preconnect()
    await world.flow()
    await world.serverStart()
    const issued = world.rig.worker.issue('browser_step', CLICK)
    world.deliver(issued.out)
    await world.flow()
    expect([FakeSocket.all.length, world.rig.native.steps(issued.toolUseId)]).toEqual([1, 1])
    await vi.advanceTimersByTimeAsync(60_000)
    await world.flow()
    const [first, second] = FakeSocket.all
    expect([FakeSocket.all.length, first?.readyState, second?.readyState]).toEqual([2, 3, 1])
    world.rig.native.release()
    await world.flow()
    expect([world.results(first), world.results(second).length]).toEqual([[], 1])
    expect(JSON.parse(world.results(second)[0] ?? '{}').tool_use_id).toBe(issued.toolUseId)
    expect([world.rig.worker.dispositions(issued.toolUseId), world.rig.native.steps(issued.toolUseId)]).toEqual([['accepted'], 1])
    expect(world.connection(second)).not.toBe(world.connection(first))
    session.close()
  })
})
