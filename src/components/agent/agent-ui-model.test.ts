import { describe, expect, expectTypeOf, it } from 'vitest'
import { validateControlResult, type ConfirmListingInput, type JsonValue, type RequestHandoffInput, type StopAtPaymentInput } from '../../agent/agent-contracts'
import { goldenText } from '../../agent/browser/testSupport'
import type { ControlRequest } from '../../agent/client'
import { APPROVAL_SEEDS, HANDOFF_SEEDS, LISTING_SEEDS, PAYMENT_SEEDS } from '../../agent/client/testing/control-seeds'
import {
  ANSWER_TABLE,
  MAX_USER_MS,
  answerOf,
  askKey,
  choicesOf,
  familyOf,
  initialState,
  openAskOf,
  type AgentUiState,
  type AnswerRule,
  type AskOf,
  type FamilyOutcomes,
  type OpenAsk,
} from './agent-ui-model'

const CHAT = 'chat-a'
const AT = 1_760_000_000_000
const PAGE: JsonValue = JSON.parse(goldenText('PageSnapshot.basic.json'))

function handoff(input: RequestHandoffInput, toolUseId = 'toolu_handoff', recovered = false): ControlRequest {
  return { tool: 'request_handoff', chatId: CHAT, toolUseId, recovered, input }
}

function listing(input: ConfirmListingInput, toolUseId = 'toolu_listing'): ControlRequest {
  return { tool: 'confirm_listing', chatId: CHAT, toolUseId, recovered: false, input }
}

function payment(input: StopAtPaymentInput, toolUseId = 'toolu_payment', recovered = false): ControlRequest {
  return { tool: 'stop_at_payment', chatId: CHAT, toolUseId, recovered, input }
}

function opened(request: ControlRequest): OpenAsk {
  const ask = openAskOf(request, AT)
  if (ask === null) throw new Error(`no ask opens for ${request.tool}`)
  return ask
}

function base(toolUseId: string, recovered = false) {
  return { key: askKey(CHAT, toolUseId), chatId: CHAT, toolUseId, askedAt: AT, recovered, notice: null }
}

function resolveAsk(phase: 'asking' | 'taken_over'): AskOf<'resolve'> {
  return { ...base('toolu_login'), family: 'resolve', input: HANDOFF_SEEDS.login, phase }
}

function commitAsk(phase: 'asking' | 'taken_over'): AskOf<'commit'> {
  return { ...base('toolu_commit'), family: 'commit', input: APPROVAL_SEEDS.commit_method_selected, phase }
}

function approveAsk(input: RequestHandoffInput = HANDOFF_SEEDS.address): AskOf<'approve'> {
  return { ...base('toolu_approve'), family: 'approve', input, phase: 'asking' }
}

function listingAsk(): AskOf<'listing'> {
  return { ...base('toolu_listing'), family: 'listing', input: LISTING_SEEDS.unsure, phase: 'asking' }
}

function paymentAsk(phase: 'asking' | 'paying', recovered = false): AskOf<'payment'> {
  return { ...base('toolu_payment', recovered), family: 'payment', input: PAYMENT_SEEDS.plain, phase }
}

describe('M1: the answer table and the family rules', () => {
  it('every answer rule of every kind passes validateControlResult', () => {
    const requests: readonly { readonly name: string; readonly request: ControlRequest }[] = [
      ...Object.entries(HANDOFF_SEEDS).map(([kind, input]) => ({ name: `handoff ${kind}`, request: handoff(input) })),
      ...Object.entries(APPROVAL_SEEDS).map(([approval, input]) => ({ name: `approval ${approval}`, request: handoff(input) })),
      ...Object.entries(LISTING_SEEDS)
        .filter(([verdict]) => verdict !== 'exact')
        .map(([verdict, input]) => ({ name: `listing ${verdict}`, request: listing(input) })),
      { name: 'payment plain', request: payment(PAYMENT_SEEDS.plain) },
    ]
    const failures: unknown[] = []
    let checked = 0
    for (const { name, request } of requests) {
      const ask = opened(request)
      for (const [choice, rule] of Object.entries(ANSWER_TABLE[ask.family])) {
        if (rule.kind !== 'answer') continue
        const { tool, ...fields } = answerOf(ask, rule.outcome, AT + 1500)
        const result = { source: 'phone', tool_use_id: request.toolUseId, ...fields, ...(rule.outcome === 'resolved' ? { page: PAGE } : {}) }
        const errors = validateControlResult(tool, request.input, result)
        checked += 1
        if (errors.length > 0) failures.push({ name, choice, errors })
      }
    }
    expect(failures).toEqual([])
    expect(checked).toBe(59)
  })

  it('auto_accepted passes only for verdict exact', () => {
    const seen = Object.fromEntries(
      Object.entries(LISTING_SEEDS).map(([verdict, input]) => {
        const errors = validateControlResult('confirm_listing', input, { source: 'phone', tool_use_id: 'toolu_listing', decision: 'auto_accepted' })
        return [verdict, { family: familyOf(listing(input)), contractAccepts: errors.length === 0 }]
      }),
    )
    expect(seen).toEqual({
      exact: { family: 'auto', contractAccepts: true },
      different_pack: { family: 'listing', contractAccepts: false },
      different_product: { family: 'listing', contractAccepts: false },
      unsure: { family: 'listing', contractAccepts: false },
    })
  })

  it('familyOf maps every kind and approval through the tables, and kind approval with no approval field to commit', () => {
    const kinds = Object.fromEntries(Object.entries(HANDOFF_SEEDS).map(([kind, input]) => [kind, familyOf(handoff(input))]))
    expect(kinds).toEqual({
      login: 'resolve',
      otp: 'resolve',
      captcha: 'resolve',
      location: 'resolve',
      identity_check: 'resolve',
      cart_cta: 'resolve',
      stuck: 'resolve',
      address: 'approve',
      approval: 'approve',
      outside_host: 'approve',
    })
    const approvals = Object.fromEntries(Object.entries(APPROVAL_SEEDS).map(([approval, input]) => [approval, familyOf(handoff(input))]))
    expect(approvals).toEqual({
      unit_price_over_cap: 'approve',
      total_over_cap: 'approve',
      unexpected_cart_line: 'approve',
      substitute: 'approve',
      coupon_side_effect: 'approve',
      commit_method_selected: 'commit',
    })
    const { approval: dropped, ...bare } = HANDOFF_SEEDS.approval
    expect(dropped).toBe('unit_price_over_cap')
    expect(familyOf(handoff(bare))).toBe('commit')
    expect(familyOf(payment(PAYMENT_SEEDS.plain))).toBe('payment')
  })

  it('FamilyOutcomes of commit, payment and listing are exact unions', () => {
    expectTypeOf<FamilyOutcomes['commit']>().toEqualTypeOf<'declined' | 'cancelled'>()
    expectTypeOf<FamilyOutcomes['payment']>().toEqualTypeOf<'abandoned' | 'user_says_ordered' | 'user_says_not_ordered'>()
    expectTypeOf<FamilyOutcomes['listing']>().toEqualTypeOf<'user_accepted' | 'user_rejected' | 'cancelled'>()
  })

  it('the resolved rule has before resume_required', () => {
    expectTypeOf<typeof ANSWER_TABLE.resolve.resume.before>().toEqualTypeOf<'resume_required'>()
    expectTypeOf<AnswerRule<'resolved'>['before']>().toEqualTypeOf<'resume_required'>()
    expectTypeOf<AnswerRule<'declined'>['before']>().toEqualTypeOf<'none' | 'resume_required'>()
  })

  it('answerOf clamps user_ms to 0 and to MAX_USER_MS, and rounds', () => {
    const ask = resolveAsk('taken_over')
    const userMs = (at: number) => {
      const answer = answerOf(ask, 'resolved', at)
      return answer.tool === 'request_handoff' ? answer.user_ms : null
    }
    expect([userMs(AT - 5_000), userMs(AT + MAX_USER_MS + 10), userMs(AT + 1234.6), userMs(AT + 1234.4)]).toEqual([0, MAX_USER_MS, 1235, 1234])
  })

  it('answerOf sets host_approved only for outside_host with approved', () => {
    const outside = approveAsk(HANDOFF_SEEDS.outside_host)
    expect(answerOf(outside, 'approved', AT + 10)).toStrictEqual({ tool: 'request_handoff', outcome: 'approved', user_ms: 10, host_approved: 'secure.payu.in' })
    expect(answerOf(outside, 'declined', AT + 10)).toStrictEqual({ tool: 'request_handoff', outcome: 'declined', user_ms: 10 })
    expect(answerOf(approveAsk(HANDOFF_SEEDS.address), 'approved', AT + 10)).toStrictEqual({ tool: 'request_handoff', outcome: 'approved', user_ms: 10 })
  })

  it('choicesOf gives each row of the spec table, also the recovered payment and the rule that a starred choice needs modeCall === null', () => {
    const idle = initialState(true)
    const busy: AgentUiState = { ...idle, modeCall: { seq: 1, call: 'read', owner: { kind: 'mount' } } }
    const rows: readonly (readonly [string, OpenAsk])[] = [
      ['listing asking', listingAsk()],
      ['resolve asking', resolveAsk('asking')],
      ['resolve taken_over', resolveAsk('taken_over')],
      ['commit asking', commitAsk('asking')],
      ['commit taken_over', commitAsk('taken_over')],
      ['approve asking', approveAsk()],
      ['payment asking', paymentAsk('asking')],
      ['payment asking recovered', paymentAsk('asking', true)],
      ['payment paying', paymentAsk('paying')],
    ]
    const table = Object.fromEntries(rows.map(([name, ask]) => [name, { idle: choicesOf(idle, ask), busy: choicesOf(busy, ask) }]))
    expect(table).toEqual({
      'listing asking': { idle: ['accept', 'reject', 'end'], busy: ['accept', 'reject', 'end'] },
      'resolve asking': { idle: ['take_over', 'cannot', 'end'], busy: ['cannot', 'end'] },
      'resolve taken_over': { idle: ['resume', 'cannot', 'end'], busy: ['cannot', 'end'] },
      'commit asking': { idle: ['take_over', 'end'], busy: ['end'] },
      'commit taken_over': { idle: ['resume', 'end'], busy: ['end'] },
      'approve asking': { idle: ['approve', 'decline', 'end'], busy: ['approve', 'decline', 'end'] },
      'payment asking': { idle: ['pay', 'do_not_buy'], busy: ['do_not_buy'] },
      'payment asking recovered': { idle: ['paid', 'not_paid', 'pay'], busy: ['paid', 'not_paid'] },
      'payment paying': { idle: ['paid', 'not_paid', 'give_back'], busy: ['paid', 'not_paid'] },
    })
  })
})
