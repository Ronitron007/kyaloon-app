import { parentElementOrShadowHost } from '../vendor/playwright/injected/domUtils'
import type { Point } from './targets'

// The W3C pointer and mouse event order (spec 5.6; page-agent `clickElement` as a reference).
// A mouse pointer, because no touch event follows the pointer events.
const POINTER = { pointerId: 1, pointerType: 'mouse', isPrimary: true } as const
const FOCUSABLE = 'a[href], area[href], button, input, select, textarea, iframe, summary, [tabindex], [contenteditable]:not([contenteditable="false"])'

// The click count: 1 on a press, a release and a click, 0 on the other events.
const COUNTED: ReadonlySet<string> = new Set(['mousedown', 'mouseup', 'click'])

function mouseInit(type: string, point: Point, buttons: number, bubbles: boolean): MouseEventInit {
  const detail = COUNTED.has(type) ? 1 : 0
  return { bubbles, cancelable: bubbles, composed: true, view: window, clientX: point.x, clientY: point.y, button: 0, buttons, detail }
}

function pointer(type: string, element: Element, point: Point, buttons: number, bubbles = true): boolean {
  return element.dispatchEvent(new PointerEvent(type, { ...mouseInit(type, point, buttons, bubbles), ...POINTER }))
}

function mouse(type: string, element: Element, point: Point, buttons: number, bubbles = true): boolean {
  return element.dispatchEvent(new MouseEvent(type, mouseInit(type, point, buttons, bubbles)))
}

/** The elements that the pointer enters: the target and its nodes down to the hit element, outermost first. */
function entered(hit: Element, target: Element): Element[] {
  const chain: Element[] = []
  for (let current: Element | undefined = hit; current !== undefined; current = parentElementOrShadowHost(current)) {
    chain.unshift(current)
    if (current === target) return chain
  }
  return [hit]
}

function enter(hit: Element, target: Element, point: Point): void {
  const chain = entered(hit, target)
  pointer('pointerover', hit, point, 0)
  for (const element of chain) pointer('pointerenter', element, point, 0, false)
  mouse('mouseover', hit, point, 0)
  for (const element of chain) mouse('mouseenter', element, point, 0, false)
}

function focusableAncestor(element: Element): HTMLElement | SVGElement | undefined {
  for (let current: Element | undefined = element; current !== undefined; current = parentElementOrShadowHost(current)) {
    if ((current instanceof HTMLElement || current instanceof SVGElement) && current.matches(FOCUSABLE)) return current
  }
  return undefined
}

// A mouse press moves the focus to the focusable element under the pointer, or takes it from the focused element.
function focusFor(hit: Element): void {
  const focusable = focusableAncestor(hit)
  if (focusable !== undefined) {
    focusable.focus({ preventScroll: true })
    return
  }
  const active = document.activeElement
  if ((active instanceof HTMLElement || active instanceof SVGElement) && active !== document.body) active.blur()
}

/** `click` (spec 5.6): enter, press, focus, release and click at the point. */
export function dispatchClick(hit: Element, target: Element, point: Point): void {
  enter(hit, target, point)
  // A page that cancels pointerdown gets no compatibility mouse events, but still gets the click.
  const mouseEvents = pointer('pointerdown', hit, point, 1)
  const focus = mouseEvents ? mouse('mousedown', hit, point, 1) : true
  if (focus) focusFor(hit)
  pointer('pointerup', hit, point, 0)
  if (mouseEvents) mouse('mouseup', hit, point, 0)
  mouse('click', hit, point, 0)
}

/** `hover` (spec 5.6): the enter events and one mouse move. CSS `:hover` does not start. */
export function dispatchHover(hit: Element, target: Element, point: Point): void {
  enter(hit, target, point)
  mouse('mousemove', hit, point, 0)
}
