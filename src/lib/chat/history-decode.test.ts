import { describe, expect, it } from 'vitest'
import { parseContract, type StartPurchaseTaskResult } from '../../agent/agent-contracts'
import { decodeChatHistory, type ChatHistoryMessage } from './history-decode'

describe('mention items in history', () => {
  it('copies valid items onto the user message', () => {
    const decoded = decodeChatHistory({
      version: 3,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: 'Hi @Whey' },
          {
            type: 'mentions',
            v: 1,
            items: [
              { id: 'p1', type: 'product', label: 'Whey' },
              { id: 'bad', type: 'brand', label: 'Nope' },
              { id: 'long', type: 'product', label: 'A'.repeat(301) },
            ],
          },
        ],
      }],
    })
    expect(decoded.messages[0]?.content).toBe('Hi @Whey')
    expect(decoded.messages[0]?.mentions).toEqual([{ id: 'p1', type: 'product', label: 'Whey' }])
  })

  it('does not copy items onto an assistant message', () => {
    const decoded = decodeChatHistory({
      version: 3,
      messages: [{
        role: 'assistant',
        content: [
          { type: 'text', text: 'Noted' },
          { type: 'mentions', v: 1, items: [{ id: 'p1', type: 'product', label: 'Whey' }] },
        ],
      }],
    })
    expect(decoded.messages[0]?.mentions).toBeUndefined()
  })

  it('gives each text row the mentions that its own text names', () => {
    const decoded = decodeChatHistory({
      version: 3,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: 'Is @Whey good?' },
          { type: 'text', text: 'And @Creatine?' },
          {
            type: 'mentions',
            v: 1,
            items: [
              { id: 'p1', type: 'product', label: 'Whey' },
              { id: 'creatine', type: 'category', label: 'Creatine' },
            ],
          },
        ],
      }],
    })
    expect(decoded.messages[0]?.mentions).toEqual([{ id: 'p1', type: 'product', label: 'Whey' }])
    expect(decoded.messages[1]?.mentions).toEqual([{ id: 'creatine', type: 'category', label: 'Creatine' }])
  })

  it('gives no row a mention whose label no text names', () => {
    const decoded = decodeChatHistory({
      version: 3,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: 'Is @Whe good?' },
          { type: 'mentions', v: 1, items: [{ id: 'p1', type: 'product', label: 'Whey' }] },
        ],
      }],
    })
    expect(decoded.messages[0]?.content).toBe('Is @Whe good?')
    expect(decoded.messages[0]?.mentions).toBeUndefined()
  })
})

describe('stable cursor and row seqs', () => {
  it('uses resume_seq as the resume cursor and keeps version', () => {
    const decoded = decodeChatHistory({ version: 9, resume_seq: 5, messages: [] })
    expect({ version: decoded.version, resumeSeq: decoded.resumeSeq }).toEqual({ version: 9, resumeSeq: 5 })
  })

  it('falls back to version when resume_seq is absent or not valid', () => {
    expect(decodeChatHistory({ version: 9, messages: [] }).resumeSeq).toBe(9)
    expect(decodeChatHistory({ version: 9, resume_seq: -1, messages: [] }).resumeSeq).toBe(9)
  })

  it('tags each decoded message with the seq of its row', () => {
    const decoded = decodeChatHistory({
      version: 2,
      messages: [
        { role: 'user', seq: 1, content: [{ type: 'text', text: 'best whey?' }] },
        {
          role: 'assistant',
          seq: 2,
          content: [
            { type: 'agent_activity', tool_use_id: 'a1', name: 'lookup', label: 'Looking up', status: 'complete' },
            { type: 'text', text: 'Here is one.' },
            { type: 'tool_use', id: 't1', name: 'render_products', input: { products: [] } },
          ],
        },
      ],
    })
    expect(decoded.messages.map(message => [message.role, message.seq])).toEqual([
      ['user', 1],
      ['agent_steps', 2],
      ['assistant', 2],
      ['tool_use', 2],
    ])
  })
})

const controlExamples = import.meta.glob<string>('../../agent/contracts/examples/control-tools.json', { eager: true, import: 'default', query: '?raw' })

function startResultFixture(fixtureId: string): StartPurchaseTaskResult {
  const fixtures: unknown = JSON.parse(Object.values(controlExamples)[0] ?? '[]')
  const found: unknown = Array.isArray(fixtures)
    ? fixtures.find((fixture: unknown) => typeof fixture === 'object' && fixture !== null && 'fixture_id' in fixture && fixture.fixture_id === fixtureId)
    : undefined
  const input: unknown = typeof found === 'object' && found !== null && 'input' in found ? found.input : undefined
  const parsed = parseContract('StartPurchaseTaskResult', input)
  if (!parsed.ok) throw new Error(`fixture ${fixtureId} is not a StartPurchaseTaskResult`)
  return parsed.value
}

function startHistory(results: ChatHistoryMessage['content']): ChatHistoryMessage[] {
  const assistant: ChatHistoryMessage = {
    role: 'assistant',
    seq: 4,
    content: [
      { type: 'text', text: 'I can buy it for you.' },
      { type: 'tool_use', id: 'toolu_1', name: 'start_purchase_task', input: {} },
    ],
  }
  return results.length > 0 ? [assistant, { role: 'user', seq: 5, content: results }] : [assistant]
}

function toolRows(messages: ChatHistoryMessage[]) {
  return decodeChatHistory({ version: 5, messages }).messages
    .filter(message => message.role === 'tool_use')
    .map(message => message.content)
}

describe('the Start card in history', () => {
  it('a start_purchase_task tool_use and its started result decode to one card with tool_use_id and result started', () => {
    const started = startResultFixture('ctl-start-started-shape')
    const rows = toolRows(startHistory([
      { type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: JSON.stringify(started) }] },
    ]))
    expect(rows).toStrictEqual([{ tool_type: 'start_purchase_task', tool_use_id: 'toolu_1', result: 'started' }])
  })

  it('a cancelled result decodes to result cancelled', () => {
    const cancelled = startResultFixture('ctl-start-cancelled')
    const rows = toolRows(startHistory([
      { type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'json', json: cancelled }] },
    ]))
    expect(rows).toStrictEqual([{ tool_type: 'start_purchase_task', tool_use_id: 'toolu_1', result: 'cancelled' }])
  })

  it('a Start with no result decodes with no result field', () => {
    const rows = toolRows(startHistory([]))
    expect(rows).toStrictEqual([{ tool_type: 'start_purchase_task', tool_use_id: 'toolu_1' }])
  })

  it('a tool_result that fails StartPurchaseTaskResult is ignored', () => {
    const rows = toolRows(startHistory([
      { type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'json', json: { status: 'cancelled', reason: 'other tool' } }] },
    ]))
    expect(rows).toStrictEqual([{ tool_type: 'start_purchase_task', tool_use_id: 'toolu_1' }])
  })
})

const toolInputExamples = import.meta.glob<string>('../../agent/contracts/examples/tool-inputs.json', { eager: true, import: 'default', query: '?raw' })

function answerCardFixtures(): Array<{ valid: boolean; input: unknown }> {
  const fixtures: unknown = JSON.parse(Object.values(toolInputExamples)[0] ?? '[]')
  if (!Array.isArray(fixtures)) return []
  return fixtures.flatMap((fixture: unknown) => {
    if (typeof fixture !== 'object' || fixture === null || !('schema' in fixture) || fixture.schema !== 'RenderAnswerCardInput') return []
    return 'valid' in fixture && typeof fixture.valid === 'boolean' && 'input' in fixture ? [{ valid: fixture.valid, input: fixture.input }] : []
  })
}

describe('the answer card in history', () => {
  it('a render_answer_card tool_use decodes to one answer_card: the parsed card for each accepted fixture, card null for each refused one', () => {
    const fixtures = answerCardFixtures()
    const rows = toolRows([{
      role: 'assistant',
      seq: 4,
      content: fixtures.map((fixture, index) => ({ type: 'tool_use', id: `toolu_${index}`, name: 'render_answer_card', input: fixture.input })),
    }])
    expect([fixtures.length, fixtures.filter(fixture => fixture.valid).length]).toEqual([28, 6])
    expect(rows).toStrictEqual(fixtures.map(fixture => ({ tool_type: 'answer_card', card: fixture.valid ? fixture.input : null })))
  })
})
