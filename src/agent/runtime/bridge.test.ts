import { describe, expect, it } from 'vitest'
import type { z } from 'zod/v4'
import { SECRET_MARKER } from '../agent-contracts'
import { ActOutcome, LocateOutcome, ObserveParts, ProbeReply, SettleCall, SettleOutcome } from './bridge'

const raw = import.meta.glob<string>('../../../modules/agent-browser/golden/runtime/*.json', { eager: true, import: 'default', query: '?raw' })
const goldens = new Map(Object.entries(raw).map(([path, text]) => [path.split('/').pop() ?? path, text]))
const schemaOfCall = new Map<string, z.ZodType>([
  ['observe', ObserveParts],
  ['act', ActOutcome],
  ['settle', SettleOutcome],
  ['locate', LocateOutcome],
  ['probe', ProbeReply],
])

function golden(file: string): Record<string, unknown> {
  return JSON.parse(goldens.get(file) ?? 'null')
}

const button = (fields: Record<string, unknown>) => ({ kind: 'element', fresh: false, ref: 300019, role: 'button', name: 'ADD', attrs: {}, options: [], ...fields })
const layer = { kind: 'modal', label: 'Offers', covers: 40, items: [] }
const frame = { origin: 'https://td.doubleclick.net', class: 'other', covers: 0 }
const observeWith = (fields: Record<string, unknown>) => ({ ...golden('observe.product.json'), ...fields })
const contentWith = (item: Record<string, unknown>) => observeWith({ content: { items: [item], truncated: 0 } })
const readOf = (lines: string[]) => ({ status: 'ok', read: { kind: 'text', lines, truncated: 0 } })

describe('runtime bridge goldens', () => {
  it('has the nine runtime replies', () => {
    expect([...goldens.keys()].sort()).toEqual([
      'act.click-ok.json',
      'act.covered.json',
      'act.late-start.json',
      'act.read-text.json',
      'locate.ok.json',
      'observe.product.json',
      'probe.cart.json',
      'settle.challenge.json',
      'settle.ok.json',
    ])
  })

  it.each([...goldens.keys()])('%s parses with the reply schema of its call', (file) => {
    const schema = schemaOfCall.get(file.split('.')[0] ?? '')
    expect(schema, `${file} names no bridge call`).toBeDefined()
    expect(schema?.safeParse(golden(file)).error?.issues ?? []).toEqual([])
  })

  it('probe.cart is a cart with no focused secret field, at the href of the cart', () => {
    expect(ProbeReply.parse(golden('probe.cart.json'))).toEqual({ stage: 'cart', secret_focused: false, href: 'https://shop.test/cart' })
  })

  it.each<[string, Record<string, unknown>]>([
    ['a stage outside the contract', { stage: 'checkout', secret_focused: false, href: 'https://shop.test/cart' }],
    ['no secret_focused', { stage: 'cart', href: 'https://shop.test/cart' }],
    ['no href', { stage: 'cart', secret_focused: false }],
    ['an extra field', { stage: 'cart', secret_focused: false, href: 'https://shop.test/cart', value: '4111' }],
  ])('a probe reply with %s does not parse', (_name, reply) => {
    expect(ProbeReply.safeParse(reply).success).toBe(false)
  })

  it('act.covered is not_run, covered, with the ref of the cover', () => {
    expect(ActOutcome.parse(golden('act.covered.json'))).toEqual({ status: 'not_run', reason: 'covered', ref_hint: 300213 })
  })
})

describe('ActOutcome follows the status and reason table of the contract', () => {
  it.each<[string, boolean, Record<string, unknown>]>([
    ['ok with no reason', true, { status: 'ok' }],
    ['ok, re_resolved, with a ref_hint', true, { status: 'ok', reason: 're_resolved', ref_hint: 300004 }],
    ['ok, re_resolved, with no ref_hint', false, { status: 'ok', reason: 're_resolved' }],
    ['not_run with no reason', false, { status: 'not_run' }],
    ['not_run, covered, with no ref_hint', true, { status: 'not_run', reason: 'covered' }],
    ['not_run, disabled, with a ref_hint', false, { status: 'not_run', reason: 'disabled', ref_hint: 300004 }],
    ['not_run, expect_failed', false, { status: 'not_run', reason: 'expect_failed' }],
    ['no_effect, expect_failed', true, { status: 'no_effect', reason: 'expect_failed' }],
    ['timeout, wait_expired', true, { status: 'timeout', reason: 'wait_expired' }],
    ['a read of 20 lines of 300 units', true, readOf(Array(20).fill('x'.repeat(300)))],
    ['a read line of 301 units', false, readOf(['x'.repeat(301)])],
    ['a read of 21 lines of 300 units', false, readOf(Array(21).fill('x'.repeat(300)))],
  ])('an outcome with %s parses: %s', (_name, valid, outcome) => {
    expect(ActOutcome.safeParse(outcome).success).toBe(valid)
  })
})

describe('ObserveParts keeps the page string rules and the caps of contract I07', () => {
  it.each<[string, boolean, Record<string, unknown>]>([
    ['a name of 120 units', true, button({ name: 'x'.repeat(120) })],
    ['a name of 121 units', false, button({ name: 'x'.repeat(121) })],
    ['an emoji in a name', true, button({ name: 'ADD \u{1F600}' })],
    ['a lone surrogate in a name', false, button({ name: 'ADD \ud83d' })],
    ['a raw < in a name', false, button({ name: '<b>ADD</b>' })],
    ['a raw { in a name', false, button({ name: 'ADD {1}' })],
    ['the secret marker as the value of an otp field', true, button({ role: 'textbox', name: 'Enter OTP', attrs: { field: 'otp', value: SECRET_MARKER } })],
    ['the value of an otp field', false, button({ role: 'textbox', name: 'Enter OTP', attrs: { field: 'otp', value: '1234' } })],
  ])('content with %s parses: %s', (_name, valid, item) => {
    expect(ObserveParts.safeParse(contentWith(item)).success).toBe(valid)
  })

  it.each<[string, boolean, Record<string, unknown>]>([
    ['8 blocking layers', true, { blocking: Array(8).fill(layer) }],
    ['9 blocking layers', false, { blocking: Array(9).fill(layer) }],
    ['a layer with 30 items', true, { blocking: [{ ...layer, items: Array(30).fill(button({})) }] }],
    ['a layer with 31 items', false, { blocking: [{ ...layer, items: Array(31).fill(button({})) }] }],
    ['10 frames', true, { frames: Array(10).fill(frame) }],
    ['11 frames', false, { frames: Array(11).fill(frame) }],
    ['5 landmarks of 40 units', true, { offscreen: { above: 0, below: 9, landmarks_below: Array(5).fill('x'.repeat(40)) } }],
    ['6 landmarks', false, { offscreen: { above: 0, below: 9, landmarks_below: Array(6).fill('Info') } }],
    ['a landmark of 41 units', false, { offscreen: { above: 0, below: 9, landmarks_below: ['x'.repeat(41)] } }],
    ['screen 8 of 7', false, { view: { screen: 8, screens: 7, width: 390, height: 844, scrolled: 100 } }],
  ])('a reply with %s parses: %s', (_name, valid, fields) => {
    expect(ObserveParts.safeParse(observeWith(fields)).success).toBe(valid)
  })
})

describe('bridge calls carry native actions', () => {
  it('accepts a settle call for a native navigate with its target_id and url', () => {
    const call = { action: { type: 'navigate', target_id: 't1', url: 'https://blinkit.com/prn/x/prid/1' }, poll_ms: 100, quiet_ms: 300, cap_ms: 5000 }
    expect(SettleCall.safeParse(call).error?.issues ?? []).toEqual([])
  })
})
