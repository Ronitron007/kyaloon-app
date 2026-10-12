import { describe, expect, it } from 'vitest'
import { ActionReason, ActionStatus, STATUS_REASONS, parseContract, renderObservation, type ObservationDoc } from '../agent-contracts'
import { ActCall, ActOutcome, BRIDGE_VERSION, LocateCall, LocateOutcome, ObserveCall, ObserveParts, SettleCall, SettleOutcome } from './bridge'

const goldenFiles = import.meta.glob<string>('../../../modules/agent-browser/golden/runtime/*.json', { eager: true, import: 'default', query: '?raw' })
const entrySources = import.meta.glob<string>('./index.ts', { eager: true, import: 'default', query: '?raw' })

const goldens = Object.entries(goldenFiles).map(([path, text]) => [path.split('/').pop() ?? path, JSON.parse(text) as unknown] as const)
const parsers: Record<string, (value: unknown) => { success: boolean; error?: { issues: unknown[] } }> = {
  observe: (value) => ObserveParts.safeParse(value),
  act: (value) => ActOutcome.safeParse(value),
  settle: (value) => SettleOutcome.safeParse(value),
  locate: (value) => LocateOutcome.safeParse(value),
}

function golden(file: string): unknown {
  const found = goldens.find(([name]) => name === file)
  if (found === undefined) throw new Error(`no golden file ${file}`)
  return found[1]
}

const product = ObserveParts.parse(golden('observe.product.json'))
const covered = ActOutcome.parse(golden('act.covered.json'))
const read = ActOutcome.parse(golden('act.read-text.json'))

const accepts = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown) => schema.safeParse(value).success
const element = (over: Record<string, unknown> = {}) => ({
  kind: 'element',
  fresh: false,
  ref: 300001,
  role: 'button',
  name: 'ADD',
  attrs: {},
  options: [],
  ...over,
})
const withContent = (...items: unknown[]) => ({ ...product, content: { items, truncated: 0 } })
const layer = (items: unknown[]) => ({ kind: 'modal', label: 'Pick a size', covers: 40, items })
const units = (count: number) => 'a'.repeat(count)

describe('runtime bridge goldens', () => {
  it('has the seven golden files', () => {
    expect(goldens.map(([file]) => file).sort()).toEqual([
      'act.click-ok.json',
      'act.covered.json',
      'act.read-text.json',
      'locate.ok.json',
      'observe.product.json',
      'settle.challenge.json',
      'settle.ok.json',
    ])
  })

  it.each(goldens)('%s parses with its schema', (file, value) => {
    const parse = parsers[file.split('.')[0] ?? '']
    expect(parse, `${file} names no call`).toBeDefined()
    const result = parse?.(value)
    expect(result?.success ? [] : result?.error?.issues).toEqual([])
  })

  it('act.covered.json is not_run, covered, with a ref_hint', () => {
    expect(covered.status).toBe('not_run')
    expect(covered.reason).toBe('covered')
    expect(typeof covered.ref_hint).toBe('number')
    // A page action that does not run still carries the state before it. This one has no cart count.
    expect(covered.before).toEqual({ href: 'https://blinkit.com/prn/amul-taaza-toned-milk/prid/11', stage: 'product' })
  })

  it('a not_run outcome with the reason expect_failed fails, because that reason belongs to no_effect', () => {
    expect(accepts(ActOutcome, { ...covered, reason: 'expect_failed' })).toBe(false)
    expect(accepts(ActOutcome, { status: 'not_run', reason: 'expect_failed' })).toBe(false)
    expect(accepts(ActOutcome, { status: 'no_effect', reason: 'expect_failed' })).toBe(true)
  })

  it('observe.product renders to a valid contract observation', () => {
    const doc: ObservationDoc = {
      page: {
        host: 'blinkit.com',
        path: '/prn/amul-taaza-toned-milk/prid/11',
        stage: product.stage,
        tab: 0,
        tabs: 1,
        title: 'Amul Taaza Toned Milk | Blinkit',
      },
      view: product.view,
      blocking: product.blocking,
      content: 'items' in product.content ? { count: product.content.items.length, items: product.content.items } : product.content,
      offscreen: product.offscreen,
      frames: product.frames,
      reads: [],
      signals: product.signals,
    }
    const snapshot = {
      observation: renderObservation(doc),
      stage: product.stage,
      url: 'https://blinkit.com/prn/amul-taaza-toned-milk/prid/11',
      tab: { index: 0, count: 1 },
      signals: product.signals,
      observation_meta: { format: 2, truncated: false, omitted_items: 0 },
    }
    const result = parseContract('PageSnapshot', snapshot)
    expect(result.ok ? [] : result.errors).toEqual([])
  })
})

describe('the version of the bridge', () => {
  it('is 1, and the runtime entry reports the same number', () => {
    expect(BRIDGE_VERSION).toBe(1)
    expect(Object.values(entrySources)[0]).toContain(`version: ${BRIDGE_VERSION}`)
  })
})

describe('ObserveParts', () => {
  it('refuses a key that the bridge does not define', () => {
    expect(accepts(ObserveParts, { ...product, extra: 1 })).toBe(false)
    expect(accepts(ObserveParts, withContent(element({ extra: true })))).toBe(false)
    expect(accepts(ObserveParts, { ...product, signals: { cart_count: 1, unknown_signal: true } })).toBe(false)
  })

  it('refuses < and { in a page string, and accepts the lookalikes', () => {
    expect(accepts(ObserveParts, withContent({ kind: 'text', text: 'a<b' }))).toBe(false)
    expect(accepts(ObserveParts, withContent({ kind: 'text', text: 'a{b' }))).toBe(false)
    expect(accepts(ObserveParts, withContent(element({ name: 'a<b' })))).toBe(false)
    expect(accepts(ObserveParts, { ...product, offscreen: { above: 0, below: 1, landmarks_below: ['x{y'] } })).toBe(false)
    expect(accepts(ObserveParts, withContent({ kind: 'text', text: 'a‹b ｛c' }))).toBe(true)
  })

  it('cuts a label at 120 units, a text at 300 units, and refuses a lone surrogate', () => {
    expect(accepts(ObserveParts, withContent(element({ name: units(120) })))).toBe(true)
    expect(accepts(ObserveParts, withContent(element({ name: units(121) })))).toBe(false)
    expect(accepts(ObserveParts, withContent({ kind: 'text', text: units(300) }))).toBe(true)
    expect(accepts(ObserveParts, withContent({ kind: 'text', text: units(301) }))).toBe(false)
    expect(accepts(ObserveParts, withContent(element({ attrs: { value: units(301) } })))).toBe(false)
    expect(accepts(ObserveParts, withContent(element({ name: 'ab\ud83d' })))).toBe(false)
    expect(accepts(ObserveParts, withContent(element({ name: `${units(118)}😀` })))).toBe(true)
  })

  it('shows the value of a secret field only as {{secret}}', () => {
    for (const field of ['password', 'otp', 'card', 'cvv', 'upi_pin', 'pan', 'aadhaar']) {
      expect(accepts(ObserveParts, withContent(element({ role: 'textbox', attrs: { field, value: '1234' } }))), field).toBe(false)
      expect(accepts(ObserveParts, withContent(element({ role: 'textbox', attrs: { field, value: '{{secret}}' } }))), field).toBe(true)
      expect(accepts(ObserveParts, withContent(element({ role: 'textbox', attrs: { field, value: '' } }))), field).toBe(true)
      expect(accepts(ObserveParts, withContent(element({ role: 'textbox', attrs: { field } }))), field).toBe(true)
    }
    expect(accepts(ObserveParts, withContent(element({ role: 'textbox', attrs: { field: 'pincode', value: '560034' } })))).toBe(true)
  })

  it('keeps at most 8 layers, 30 items in a layer and 10 frames', () => {
    const items = (count: number) => Array.from({ length: count }, (_, i) => element({ ref: 300001 + i }))
    expect(accepts(ObserveParts, { ...product, blocking: Array.from({ length: 8 }, () => layer(items(1))) })).toBe(true)
    expect(accepts(ObserveParts, { ...product, blocking: Array.from({ length: 9 }, () => layer(items(1))) })).toBe(false)
    expect(accepts(ObserveParts, { ...product, blocking: [layer(items(30))] })).toBe(true)
    expect(accepts(ObserveParts, { ...product, blocking: [layer(items(31))] })).toBe(false)
    const frames = (count: number) => Array.from({ length: count }, () => ({ origin: 'https://widget.example', class: 'other', covers: 1 }))
    expect(accepts(ObserveParts, { ...product, frames: frames(10) })).toBe(true)
    expect(accepts(ObserveParts, { ...product, frames: frames(11) })).toBe(false)
  })

  it('keeps at most 5 landmarks of 40 units, and the layer kinds and frame classes of the contract', () => {
    const landmarks = (count: number) => ({ above: 0, below: 3, landmarks_below: Array.from({ length: count }, () => 'Reviews') })
    expect(accepts(ObserveParts, { ...product, offscreen: landmarks(5) })).toBe(true)
    expect(accepts(ObserveParts, { ...product, offscreen: landmarks(6) })).toBe(false)
    expect(accepts(ObserveParts, { ...product, offscreen: { above: 0, below: 1, landmarks_below: [units(41)] } })).toBe(false)
    for (const kind of ['bottom_sheet', 'modal', 'banner', 'app_wall', 'overlay']) {
      expect(accepts(ObserveParts, { ...product, blocking: [{ ...layer([]), kind }] }), kind).toBe(true)
    }
    expect(accepts(ObserveParts, { ...product, blocking: [{ ...layer([]), kind: 'dropdown' }] })).toBe(false)
    for (const frameClass of ['payment', 'login', 'challenge', 'other']) {
      expect(accepts(ObserveParts, { ...product, frames: [{ origin: 'https://x.example', class: frameClass, covers: 0 }] }), frameClass).toBe(true)
    }
    expect(accepts(ObserveParts, { ...product, frames: [{ origin: 'https://x.example', class: 'ad', covers: 0 }] })).toBe(false)
  })

  it('lists options only below a combobox, at most 20', () => {
    const options = (count: number) => Array.from({ length: count }, (_, i) => ({ text: `Size ${i}`, selected: i === 0 }))
    expect(accepts(ObserveParts, withContent(element({ role: 'combobox', options: options(20) })))).toBe(true)
    expect(accepts(ObserveParts, withContent(element({ role: 'combobox', options: options(21) })))).toBe(false)
    expect(accepts(ObserveParts, withContent(element({ role: 'button', options: options(1) })))).toBe(false)
    expect(accepts(ObserveParts, withContent(element({ role: 'option' })))).toBe(false)
  })

  it('refuses a number that the observation format cannot carry', () => {
    expect(accepts(ObserveParts, withContent(element({ ref: 0 })))).toBe(false)
    expect(accepts(ObserveParts, withContent(element({ ref: 1.5 })))).toBe(false)
    expect(accepts(ObserveParts, withContent({ kind: 'heading', level: 7, text: 'x' }))).toBe(false)
    expect(accepts(ObserveParts, withContent({ kind: 'heading', level: 6, text: 'x' }))).toBe(true)
    expect(accepts(ObserveParts, { ...product, view: { screen: 2, screens: 1, width: 390, height: 664, scrolled: 0 } })).toBe(false)
    expect(accepts(ObserveParts, { ...product, view: { screen: 1, screens: 1, width: 390, height: 664, scrolled: 101 } })).toBe(false)
    expect(accepts(ObserveParts, { ...product, blocking: [{ ...layer([]), covers: 101 }] })).toBe(false)
  })

  it('has content as items with a truncated count, or as unavailable loading', () => {
    expect(accepts(ObserveParts, { ...product, content: { unavailable: 'loading' } })).toBe(true)
    expect(accepts(ObserveParts, { ...product, content: { unavailable: 'budget' } })).toBe(false)
    expect(accepts(ObserveParts, { ...product, content: { items: [] } })).toBe(false)
    expect(accepts(ObserveParts, { ...product, content: { items: [], truncated: 0, unavailable: 'loading' } })).toBe(false)
    expect(accepts(ObserveParts, { ...product, content: { items: [], truncated: -1 } })).toBe(false)
  })

  it('takes a stage and signals from the contract', () => {
    expect(accepts(ObserveParts, { ...product, stage: 'checkout' })).toBe(false)
    expect(accepts(ObserveParts, { ...product, signals: { cart_count: 1000 } })).toBe(false)
    expect(accepts(ObserveParts, { ...product, signals: {} })).toBe(true)
  })
})

describe('ActOutcome', () => {
  const hintFor = (status: string, reason: string) => (status === 'ok' && reason === 're_resolved' ? { ref_hint: 300014 } : {})

  it('accepts exactly the reasons that the contract lists for each status', () => {
    for (const status of ActionStatus.options) {
      const allowed: readonly string[] = STATUS_REASONS[status]
      for (const reason of ActionReason.options) {
        expect(accepts(ActOutcome, { status, reason, ...hintFor(status, reason) }), `${status} with ${reason}`).toBe(allowed.includes(reason))
      }
    }
  })

  it('needs a reason for every status except ok', () => {
    expect(accepts(ActOutcome, { status: 'ok' })).toBe(true)
    for (const status of ActionStatus.options.filter((name) => name !== 'ok')) expect(accepts(ActOutcome, { status }), status).toBe(false)
  })

  it('allows a ref_hint for ok re_resolved (needed) and for not_run covered (optional), and nowhere else', () => {
    expect(accepts(ActOutcome, { status: 'ok', reason: 're_resolved' })).toBe(false)
    expect(accepts(ActOutcome, { status: 'ok', reason: 're_resolved', ref_hint: 300014 })).toBe(true)
    expect(accepts(ActOutcome, { status: 'not_run', reason: 'covered' })).toBe(true)
    expect(accepts(ActOutcome, { status: 'ok', ref_hint: 300014 })).toBe(false)
    expect(accepts(ActOutcome, { status: 'not_run', reason: 'hidden', ref_hint: 300014 })).toBe(false)
    expect(accepts(ActOutcome, { status: 'not_run', reason: 'covered', ref_hint: 0 })).toBe(false)
  })

  it('keeps a detail to one line of at most 200 units', () => {
    expect(accepts(ActOutcome, { status: 'ok', detail: 'offscreen_target' })).toBe(true)
    expect(accepts(ActOutcome, { status: 'ok', detail: units(200) })).toBe(true)
    expect(accepts(ActOutcome, { status: 'ok', detail: units(201) })).toBe(false)
    expect(accepts(ActOutcome, { status: 'ok', detail: '' })).toBe(false)
    expect(accepts(ActOutcome, { status: 'ok', detail: 'two\nlines' })).toBe(false)
  })

  it('carries a read only with an ok status, within the read budgets', () => {
    expect(read.read?.kind).toBe('text')
    // A read cannot change the page, so its reply has no state before it (ruling PB-25).
    expect(read).not.toHaveProperty('before')
    expect(accepts(ActOutcome, { ...read, status: 'no_effect', reason: 'no_change' })).toBe(false)
    const lines = (count: number, size: number) => Array.from({ length: count }, () => units(size))
    expect(accepts(ActOutcome, { status: 'ok', read: { kind: 'text', lines: lines(20, 300), truncated: 0 } })).toBe(true)
    expect(accepts(ActOutcome, { status: 'ok', read: { kind: 'text', lines: lines(21, 300), truncated: 0 } })).toBe(false)
    expect(accepts(ActOutcome, { status: 'ok', read: { kind: 'text', lines: lines(1, 301), truncated: 0 } })).toBe(false)
    expect(accepts(ActOutcome, { status: 'ok', read: { kind: 'text', lines: ['a<b'], truncated: 0 } })).toBe(false)
    expect(accepts(ActOutcome, { status: 'ok', read: { kind: 'text', lines: [], truncated: 12 } })).toBe(true)
    expect(accepts(ActOutcome, { status: 'ok', read: { kind: 'text', lines: [], truncated: -1 } })).toBe(false)
    expect(accepts(ActOutcome, { status: 'ok', read: { kind: 'html', lines: [], truncated: 0 } })).toBe(false)
  })

  it('records the state before the action', () => {
    const before = { href: 'https://blinkit.com/cart', cart_count: 2, stage: 'cart' }
    expect(accepts(ActOutcome, { status: 'ok', before })).toBe(true)
    expect(accepts(ActOutcome, { status: 'ok', before: { href: before.href, stage: 'cart' } })).toBe(true)
    expect(accepts(ActOutcome, { status: 'ok', before: { ...before, cart_count: 1000 } })).toBe(false)
    expect(accepts(ActOutcome, { status: 'ok', before: { ...before, stage: 'basket' } })).toBe(false)
    expect(accepts(ActOutcome, { status: 'ok', before: { ...before, href: '' } })).toBe(false)
  })
})

describe('SettleOutcome and LocateOutcome', () => {
  it('settles to ok, expect_failed or challenge, with whole milliseconds', () => {
    for (const result of ['ok', 'expect_failed', 'challenge']) expect(accepts(SettleOutcome, { result, ms: 100, stage: 'cart' }), result).toBe(true)
    expect(accepts(SettleOutcome, { result: 'timeout', ms: 100, stage: 'cart' })).toBe(false)
    expect(accepts(SettleOutcome, { result: 'ok', ms: 412.5, stage: 'cart' })).toBe(false)
    expect(accepts(SettleOutcome, { result: 'ok', ms: -1, stage: 'cart' })).toBe(false)
    expect(accepts(SettleOutcome, { result: 'ok', ms: 1, stage: 'basket' })).toBe(false)
  })

  it('locates a rect or gives a reason, never both', () => {
    for (const reason of ['ref_unknown', 'selector_none', 'point_outside', 'hidden']) expect(accepts(LocateOutcome, { reason }), reason).toBe(true)
    expect(accepts(LocateOutcome, { reason: 'covered' })).toBe(false)
    expect(accepts(LocateOutcome, { rect: { x: -4, y: 0, width: 10, height: 10 } })).toBe(true)
    expect(accepts(LocateOutcome, { rect: { x: 0, y: 0, width: 0, height: 10 } })).toBe(false)
    expect(accepts(LocateOutcome, { rect: { x: 0, y: 0, width: 10 } })).toBe(false)
    expect(accepts(LocateOutcome, { rect: { x: 0, y: 0, width: 10, height: 10 }, reason: 'hidden' })).toBe(false)
    expect(accepts(LocateOutcome, {})).toBe(false)
  })
})

describe('the calls', () => {
  const clickAdd = { type: 'click', selector: '.add', match: 'ADD', settle: 'skip' }

  it('observe takes a document base and payment hosts', () => {
    expect(accepts(ObserveCall, { ref_base: 30_000_000, payment_hosts: ['razorpay.com', 'payu.in'] })).toBe(true)
    expect(accepts(ObserveCall, { ref_base: 0, payment_hosts: [] })).toBe(true)
    expect(accepts(ObserveCall, { ref_base: 300_000, payment_hosts: [] })).toBe(false)
    expect(accepts(ObserveCall, { ref_base: 30_000_001, payment_hosts: [] })).toBe(false)
    expect(accepts(ObserveCall, { ref_base: -10_000_000, payment_hosts: [] })).toBe(false)
    expect(accepts(ObserveCall, { ref_base: 2_130_000_000, payment_hosts: [] })).toBe(true)
    expect(accepts(ObserveCall, { ref_base: 2_140_000_000, payment_hosts: [] })).toBe(false)
    expect(accepts(ObserveCall, { ref_base: 30_000_000, payment_hosts: ['https://razorpay.com'] })).toBe(false)
    expect(accepts(ObserveCall, { ref_base: 30_000_000 })).toBe(false)
  })

  it('act takes an index of 0 to 3, the action exactly as the Worker sent it and the payment hosts', () => {
    const call = { ref_base: 30_000_000, payment_hosts: ['razorpay.com'] }
    for (const index of [0, 1, 2, 3]) expect(accepts(ActCall, { index, action: clickAdd, ...call }), String(index)).toBe(true)
    expect(accepts(ActCall, { index: 4, action: clickAdd, ...call })).toBe(false)
    expect(accepts(ActCall, { index: 0, action: { type: 'click', selector: '.add', x: 1, y: 2 }, ...call })).toBe(false)
    expect(accepts(ActCall, { index: 0, action: { type: 'press_key', key: 'Space', ref: 12 }, ...call })).toBe(true)
    expect(accepts(ActCall, { index: 0, action: clickAdd, ref_base: 30_000_000, payment_hosts: [] })).toBe(true)
    expect(accepts(ActCall, { index: 0, action: clickAdd, ref_base: 30_000_000 })).toBe(false)
    expect(accepts(ActCall, { index: 0, action: clickAdd, ref_base: 30_000_000, payment_hosts: ['https://razorpay.com'] })).toBe(false)
  })

  it('settle takes the action, the state before it, the payment hosts and the settings from Swift', () => {
    const before = { href: 'https://blinkit.com/', stage: 'product' }
    const settings = { payment_hosts: ['razorpay.com'], poll_ms: 100, quiet_ms: 300, cap_ms: 2000 }
    expect(accepts(SettleCall, { action: { ...clickAdd, expect: { kind: 'cart_count_delta', delta: 1 } }, before, ...settings })).toBe(true)
    expect(accepts(SettleCall, { action: clickAdd, ...settings })).toBe(true)
    expect(accepts(SettleCall, { action: clickAdd, before, ...settings, poll_ms: 0 })).toBe(false)
    expect(accepts(SettleCall, { action: clickAdd, before, payment_hosts: [], quiet_ms: 300, cap_ms: 2000 })).toBe(false)
    expect(accepts(SettleCall, { action: clickAdd, before, poll_ms: 100, quiet_ms: 300, cap_ms: 2000 })).toBe(false)
    expect(accepts(SettleCall, { action: clickAdd, before, ...settings, payment_hosts: ['razorpay.com/pay'] })).toBe(false)
  })

  it('locate takes the action and the document base', () => {
    expect(accepts(LocateCall, { action: clickAdd, ref_base: 30_000_000 })).toBe(true)
    expect(accepts(LocateCall, { action: { type: 'click' }, ref_base: 30_000_000 })).toBe(false)
    expect(accepts(LocateCall, { action: clickAdd })).toBe(false)
  })
})
