import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  CAPABILITY_CONTRACTS,
  CONTRACT_MAJOR,
  CONTRACT_NAME,
  canonicalJson,
  type ConfirmListingInput,
  type ConfirmListingResult,
  type RequestHandoffInput,
  type RequestHandoffResult,
  type StopAtPaymentInput,
  type StopAtPaymentResult,
} from '../agent-contracts'
import { LAB_CONTRACT_HASH } from '../browser/lab'
import { AGENT_CONTRACT, type AnswerFor, type ControlAnswer, type ControlRequest, type ControlTool } from './index'

const PREFIX = '../contracts/'
const LOCK = 'contracts.lock.json'
const raw = import.meta.glob<string>('../contracts/**/*', { eager: true, import: 'default', query: '?raw' })
const files = new Map(Object.entries(raw).map(([path, text]) => [path.slice(PREFIX.length), text] as const))
const lock: unknown = JSON.parse(files.get(LOCK) ?? 'null')

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const CONTROL_TOOLS = ['confirm_listing', 'request_handoff', 'stop_at_payment'] as const satisfies readonly ControlTool[]

describe('AGENT_CONTRACT (N21-D37)', () => {
  it('AGENT_CONTRACT names this contract and the hash of the lock', () => {
    expect(lock).toMatchObject({ name: AGENT_CONTRACT.name, major: AGENT_CONTRACT.major, hash: AGENT_CONTRACT.hash })
    expect([AGENT_CONTRACT.name, AGENT_CONTRACT.major]).toEqual([CONTRACT_NAME, CONTRACT_MAJOR])
    expect(AGENT_CONTRACT.hash).not.toBe(LAB_CONTRACT_HASH)
    expect(Object.isFrozen(AGENT_CONTRACT)).toBe(true)
  })

  it('AGENT_CONTRACT.hash equals the hash computed from the mirror files', async () => {
    const map: Record<string, string> = {}
    const paths = [...files.keys()].filter((path) => path !== LOCK).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    expect(paths.length).toBeGreaterThan(3)
    for (const path of paths) map[path] = await sha256(files.get(path) ?? '')
    expect(`sha256:${await sha256(canonicalJson({ name: CONTRACT_NAME, major: CONTRACT_MAJOR, files: map }))}`).toBe(AGENT_CONTRACT.hash)
  })
})

describe('the control tool port types (N21-D22)', () => {
  it('ControlTool lists every device tool of the contract other than browser_step', () => {
    expectTypeOf<(typeof CONTROL_TOOLS)[number]>().toEqualTypeOf<ControlTool>()
    const device = CAPABILITY_CONTRACTS.filter((contract) => contract.role === 'device' && contract.name !== 'browser_step')
    expect(device.map((contract) => contract.name)).toEqual([...CONTROL_TOOLS])
  })

  it('ControlAnswer value types equal the contract result types', () => {
    expectTypeOf<ControlAnswer['tool']>().toEqualTypeOf<ControlTool>()
    expectTypeOf<ControlRequest['tool']>().toEqualTypeOf<ControlTool>()
    expectTypeOf<AnswerFor<'confirm_listing'>['decision']>().toEqualTypeOf<ConfirmListingResult['decision']>()
    expectTypeOf<AnswerFor<'request_handoff'>['outcome']>().toEqualTypeOf<RequestHandoffResult['outcome']>()
    expectTypeOf<AnswerFor<'request_handoff'>['user_ms']>().toEqualTypeOf<RequestHandoffResult['user_ms']>()
    expectTypeOf<NonNullable<AnswerFor<'request_handoff'>['host_approved']>>().toEqualTypeOf<NonNullable<RequestHandoffResult['host_approved']>>()
    expectTypeOf<AnswerFor<'stop_at_payment'>['outcome']>().toEqualTypeOf<StopAtPaymentResult['outcome']>()
    expectTypeOf<Extract<ControlRequest, { tool: 'confirm_listing' }>['input']>().toEqualTypeOf<ConfirmListingInput>()
    expectTypeOf<Extract<ControlRequest, { tool: 'request_handoff' }>['input']>().toEqualTypeOf<RequestHandoffInput>()
    expectTypeOf<Extract<ControlRequest, { tool: 'stop_at_payment' }>['input']>().toEqualTypeOf<StopAtPaymentInput>()
  })
})
