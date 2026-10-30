import { describe, expect, it } from 'vitest'
import * as directFrames from './direct-frames'

function parseAbortAck(raw: Record<string, unknown>): { turn_id: string; state: string } | null {
  const bag = directFrames as {
    parseAbortAck?: (value: Record<string, unknown>) => { turn_id: string; state: string } | null
  }
  const parse = bag.parseAbortAck
  return typeof parse === 'function' ? parse(raw) : null
}

describe('parseAbortAck', () => {
  it('parseAbortAck returns turn_id and state or null', () => {
    expect(parseAbortAck({ type: 'abort_ack', turn_id: 't1', state: 'stopping' })).toEqual({ turn_id: 't1', state: 'stopping' })
    expect(parseAbortAck({ type: 'abort_ack', turn_id: 't1', state: 'ended' })).toEqual({ turn_id: 't1', state: 'ended' })
    expect(parseAbortAck({ type: 'abort_ack', turn_id: 't1', state: 'unknown' })).toEqual({ turn_id: 't1', state: 'unknown' })
    expect(parseAbortAck({ type: 'abort_ack', turn_id: 't1', state: 'stopping', extra: true })).toEqual({ turn_id: 't1', state: 'stopping' })
    expect(parseAbortAck({ type: 'abort_ack', turn_id: 't1', state: 'lost' })).toBeNull()
    expect(parseAbortAck({ type: 'abort_ack', state: 'stopping' })).toBeNull()
    expect(parseAbortAck({ type: 'abort_ack', turn_id: 1, state: 'stopping' })).toBeNull()
    expect(parseAbortAck({ type: 'abort', turn_id: 't1', state: 'stopping' })).toBeNull()
  })
})
