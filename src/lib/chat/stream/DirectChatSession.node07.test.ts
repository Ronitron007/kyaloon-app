import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseContract } from '../../../agent/agent-contracts'
import type { DirectChatSession } from './DirectChatSession'
import type { ChatStreamEvent } from './events'
import { NOW_S, complete, latest, makeSession, settle } from './direct-test-kit'

beforeEach(() => { vi.useFakeTimers({ now: NOW_S * 1000 }) })
afterEach(() => { vi.useRealTimers() })

const ANSWER = { tool_type: 'multiple_choice_answers', tool_use_id: 'tu_2_0', answers: [{ question_text: 'What is your goal?', selected: ['Sleep'] }] }

function answerTurn(session: DirectChatSession) {
  const events: ChatStreamEvent[] = []
  const done = session.send({ messages: [{ role: 'tool_use', content: ANSWER as never }], lastSeq: 3 }, event => { events.push(event) })
  const outcome = done.then(() => 'resolved' as const, (error: unknown) => error)
  return { events, outcome }
}

async function opened(session: DirectChatSession) {
  const turn = answerTurn(session)
  await settle()
  const socket = latest()
  socket.ready()
  complete(socket, 3, { turn_id: 'turn-1', status: 'not_found' })
  await settle()
  expect(socket.frames().some(frame => frame.type === 'tool_result' && frame.tool_use_id === 'tu_2_0')).toBe(true)
  return { ...turn, socket }
}

describe('node 07 replies to an MCQ answer', () => {
  it('ignores the durable ACK and ends the turn on its turn_end', async () => {
    const { session } = makeSession()
    const { events, outcome, socket } = await opened(session)
    socket.emit({ type: 'tool_result_ack', turn_id: 'turn-1', tool_use_id: 'tu_2_0', disposition: 'accepted', result_seq: 4 })
    socket.emit({ type: 'turn_begin', turn_id: 'turn-1', seq: 4 })
    socket.emit({ type: 'delta', seq: 5, block: { type: 'text', text: 'Thanks.' } })
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 5, resume_seq: 5 })
    expect(await outcome).toBe('resolved')
    expect(events.some(event => event.type === 'error')).toBe(false)
  })

  it('a late answer shows the late reply in its open turn, then ends on the turn_end', async () => {
    const { session } = makeSession()
    const { events, outcome, socket } = await opened(session)
    // The Worker runs the late continuation under the submission ID, so it streams in this turn.
    socket.emit({ type: 'tool_result_ack', turn_id: 'turn-1', tool_use_id: 'tu_2_0', disposition: 'late_recorded', result_seq: 6 })
    socket.emit({ type: 'turn_begin', turn_id: 'turn-1', seq: 6 })
    socket.emit({ type: 'delta', seq: 7, block: { type: 'text', text: 'Thanks, sleep it is.' } })
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 7, resume_seq: 7 })
    expect(await outcome).toBe('resolved')
    expect(events.some(event => event.type === 'text' && event.text === 'Thanks, sleep it is.')).toBe(true)
    expect(events.some(event => event.type === 'error')).toBe(false)
  })

  it('a rejected answer ends the turn with an error event', async () => {
    const { session } = makeSession()
    const { events, outcome, socket } = await opened(session)
    socket.emit({ type: 'tool_result_ack', turn_id: 'turn-1', tool_use_id: 'tu_2_0', disposition: 'rejected', result_seq: 4, code: 'invalid_tool_result' })
    socket.emit({ type: 'error', code: 'invalid_frame', message: 'The answer does not match the question.', turn_id: 'turn-1' })
    await outcome
    expect(events.some(event => event.type === 'error')).toBe(true)
  })

  it('the release 3 mirror reads the ACK as a direct v1 frame', () => {
    const ack = { type: 'tool_result_ack', turn_id: '0f8fad5b-d9cb-469f-a165-70867728950e', tool_use_id: 'tu_2_0', disposition: 'duplicate', result_seq: 4 }
    expect(parseContract('ChatServerFrame', ack).ok).toBe(true)
  })
})
