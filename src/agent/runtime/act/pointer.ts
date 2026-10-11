import { closestCrossShadow } from '../vendor/playwright/injected/domUtils'
import { FOCUSABLE, type Done, type Point, type Ready } from './targets'

type Dispatch = { type: string; event: 'pointer' | 'mouse'; bubbles: boolean; button: -1 | 0; pressed: boolean; clicks: 0 | 1 }
type Step = Dispatch | 'focus'

const ENTER: Step[] = [
  { type: 'pointerover', event: 'pointer', bubbles: true, button: -1, pressed: false, clicks: 0 },
  { type: 'pointerenter', event: 'pointer', bubbles: false, button: -1, pressed: false, clicks: 0 },
  { type: 'mouseover', event: 'mouse', bubbles: true, button: 0, pressed: false, clicks: 0 },
  { type: 'mouseenter', event: 'mouse', bubbles: false, button: 0, pressed: false, clicks: 0 },
]

const CLICK: Step[] = [
  ...ENTER,
  { type: 'pointerdown', event: 'pointer', bubbles: true, button: 0, pressed: true, clicks: 0 },
  { type: 'mousedown', event: 'mouse', bubbles: true, button: 0, pressed: true, clicks: 1 },
  'focus',
  { type: 'pointerup', event: 'pointer', bubbles: true, button: 0, pressed: false, clicks: 0 },
  { type: 'mouseup', event: 'mouse', bubbles: true, button: 0, pressed: false, clicks: 1 },
  { type: 'click', event: 'mouse', bubbles: true, button: 0, pressed: false, clicks: 1 },
]

const HOVER: Step[] = [...ENTER, { type: 'mousemove', event: 'mouse', bubbles: true, button: 0, pressed: false, clicks: 0 }]

export function click(ready: Ready): Done {
  play(CLICK, ready)
  return { status: 'ok', detail: ready.offscreen ? 'offscreen_target' : 'method:pointer' }
}

export function hover(ready: Ready): Done {
  play(HOVER, ready)
  return ready.offscreen ? { status: 'ok', detail: 'offscreen_target' } : { status: 'ok' }
}

function play(steps: Step[], { element, point }: Ready): void {
  let focusAllowed = true
  for (const step of steps) {
    if (step === 'focus') {
      if (focusAllowed) focusFrom(element)
      continue
    }
    const proceeded = element.dispatchEvent(eventOf(step, point))
    if (step.type === 'mousedown' && !proceeded) focusAllowed = false
  }
}

function eventOf(step: Dispatch, point: Point): Event {
  const init: PointerEventInit = {
    bubbles: step.bubbles,
    cancelable: step.bubbles,
    composed: true,
    view: window,
    clientX: point.x,
    clientY: point.y,
    screenX: point.x,
    screenY: point.y,
    button: step.button,
    buttons: step.pressed ? 1 : 0,
    detail: step.clicks,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
  }
  return step.event === 'pointer' ? new PointerEvent(step.type, init) : new MouseEvent(step.type, init)
}

function focusFrom(element: Element): void {
  const focusable = closestCrossShadow(element, FOCUSABLE)
  if (focusable instanceof HTMLElement && !focusable.matches(':disabled')) {
    focusable.focus({ preventScroll: true })
    return
  }
  const active = document.activeElement
  if (active instanceof HTMLElement && active !== document.body) active.blur()
}
