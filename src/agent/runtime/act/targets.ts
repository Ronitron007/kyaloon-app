import type { NativeAction } from '../../agent-contracts'
import type { ActOutcome } from '../bridge'
import { identityOf } from '../reader/items'
import { refs } from '../refs'
import { normalizeWhiteSpace } from '../text'
import { isElementVisible, isInsideScope, parentElementOrShadowHost } from '../vendor/playwright/injected/domUtils'
import { getAriaDisabled, getElementAccessibleNameText } from '../vendor/playwright/injected/roleUtils'
import { nextFrame } from './wait'

export type NotRun = Extract<ActOutcome, { status: 'not_run' }>
export type Done = Exclude<ActOutcome, { status: 'not_run' }>
export type Prepared = NotRun | { run(): Promise<Done> }

export type Point = { x: number; y: number }
export type Target = { kind: 'ref'; ref: number } | { kind: 'selector'; selector: string; match: string | undefined } | { kind: 'point'; x: number; y: number }
export type Ready = { element: Element; point: Point; offscreen: boolean }

export type Unresolved = { status: 'not_run'; reason: 'ref_unknown' | 'ref_stale' | 'selector_none' | 'point_outside' }

export type TargetFields = { type: string; ref?: number; selector?: string; match?: string; x?: number; y?: number }

export const FOCUSABLE = 'a[href], area[href], button, input, select, textarea, iframe, summary, [tabindex], [contenteditable]:not([contenteditable="false"])'
export const TEXT_INPUT_TYPES: ReadonlySet<string> = new Set(['text', 'search', 'email', 'tel', 'url', 'password', 'number', 'date', 'datetime-local', 'month', 'time', 'week'])

const STABLE_FRAMES = 2
const MAX_STABLE_WAIT_FRAMES = 30

export function targetOf(action: TargetFields): Target | undefined {
  if (action.ref !== undefined) return { kind: 'ref', ref: action.ref }
  if (action.selector !== undefined) return { kind: 'selector', selector: action.selector, match: action.match }
  if (action.x !== undefined && action.y !== undefined) return { kind: 'point', x: action.x, y: action.y }
  return undefined
}

export function resolveTarget(action: NativeAction): { element: Element } | Unresolved {
  const target = targetOf(action)
  switch (target?.kind) {
    case 'ref': {
      const element = refs.element(target.ref)
      if (!element?.isConnected) return { status: 'not_run', reason: 'ref_unknown' }
      const seen = refs.seenAs(target.ref)
      return seen === undefined || seen === identityOf(element) ? { element } : { status: 'not_run', reason: 'ref_stale' }
    }
    case 'selector': {
      const element = queryAll(target.selector)?.find((candidate) => target.match === undefined || hasText(candidate, target.match))
      return element === undefined ? { status: 'not_run', reason: 'selector_none' } : { element }
    }
    case 'point': {
      const element = inViewport(target) ? elementAt(target) : undefined
      return element === undefined ? { status: 'not_run', reason: 'point_outside' } : { element }
    }
    case undefined:
      return { status: 'not_run', reason: 'ref_unknown' }
  }
}

export function okAt(ready: Ready): Done {
  return ready.offscreen ? { status: 'ok', detail: 'offscreen_target' } : { status: 'ok' }
}

export function queryAll(selector: string): Element[] | undefined {
  try {
    return Array.from(document.querySelectorAll(selector))
  } catch {
    return undefined
  }
}

export function hasText(element: Element, match: string): boolean {
  if (!isElementVisible(element)) return false
  const needle = normalizeWhiteSpace(match).toLowerCase()
  return [visibleText(element), getElementAccessibleNameText(element, false)].some((text) => normalizeWhiteSpace(text).toLowerCase().includes(needle))
}

export function visibleText(element: Element): string {
  return normalizeWhiteSpace(element instanceof HTMLElement ? element.innerText : (element.textContent ?? ''))
}

export async function actionable(element: Element, action: TargetFields): Promise<Ready | NotRun> {
  const target = targetOf(action)
  const given = target?.kind === 'point' ? { x: target.x, y: target.y } : undefined
  if (!isElementVisible(element)) return { status: 'not_run', reason: 'hidden' }
  if (given === undefined) bringIntoView(element)
  if (!(await isStable(element))) return { status: 'not_run', reason: 'unstable' }
  if (isDisabled(element)) return { status: 'not_run', reason: 'disabled' }
  const point = given ?? centerOf(element)
  if (!inViewport(point)) return { element, point, offscreen: true }
  const hit = elementAt(point)
  if (hit !== undefined && isInsideScope(element, hit)) return { element, point, offscreen: false }
  const cover = hit === undefined ? undefined : coverOf(hit, element)
  const ref = cover === undefined ? undefined : refs.knownRef(cover)
  return ref === undefined ? { status: 'not_run', reason: 'covered' } : { status: 'not_run', reason: 'covered', ref_hint: ref }
}

export function bringIntoView(element: Element): void {
  const rect = element.getBoundingClientRect()
  const inside = rect.top >= 0 && rect.left >= 0 && rect.bottom <= window.innerHeight && rect.right <= window.innerWidth
  const hit = inside ? elementAt(centerOf(element)) : undefined
  if (hit !== undefined && isInsideScope(element, hit)) return
  element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
}

function centerOf(element: Element): Point {
  const rect = Array.from(element.getClientRects()).find((box) => box.width > 0 && box.height > 0) ?? element.getBoundingClientRect()
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

function inViewport(point: Point): boolean {
  return point.x >= 0 && point.y >= 0 && point.x < window.innerWidth && point.y < window.innerHeight
}

function elementAt(point: Point): Element | undefined {
  let element = document.elementFromPoint(point.x, point.y) ?? undefined
  while (element?.shadowRoot) {
    const inner = element.shadowRoot.elementFromPoint(point.x, point.y)
    if (inner === null || inner === element) break
    element = inner
  }
  return element
}

async function isStable(element: Element): Promise<boolean> {
  let last = boxKey(element)
  let unchanged = 0
  for (let frame = 0; frame < MAX_STABLE_WAIT_FRAMES; frame++) {
    await nextFrame()
    const now = boxKey(element)
    unchanged = now === last ? unchanged + 1 : 0
    if (unchanged >= STABLE_FRAMES) return true
    last = now
  }
  return false
}

function boxKey(element: Element): string {
  const rect = element.getBoundingClientRect()
  return `${rect.x},${rect.y},${rect.width},${rect.height}`
}

function isDisabled(element: Element): boolean {
  for (let node: Element | undefined = element; node !== undefined; node = parentElementOrShadowHost(node)) {
    if (getAriaDisabled(node)) return true
  }
  return false
}

function coverOf(hit: Element, target: Element): Element | undefined {
  if (isInsideScope(hit, target)) return undefined
  let cover = hit
  for (let parent = parentElementOrShadowHost(cover); parent !== undefined && !isInsideScope(parent, target); parent = parentElementOrShadowHost(parent)) cover = parent
  return cover
}
