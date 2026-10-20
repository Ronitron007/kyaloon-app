import { describe, expect, it } from 'vitest'
import { rigTask, rigUuid } from '../../agent/client/testing/client-rig'
import { PAYMENT_SEEDS } from '../../agent/client/testing/control-seeds'
import { askKey, initialState, reduceAgentUi, startCardOf, surfaceOf, type AgentUiState, type SystemEvent, type UiAction } from './agent-ui-model'
import { sameData } from './same-data'

const CHAT = 'chat-a'
const OTHER = 'chat-b'

function stateAfter(events: readonly (UiAction | SystemEvent)[], start: AgentUiState = initialState(true)): AgentUiState {
  return events.reduce((state, event) => reduceAgentUi(state, { ...event, at: 0 }).state, start)
}

describe('sameData', () => {
  it('compares plain objects and arrays by value, in any key order', () => {
    expect([sameData({ a: [1, { b: 'x' }], c: null }, { c: null, a: [1, { b: 'x' }] }), sameData([1, 2], [1, 2]), sameData('a', 'a')]).toEqual([true, true, true])
  })

  it('finds a changed leaf, a missing key, an extra item and a changed type', () => {
    expect([
      sameData({ a: { b: 1 } }, { a: { b: 2 } }),
      sameData({ a: 1, b: undefined }, { a: 1, c: undefined }),
      sameData([1, 2], [1, 2, 3]),
      sameData([1], { 0: 1 }),
      sameData(null, {}),
    ]).toEqual([false, false, false, false, false])
  })

  it('never calls two different maps or sets the same', () => {
    expect([sameData(new Map([['a', 1]]), new Map([['a', 2]])), sameData(new Set([1]), new Set([2]))]).toEqual([false, false])
  })
})

describe('sameData keeps a selected view when the change is not for that view', () => {
  const opened: SystemEvent = { type: 'ask_opened', request: { tool: 'stop_at_payment', chatId: CHAT, toolUseId: 'toolu_pay', recovered: false, input: PAYMENT_SEEDS.plain } }
  const task = rigTask({ executorId: rigUuid(1), connectionId: rigUuid(2), status: 'running' })
  const known: SystemEvent = { type: 'chats_known', chatIds: [CHAT, OTHER], activeChatId: CHAT }

  it('a snapshot of another chat leaves the ask surface and the Start card the same, and a tap changes the surface', () => {
    const before = stateAfter([known, opened])
    const after = stateAfter([{ type: 'snapshot', agent: 'running', chats: [{ chatId: OTHER, task, step: null }] }], before)
    const tapped = stateAfter([{ type: 'choose', key: askKey(CHAT, 'toolu_pay'), choice: 'pay' }], after)
    expect({
      changed: after !== before,
      surface: sameData(surfaceOf(before), surfaceOf(after)),
      card: sameData(startCardOf(before, CHAT, 'toolu_start', null), startCardOf(after, CHAT, 'toolu_start', null)),
      tap: sameData(surfaceOf(after), surfaceOf(tapped)),
    }).toEqual({ changed: true, surface: true, card: true, tap: false })
  })
})
