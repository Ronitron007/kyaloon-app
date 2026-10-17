import { describe, expect, it } from 'vitest'
import { readChoreReply } from '../browser/agentBrowser'
import { ChoreCall, ChoreFactsReply } from './bridge'
import type { ChoreFacts } from './chore-facts'

const QUIET: ChoreFacts = { login_wall: false, otp_prompt: false, challenge: false, location_prompt: false, login_stage: false, payment_stage: false, modal_open: false }

const NATIVE_READ =
  '{"ok":true,"value":{"active":true,"facts":{"challenge":false,"location_prompt":false,"login_stage":true,"login_wall":true,"modal_open":false,"otp_prompt":false,"payment_stage":false},"idle_ms":2600,"keyboard":false,"loading":false}}'

describe('ChoreCall', () => {
  it.each<[string, boolean, unknown]>([
    ['payment hosts', true, { payment_hosts: ['razorpay.com', 'payu.in'] }],
    ['no payment hosts', true, { payment_hosts: [] }],
    ['no payment_hosts field', false, {}],
    ['a ref_base', false, { payment_hosts: [], ref_base: 300000 }],
  ])('a call with %s parses: %s', (_name, valid, call) => {
    expect(ChoreCall.safeParse(call).success).toBe(valid)
  })
})

describe('ChoreFactsReply holds exactly the chore facts of CHORE_FACTS', () => {
  const { payment_stage: _paymentStage, ...missingOne } = QUIET
  it.each<[string, boolean, unknown]>([
    ['every fact', true, QUIET],
    ['a missing fact', false, missingOne],
    ['an extra name', false, { ...QUIET, app_wall: true }],
    ['page text in place of a boolean', false, { ...QUIET, login_wall: 'Log in' }],
  ])('a reply with %s parses: %s', (_name, valid, reply) => {
    expect(ChoreFactsReply.safeParse(reply).success).toBe(valid)
  })

  it('gives the ChoreFacts type', () => {
    const facts: ChoreFacts = ChoreFactsReply.parse(QUIET)
    expect(facts).toEqual(QUIET)
  })
})

describe('the native readChore reply', () => {
  it('parses into a read with the facts that the runtime gave', () => {
    expect(readChoreReply(NATIVE_READ)).toEqual({
      kind: 'read',
      facts: { ...QUIET, login_wall: true, login_stage: true },
      idleMs: 2600,
      active: true,
      keyboard: false,
      loading: false,
    })
  })

  it('reads the no_runtime error as failed and no_view as no_view', () => {
    expect(readChoreReply('{"error":"no_runtime","ok":false}')).toEqual({ kind: 'failed' })
    expect(readChoreReply('{"error":"no_view","ok":false}')).toEqual({ kind: 'no_view' })
  })
})
