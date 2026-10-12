import type { Action, ActionReason, ActionType, KeyName } from '../../agent-contracts'
import type { ActBefore, ActCall, ActOutcome, ActRead, LocateCall, LocateOutcome } from '../bridge'
import { fieldClassOf, isSecretField } from '../reader/fields'
import { scanPage } from '../reader/scan'
import { readCartCount } from '../reader/signals'
import { readStage } from '../reader/stage'
import { documentRefs, type RefRegistry } from '../refs'
import { retarget } from '../vendor/playwright/injected/actionability'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'
import { beginAriaCaches, endAriaCaches } from '../vendor/playwright/injected/roleUtils'
import { changesValue, pressKey } from './keys'
import { dispatchClick, dispatchHover } from './pointer'
import { extract, findElements, getPageInfo, getReadable, getText, scrollAndCollect } from './reads'
import { scrollPage, scrollToText } from './scroll'
import { hasTarget, makeReady, resolveTarget, targetFields, type Check, type Readiness, type Ready, type Resolved } from './targets'
import { editableOf, inputText, isSecretSelect, refusesText, selectOf, selectOption } from './typing'
import { waitFor } from './wait'

type ActionOf<T extends ActionType> = Extract<Action, { type: T }>

/** The page actions and the read actions of spec 5.6. Every other action belongs to a later phase. */
export const PHASE_B_ACTIONS: ReadonlySet<ActionType> = new Set<ActionType>([
  'click',
  'hover',
  'input_text',
  'select_option',
  'press_key',
  'scroll',
  'scroll_to_text',
  'wait_for',
  'get_text',
  'get_readable',
  'find_elements',
  'get_page_info',
  'extract',
  'scroll_and_collect',
])

/** The actions that can change the page. Only their replies carry `before`, which settle needs (ruling PB-25). */
const PAGE_CHANGING_ACTIONS: ReadonlySet<ActionType> = new Set<ActionType>(['click', 'hover', 'input_text', 'select_option', 'press_key'])

// The checks of each action, as in Playwright: a pointer action needs a still element and the hit test, typing needs an
// editable field. Every action scrolls the element into view and needs it visible.
const CLICK_CHECKS: ReadonlySet<Check> = new Set(['stable', 'enabled', 'hit'])
const HOVER_CHECKS: ReadonlySet<Check> = new Set(['stable', 'hit'])
const TYPE_CHECKS: ReadonlySet<Check> = new Set(['editable'])
const SELECT_CHECKS: ReadonlySet<Check> = new Set(['enabled'])
const NO_CHECKS: ReadonlySet<Check> = new Set()

const PHASE_UNAVAILABLE: ActOutcome = { status: 'not_run', reason: 'not_sent', detail: 'phase_unavailable' }

function notRun(reason: ActionReason, detail?: string): ActOutcome {
  return detail === undefined ? { status: 'not_run', reason } : { status: 'not_run', reason, detail }
}

function unresolved(resolved: Exclude<Resolved, { element: Element }>): ActOutcome {
  return notRun(resolved.reason, resolved.detail)
}

function notReady(readiness: Exclude<Readiness, Ready>): ActOutcome {
  const outcome = notRun(readiness.reason)
  return readiness.refHint === undefined ? outcome : { ...outcome, ref_hint: readiness.refHint }
}

function readOutcome(read: ActRead): ActOutcome {
  return { status: 'ok', read }
}

/** Runs a synchronous read with the aria and style caches on. */
function cached<T>(read: () => T): T {
  beginAriaCaches()
  try {
    return read()
  } finally {
    endAriaCaches()
  }
}

/** The state before the action: the URL, the cart count and the stage (spec 4). Settle compares against it. */
function readBefore(paymentHosts: readonly string[]): ActBefore {
  const href = location.href
  const body = document.body
  if (body === null) return { href, stage: readStage(paymentHosts) }
  return cached(() => {
    const scan = scanPage(body)
    const count = readCartCount(scan)
    const stage = readStage(paymentHosts, scan)
    return count === undefined ? { href, stage } : { href, cart_count: count, stage }
  })
}

/** A refusal of the target element that comes before anything moves, for example a secret field. */
type Gate = (element: Element) => ActionReason | undefined

async function ready(action: Action, checks: ReadonlySet<Check>, registry: RefRegistry, gate?: Gate): Promise<ActOutcome | { element: Element; ready: Ready }> {
  const resolved = resolveTarget(action, registry)
  if ('reason' in resolved) return unresolved(resolved)
  const refused = gate?.(resolved.element)
  if (refused !== undefined) return notRun(refused)
  const readiness = await makeReady(resolved.element, checks, registry)
  if ('reason' in readiness) return notReady(readiness)
  return { element: resolved.element, ready: readiness }
}

function isOutcome(value: ActOutcome | { element: Element; ready: Ready }): value is ActOutcome {
  return 'status' in value
}

/** Spec 5.5: an action that ran on an element outside the viewport says so. */
function withOffscreen(outcome: ActOutcome, readiness: Ready): ActOutcome {
  return outcome.status === 'ok' && readiness.offscreen && outcome.detail === undefined ? { ...outcome, detail: 'offscreen_target' } : outcome
}

const typingGate: Gate = (element) => {
  const field = editableOf(element)
  return field !== undefined && refusesText(field) ? 'field_not_allowed' : undefined
}

const selectGate: Gate = (element) => {
  const select = selectOf(element)
  return select !== undefined && isSecretSelect(select) ? 'field_not_allowed' : undefined
}

/** Ruling PB-26: a key whose default action changes the value of a secret field does not run. One class check. */
function keyGate(key: KeyName): Gate {
  return (element) => (changesValue(key, element) && isSecretField(fieldClassOf(element)) ? 'field_not_allowed' : undefined)
}

async function click(action: ActionOf<'click'>, registry: RefRegistry): Promise<ActOutcome> {
  const target = await ready(action, CLICK_CHECKS, registry)
  if (isOutcome(target)) return target
  dispatchClick(target.ready.hit, target.element, target.ready.point)
  return { status: 'ok', detail: target.ready.offscreen ? 'offscreen_target' : 'method:pointer' }
}

async function hover(action: ActionOf<'hover'>, registry: RefRegistry): Promise<ActOutcome> {
  const target = await ready(action, HOVER_CHECKS, registry)
  if (isOutcome(target)) return target
  dispatchHover(target.ready.hit, target.element, target.ready.point)
  return target.ready.offscreen ? { status: 'ok', detail: 'offscreen_target' } : { status: 'ok' }
}

async function typeText(action: ActionOf<'input_text'>, registry: RefRegistry): Promise<ActOutcome> {
  const target = await ready(action, TYPE_CHECKS, registry, typingGate)
  if (isOutcome(target)) return target
  const field = editableOf(target.element)
  if (field === undefined) return notRun('not_editable')
  return withOffscreen(await inputText(field, action.text), target.ready)
}

async function chooseOption(action: ActionOf<'select_option'>, registry: RefRegistry): Promise<ActOutcome> {
  const target = await ready(action, SELECT_CHECKS, registry, selectGate)
  if (isOutcome(target)) return target
  const select = selectOf(target.element)
  if (select === undefined) return notRun('not_select')
  return withOffscreen(selectOption(select, action.option_text), target.ready)
}

function keyTarget(element: Element): Element {
  return retarget(element, 'follow-label') ?? element
}

async function press(action: ActionOf<'press_key'>, registry: RefRegistry): Promise<ActOutcome> {
  const gate = keyGate(action.key)
  if (!hasTarget(targetFields(action))) {
    const element = document.activeElement ?? document.body ?? document.documentElement
    const refused = gate(element)
    if (refused !== undefined) return notRun(refused)
    pressKey(action.key, element)
    return { status: 'ok' }
  }
  const target = await ready(action, NO_CHECKS, registry, (element) => gate(keyTarget(element)))
  if (isOutcome(target)) return target
  const element = keyTarget(target.element)
  if (element instanceof HTMLElement || element instanceof SVGElement) element.focus({ preventScroll: true })
  pressKey(action.key, element)
  return withOffscreen({ status: 'ok' }, target.ready)
}

async function scroll(action: ActionOf<'scroll'>, registry: RefRegistry): Promise<ActOutcome> {
  if ('direction' in action) {
    // The end of the page is no failure: the [view] line of the next observation shows where the page stands.
    return scrollPage(action.direction, action.screens ?? 1) ? { status: 'ok' } : { status: 'ok', detail: 'scroll_end' }
  }
  const target = await ready(action, NO_CHECKS, registry)
  if (isOutcome(target)) return target
  return target.ready.offscreen ? { status: 'ok', detail: 'offscreen_target' } : { status: 'ok' }
}

function readText(action: ActionOf<'get_text'>, registry: RefRegistry): ActOutcome {
  if (!hasTarget(targetFields(action))) return readOutcome(cached(() => getText(undefined, action.max_chars)))
  const resolved = resolveTarget(action, registry)
  if ('reason' in resolved) return unresolved(resolved)
  if (!isElementVisible(resolved.element)) return notRun('hidden')
  return readOutcome(cached(() => getText(resolved.element, action.max_chars)))
}

function listElements(action: ActionOf<'find_elements'>, registry: RefRegistry): ActOutcome {
  const read = cached(() => findElements(action.selector, action.match, action.limit, registry))
  return read === undefined ? notRun('selector_none', 'selector_invalid') : readOutcome(read)
}

async function run(action: Action, registry: RefRegistry): Promise<ActOutcome> {
  switch (action.type) {
    case 'click':
      return click(action, registry)
    case 'hover':
      return hover(action, registry)
    case 'input_text':
      return typeText(action, registry)
    case 'select_option':
      return chooseOption(action, registry)
    case 'press_key':
      return press(action, registry)
    case 'scroll':
      return scroll(action, registry)
    case 'scroll_to_text':
      return scrollToText(action.text) ? { status: 'ok' } : notRun('text_not_found')
    case 'wait_for':
      return waitFor(action, registry)
    case 'get_text':
      return readText(action, registry)
    case 'get_readable':
      return readOutcome(cached(getReadable))
    case 'find_elements':
      return listElements(action, registry)
    case 'get_page_info':
      return readOutcome(getPageInfo())
    case 'extract':
      return readOutcome(cached(() => extract(action.query)))
    case 'scroll_and_collect':
      return readOutcome(await scrollAndCollect(action.direction, action.max_scrolls))
    default:
      return PHASE_UNAVAILABLE
  }
}

/**
 * Runs one action on the page (spec 5.6). An action outside phase B is not sent. The reply of an action that can
 * change the page carries `before`, the state of the page before it, also when the action does not run.
 */
export async function actWith(call: ActCall, registry: RefRegistry): Promise<ActOutcome> {
  if (!PHASE_B_ACTIONS.has(call.action.type)) return PHASE_UNAVAILABLE
  registry.setBase(call.ref_base)
  if (!PAGE_CHANGING_ACTIONS.has(call.action.type)) return run(call.action, registry)
  const before = readBefore(call.payment_hosts)
  return { ...(await run(call.action, registry)), before }
}

export function act(call: ActCall): Promise<ActOutcome> {
  return actWith(call, documentRefs)
}

/** The box of the target of an action, for the highlight. An action without an element target has no box to show. */
export function locate(call: LocateCall): LocateOutcome {
  documentRefs.setBase(call.ref_base)
  if (!hasTarget(targetFields(call.action))) return { reason: 'hidden' }
  const resolved = resolveTarget(call.action, documentRefs)
  if ('reason' in resolved) return { reason: resolved.reason }
  const rect = resolved.element.getBoundingClientRect()
  if (!isElementVisible(resolved.element) || rect.width <= 0 || rect.height <= 0) return { reason: 'hidden' }
  return { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } }
}
