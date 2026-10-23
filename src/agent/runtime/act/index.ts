import type { ActionType, NativeAction } from '../../agent-contracts'
import type { ActBefore, ActCall, ActOutcome, LocateCall, LocateOutcome } from '../bridge'
import { readSignals } from '../reader/signals'
import { readStage } from '../reader/stage'
import { refs } from '../refs'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'
import { prepareKey } from './keys'
import { click, hover } from './pointer'
import { extract, pageInfo, prepareFind, prepareGetText, readable } from './reads'
import { prepareCollect, prepareScroll, prepareScrollToText } from './scroll'
import { actionable, resolveTarget, type Done, type Prepared, type Ready } from './targets'
import { prepareInput, prepareSelect } from './typing'
import { prepareWait } from './wait'

const PHASE_B_TYPES = [
  'click',
  'hover',
  'input_text',
  'select_option',
  'press_key',
  'scroll',
  'scroll_to_text',
  'scroll_and_collect',
  'wait_for',
  'get_text',
  'get_readable',
  'find_elements',
  'get_page_info',
  'extract',
] as const satisfies readonly ActionType[]

type PhaseBAction = Extract<NativeAction, { type: (typeof PHASE_B_TYPES)[number] }>

export const PHASE_B_ACTIONS: ReadonlySet<ActionType> = new Set(PHASE_B_TYPES)

const ACT_START_MESSAGE = 'kyActStart'
const LATE_START: ActOutcome = { status: 'not_run', reason: 'not_sent', detail: 'late_start' }

export async function act(call: ActCall): Promise<ActOutcome> {
  if (Date.now() > call.not_after) return LATE_START
  globalThis.webkit?.messageHandlers[ACT_START_MESSAGE]?.postMessage(call.start_id)
  refs.setBase(call.ref_base)
  const { action } = call
  if (!isPhaseB(action)) return { status: 'not_run', reason: 'not_sent', detail: 'phase_unavailable' }
  const prepared = await prepare(action)
  if ('status' in prepared) return prepared
  const before = beforeState()
  return { ...(await prepared.run()), before }
}

export function locate(call: LocateCall): LocateOutcome {
  refs.setBase(call.ref_base)
  const resolved = resolveTarget(call.action)
  if ('status' in resolved) return { reason: resolved.reason }
  const { element } = resolved
  if (!isElementVisible(element)) return { reason: 'hidden' }
  const rect = element.getBoundingClientRect()
  return { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } }
}

function isPhaseB(action: NativeAction): action is PhaseBAction {
  return PHASE_B_ACTIONS.has(action.type)
}

function beforeState(): ActBefore {
  const cartCount = readSignals().cart_count
  const stage = readStage()
  return cartCount === undefined ? { href: location.href, stage } : { href: location.href, cart_count: cartCount, stage }
}

async function prepare(action: PhaseBAction): Promise<Prepared> {
  switch (action.type) {
    case 'click':
      return onElement(action, click)
    case 'hover':
      return onElement(action, hover)
    case 'input_text':
      return prepareInput(action)
    case 'select_option':
      return prepareSelect(action)
    case 'press_key':
      return prepareKey(action)
    case 'scroll':
      return prepareScroll(action)
    case 'scroll_to_text':
      return prepareScrollToText(action)
    case 'scroll_and_collect':
      return prepareCollect(action)
    case 'wait_for':
      return prepareWait(action)
    case 'get_text':
      return prepareGetText(action)
    case 'get_readable':
      return { run: async () => ({ status: 'ok', read: readable() }) }
    case 'find_elements':
      return prepareFind(action)
    case 'get_page_info':
      return { run: async () => ({ status: 'ok', read: pageInfo() }) }
    case 'extract':
      return { run: async () => ({ status: 'ok', read: extract(action.query) }) }
  }
}

async function onElement(action: PhaseBAction, run: (ready: Ready) => Done): Promise<Prepared> {
  const resolved = resolveTarget(action)
  if ('status' in resolved) return resolved
  const ready = await actionable(resolved.element, action)
  if ('status' in ready) return ready
  return { run: async () => run(ready) }
}
