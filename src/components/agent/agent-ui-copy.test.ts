import { describe, expect, it } from 'vitest'
import * as COPY from './agent-ui-copy'
import { COMPOSER_LOCK_COPY, DOCK_COPY, DOCK_MARK_COPY, HANDOFF_COPY, PAGE_SWITCH_COPY, PAYMENT_FLAG_COPY, RETURN_COPY, RUN_COPY, UPI_FALLBACK, fill, startFailureCopy } from './agent-ui-copy'
import type { StartFailure } from './agent-ui-model'

type UnavailableReason = Extract<StartFailure, { readonly kind: 'unavailable' }>['reason']

const FAILURE_LINES: { readonly [K in Exclude<StartFailure['kind'], 'unavailable'>]: { readonly failure: StartFailure; readonly line: string } } = {
  refused: { failure: { kind: 'refused', code: 'invalid_frame' }, line: 'The store could not start this purchase. Try again.' },
  cancel_failed: { failure: { kind: 'cancel_failed' }, line: 'The cancel did not go through. Try again.' },
  consent_unavailable: { failure: { kind: 'consent_unavailable' }, line: 'The agent is not ready yet.' },
  consent_save_failed: { failure: { kind: 'consent_save_failed' }, line: 'The app could not save your agreement. Try again.' },
}

const UNAVAILABLE_LINES: { readonly [R in UnavailableReason]: string } = {
  not_ready: 'The phone is not connected. Try again.',
  no_open_start: 'This order request is closed.',
  stopped: 'The agent stopped. Restart the app to continue.',
}

const FAILURES: readonly StartFailure[] = [
  ...Object.values(FAILURE_LINES).map(({ failure }) => failure),
  { kind: 'unavailable', reason: 'not_ready' },
  { kind: 'unavailable', reason: 'no_open_start' },
  { kind: 'unavailable', reason: 'stopped' },
]

const FIELDS = { host: 'secure.payu.in', max_unit_price_inr: '2,873.85', max_total_inr: '5,000', quantity: '1', time: '10:42' }

function stringsOf(value: unknown, path: string): readonly (readonly [string, string])[] {
  if (typeof value === 'string') return [[path, value]]
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, inner]) => stringsOf(inner, `${path}.${key}`))
  return []
}

function allStrings(): readonly (readonly [string, string])[] {
  return [
    ...Object.entries(COPY).flatMap(([name, value]) => stringsOf(value, name)),
    ...FAILURES.map((failure): readonly [string, string] => [`startFailureCopy ${JSON.stringify(failure)}`, startFailureCopy(failure)]),
  ]
}

describe('M4: the fixed copy', () => {
  it('every copy string is not empty', () => {
    const strings = allStrings()
    expect(strings.length).toBeGreaterThan(100)
    expect(strings.filter(([, text]) => text.trim().length === 0)).toEqual([])
  })

  it('every template fills with its fields and leaves no brace', () => {
    expect(allStrings().map(([path, text]) => [path, fill(text, FIELDS)]).filter(([, text]) => /[{}]/.test(text ?? ''))).toEqual([])
    expect(fill(HANDOFF_COPY.outside_host.body, { host: 'secure.payu.in' })).toBe('The page leads to secure.payu.in. Allow the agent to work on secure.payu.in for this task?')
    expect(fill(PAYMENT_FLAG_COPY.quantity_differs, { quantity: '2' })).toBe('The quantity is not 2.')
    expect(fill('Website: {host}', {})).toBe('Website: {host}')
  })

  it('UPI_FALLBACK equals the D9 text exactly', () => {
    expect(UPI_FALLBACK).toBe('If no UPI app opens, choose the QR code or UPI ID option on the page.')
  })

  it('startFailureCopy gives a line for every failure kind and every unavailable reason', () => {
    for (const { failure, line } of Object.values(FAILURE_LINES)) expect(startFailureCopy(failure)).toBe(line)
    for (const [reason, line] of Object.entries(UNAVAILABLE_LINES)) {
      const failure = FAILURES.find((candidate) => candidate.kind === 'unavailable' && candidate.reason === reason)
      expect(failure === undefined ? null : startFailureCopy(failure)).toBe(line)
    }
  })

  it('the dock and the return bar use the copy of the control-circle spec, in sentence case', () => {
    expect({ dock: DOCK_COPY, marks: DOCK_MARK_COPY, back: RETURN_COPY }).toEqual({
      dock: { circle: 'Agent controls', you: 'You are in control.', stopped: 'The agent stopped.', kept: 'You keep control.', pay: 'Pay on the page.', steps: 'Last steps' },
      marks: {
        agent: { glyph: 'Agent', value: 'The agent works.' },
        you: { glyph: 'You', value: 'You are in control.' },
        needs_you: { glyph: '?', value: 'The agent needs you.' },
      },
      back: { open: 'Show the page', elsewhere: 'The task is in another chat.' },
    })
  })

  it('the page switch uses the copy of the page-switch spec, in sentence case, and Back to chat reads the same in the Watch panel and in a hold', () => {
    expect({ copy: PAGE_SWITCH_COPY, back: PAGE_SWITCH_COPY.back === RUN_COPY.back }).toEqual({
      copy: { back: 'Back to chat', held: 'You hold the page.', needs_you: 'The agent needs you.', answer: 'Answer', see_page: 'See the page', show_question: 'Show the question' },
      back: true,
    })
  })

  it('COMPOSER_LOCK_COPY has a line for each lock', () => {
    expect(COMPOSER_LOCK_COPY).toEqual({
      start_open: 'Start or cancel the order above.',
      shopping: 'The agent works in the store. Wait until it stops.',
    })
  })
})
