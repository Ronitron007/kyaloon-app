import type { Action } from '../../agent-contracts'
import { boxOf, readViewport, visiblePart, type Box } from '../reader/layout'
import { textLines } from '../reader/lines'
import type { RefRegistry } from '../refs'
import { checkElementIsStable, elementState, expectHitTarget, retarget } from '../vendor/playwright/injected/actionability'
import { getElementComputedStyle, isElementVisible, parentElementOrShadowHost } from '../vendor/playwright/injected/domUtils'
import { normalizeWhiteSpace } from '../vendor/playwright/isomorphic/stringUtils'
import { nextFrame } from './wait'

export interface TargetFields {
  ref?: number
  selector?: string
  match?: string
  x?: number
  y?: number
}

export type TargetReason = 'ref_unknown' | 'selector_none' | 'point_outside'
export type Resolved = { element: Element } | { reason: TargetReason; detail?: string }

export interface Point {
  x: number
  y: number
}

/** The checks of spec 5.5 that an action needs. A pointer action also needs the hit test. */
export type Check = 'stable' | 'enabled' | 'editable' | 'hit'

export type NotReadyReason = 'hidden' | 'unstable' | 'disabled' | 'not_editable' | 'covered' | 'ref_stale'

export interface Ready {
  /** The point of the pointer events: the center of the visible part, or the element center when it is outside the viewport. */
  point: Point
  /** The element under the point that gets the events: the target or a node inside it. */
  hit: Element
  offscreen: boolean
}

export type Readiness = Ready | { reason: NotReadyReason; refHint?: number }

const STABLE_FRAMES = 2
// Half a pixel of tolerance, because box edges can have fractions of a pixel.
const EDGE_TOLERANCE = 0.5
// A sheet that slides in moves for a few hundred milliseconds. The check waits that long for two still frames.
const STABLE_WAIT_MS = 1000
const MAX_HIT_RECTS = 3

/** The target fields of an action, read from the JSON object that the Worker sent. */
export function targetFields(action: Action): TargetFields {
  if (action.type === 'find_elements') return {}
  return {
    ref: 'ref' in action ? action.ref : undefined,
    selector: 'selector' in action ? action.selector : undefined,
    match: 'match' in action ? action.match : undefined,
    x: 'x' in action ? action.x : undefined,
    y: 'y' in action ? action.y : undefined,
  }
}

export function hasTarget(target: TargetFields): boolean {
  return target.ref !== undefined || target.selector !== undefined || (target.x !== undefined && target.y !== undefined)
}

function selectAll(selector: string): Element[] | undefined {
  try {
    return Array.from(document.querySelectorAll(selector))
  } catch {
    return undefined
  }
}

/**
 * The text that the element shows, as the reads see it: no field value and no option list (reader/lines.ts).
 * A hidden element shows none.
 */
export function visibleText(element: Element): string {
  if (!isElementVisible(element)) return ''
  return textLines(element)
    .map((line) => line.text)
    .join(' ')
}

/** The elements of the selector whose visible text holds `match` (case-insensitive). Without `match`, all of them. */
export function matchingElements(selector: string, match: string | undefined): Element[] | undefined {
  const all = selectAll(selector)
  if (all === undefined || match === undefined) return all
  const wanted = normalizeWhiteSpace(match).toLowerCase()
  return all.filter((element) => visibleText(element).toLowerCase().includes(wanted))
}

function elementAtPoint(x: number, y: number): Element | undefined {
  let element = document.elementFromPoint(x, y)
  // A point in an open shadow tree hits its host first. The target is the element inside the tree.
  while (element?.shadowRoot) {
    const inner = element.shadowRoot.elementFromPoint(x, y)
    if (inner === null || inner === element) break
    element = inner
  }
  return element ?? undefined
}

/**
 * The element of a target (spec 5.5): the registry element of a `ref`, the first element of a `selector` whose visible
 * text holds `match`, or the element at a point in the viewport. A ref of another document, or of an element that left
 * the page, matches nothing.
 */
export function resolveTarget(action: Action, registry: RefRegistry): Resolved {
  const target = targetFields(action)
  if (target.ref !== undefined) {
    const element = registry.element(target.ref)
    return element !== undefined && element.isConnected ? { element } : { reason: 'ref_unknown' }
  }
  if (target.selector !== undefined) {
    const found = matchingElements(target.selector, target.match)
    if (found === undefined) return { reason: 'selector_none', detail: 'selector_invalid' }
    const element = found[0]
    return element === undefined ? { reason: 'selector_none' } : { element }
  }
  if (target.x !== undefined && target.y !== undefined) {
    const viewport = readViewport()
    const element = target.x < viewport.width && target.y < viewport.height ? elementAtPoint(target.x, target.y) : undefined
    return element === undefined ? { reason: 'point_outside' } : { element }
  }
  return { reason: 'ref_unknown' }
}

/** The part of the viewport where the element can show: the viewport, cut by each parent box that clips its content. */
function shownBounds(element: Element): Box {
  const viewport = readViewport()
  let bounds: Box = { left: 0, top: 0, right: viewport.width, bottom: viewport.height }
  for (let current = parentElementOrShadowHost(element); current !== undefined; current = parentElementOrShadowHost(current)) {
    if (current === document.documentElement) break
    const style = getElementComputedStyle(current)
    if (style === undefined || (style.overflowX === 'visible' && style.overflowY === 'visible')) continue
    if (style.display === 'inline' || style.display === 'contents') continue
    const rect = current.getBoundingClientRect()
    const left = rect.left + current.clientLeft
    const top = rect.top + current.clientTop
    bounds = {
      left: Math.max(bounds.left, left),
      top: Math.max(bounds.top, top),
      right: Math.min(bounds.right, left + current.clientWidth),
      bottom: Math.min(bounds.bottom, top + current.clientHeight),
    }
  }
  return bounds
}

/**
 * Ruling PB-27, the `scrollIntoViewIfNeeded(true)` rule: no scroll when the element is fully in view. Else the scroll
 * centers the element only on the axis where it is not fully in view, so a page never moves sideways for nothing.
 */
export function scrollIntoViewIfNeeded(element: Element): void {
  const rect = element.getBoundingClientRect()
  const shown = shownBounds(element)
  const vertical = rect.top >= shown.top - EDGE_TOLERANCE && rect.bottom <= shown.bottom + EDGE_TOLERANCE
  const horizontal = rect.left >= shown.left - EDGE_TOLERANCE && rect.right <= shown.right + EDGE_TOLERANCE
  if (vertical && horizontal) return
  element.scrollIntoView({ block: vertical ? 'nearest' : 'center', inline: horizontal ? 'nearest' : 'center', behavior: 'instant' })
}

async function waitStable(element: Element): Promise<'stable' | 'unstable' | 'detached'> {
  const start = performance.now()
  do {
    const result = await checkElementIsStable(element, STABLE_FRAMES, nextFrame)
    if (result === 'error:notconnected') return 'detached'
    if (result) return 'stable'
  } while (performance.now() - start < STABLE_WAIT_MS)
  return 'unstable'
}

function center(box: Box): Point {
  return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }
}

/** The points to test: the center of the visible part, then the centers of the first line boxes of a wrapped element. */
function hitPoints(element: Element, part: Box): Point[] {
  const viewport = readViewport()
  const rects = Array.from(element.getClientRects()).slice(0, MAX_HIT_RECTS)
  const pieces = rects.length > 1 ? rects.map((rect) => visiblePart({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }, viewport)) : []
  return [center(part), ...pieces.filter((piece): piece is Box => piece !== undefined).map(center)]
}

function deepestAt(point: Point, target: Element): Element {
  const hit = elementAtPoint(point.x, point.y)
  return hit !== undefined && (hit === target || target.contains(hit)) ? hit : target
}

/** The first element of the cover, from the hit element up, that has a ref. A parent of the target is no cover. */
function coverRef(hitParents: readonly Element[], target: Element, registry: RefRegistry): number | undefined {
  for (const element of hitParents) {
    if (element.contains(target)) return undefined
    const ref = registry.existingRef(element)
    if (ref !== undefined) return ref
  }
  return undefined
}

/**
 * Spec 5.5: scroll the element into view (center) when it is not fully visible, then check that it is visible, stable
 * for 2 animation frames, enabled and not covered, as the action needs. An element that stays outside the viewport
 * gets no hit test.
 */
export async function makeReady(element: Element, checks: ReadonlySet<Check>, registry: RefRegistry): Promise<Readiness> {
  scrollIntoViewIfNeeded(element)
  if (!element.isConnected) return { reason: 'ref_stale' }
  if (!elementState(element, 'visible').matches) return { reason: 'hidden' }
  if (checks.has('stable')) {
    const stable = await waitStable(element)
    if (stable === 'detached') return { reason: 'ref_stale' }
    if (stable === 'unstable') return { reason: 'unstable' }
  }
  if (checks.has('enabled') && !elementState(element, 'enabled').matches) return { reason: 'disabled' }
  if (checks.has('editable')) {
    const editable = elementState(element, 'editable')
    if (editable.received === 'disabled') return { reason: 'disabled' }
    if (!editable.matches) return { reason: 'not_editable' }
  }
  const box = boxOf(element)
  if (box === undefined) return { reason: 'hidden' }
  const part = visiblePart(box, readViewport())
  if (part === undefined) return { point: center(box), hit: element, offscreen: true }
  if (!checks.has('hit')) return { point: center(part), hit: element, offscreen: false }
  const target = retarget(element, 'button-link') ?? element
  let cover: readonly Element[] | undefined
  for (const point of hitPoints(element, part)) {
    const result = expectHitTarget(point, target)
    if (result === 'done') return { point, hit: deepestAt(point, element), offscreen: false }
    cover ??= result.hitParents
  }
  const refHint = cover === undefined ? undefined : coverRef(cover, target, registry)
  return refHint === undefined ? { reason: 'covered' } : { reason: 'covered', refHint }
}
