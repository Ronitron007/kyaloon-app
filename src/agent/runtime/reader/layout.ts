import type { BlockingLayerPart, ObservationItemPart, ViewPart } from '../bridge'
import { computeBox, getElementComputedStyle, isElementVisible, parentElementOrShadowHost } from '../vendor/playwright/injected/domUtils'
import { getAriaRole } from '../vendor/playwright/injected/roleUtils'

type LayerKind = BlockingLayerPart['kind']
type ElementPosition = NonNullable<Extract<ObservationItemPart, { kind: 'element' }>['attrs']['pos']>

export interface Viewport {
  width: number
  height: number
}

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface Layer {
  element: Element
  part: Box
  covers: number
}

const EDGE = 2
const BAR_HEIGHT = 0.5
const FIXED_LAYER_COVERS = 30
const BANNER_COVERS = 20
const SHEET_COVERS = 60
const CENTER_TOLERANCE = 0.1
const MAX_HIT_RECTS = 3
const APP_WALL_PHRASES: readonly RegExp[] = [
  /\b(?:get|download|install|open|use|try)\b[^.!?\n]{0,30}\bapps?\b/i,
  /\bcontinue\s+(?:on|to|in|with|using)\s+(?:the\s+)?(?:mobile\s+)?(?:web|website|browser|site)\b/i,
  /(?:डाउनलोड|इंस्टॉल|प्राप्त|खोलें|पाएं)[^।\n]{0,30}ऐप|ऐप[^।\n]{0,30}(?:डाउनलोड|इंस्टॉल|प्राप्त|खोलें|पाएं)/u,
  /वेब\s*पर\s*जारी/u,
]

export function readViewport(): Viewport {
  return { width: Math.max(1, Math.round(window.innerWidth)), height: Math.max(1, Math.round(window.innerHeight)) }
}

function toBox(rect: DOMRectReadOnly): Box {
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
}

function area(box: Box): number {
  return (box.right - box.left) * (box.bottom - box.top)
}

export function intersect(box: Box, other: Box): Box | undefined {
  const part = { left: Math.max(box.left, other.left), top: Math.max(box.top, other.top), right: Math.min(box.right, other.right), bottom: Math.min(box.bottom, other.bottom) }
  return part.right > part.left && part.bottom > part.top ? part : undefined
}

export function visiblePart(box: Box, viewport: Viewport): Box | undefined {
  return intersect(box, { left: 0, top: 0, right: viewport.width, bottom: viewport.height })
}

let textRange: Range | undefined

function textBox(node: Text): Box | undefined {
  const range = (textRange ??= node.ownerDocument.createRange())
  range.selectNodeContents(node)
  const rect = range.getBoundingClientRect()
  range.setStart(node.ownerDocument, 0)
  range.collapse(true)
  return rect.width > 0 && rect.height > 0 ? toBox(rect) : undefined
}

function union(boxes: readonly (Box | undefined)[]): Box | undefined {
  return boxes.reduce<Box | undefined>((all, box) => {
    if (box === undefined) return all
    if (all === undefined) return box
    return { left: Math.min(all.left, box.left), top: Math.min(all.top, box.top), right: Math.max(all.right, box.right), bottom: Math.max(all.bottom, box.bottom) }
  }, undefined)
}

export function textsBox(nodes: readonly Text[]): Box | undefined {
  return union(nodes.map(textBox))
}

export function boxOf(element: Element): Box | undefined {
  const rect = element.getBoundingClientRect()
  if (rect.width > 0 && rect.height > 0) return toBox(rect)
  if (getElementComputedStyle(element)?.display !== 'contents') return undefined
  return union(Array.from(element.childNodes, (child) => (child instanceof Element ? boxOf(child) : child instanceof Text ? textBox(child) : undefined)))
}

function elementAt(scope: Document | ShadowRoot, box: Box): Element | null {
  return scope.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2)
}

export function elementAtCenter(part: Box): Element | null {
  return elementAt(document, part)
}

export function reachable(element: Element, part: Box, viewport: Viewport): boolean {
  const root = element.getRootNode()
  const scope = root instanceof ShadowRoot ? root : element.ownerDocument
  const hits = (box: Box) => {
    const hit = elementAt(scope, box)
    return hit !== null && (hit === element || element.contains(hit))
  }
  if (hits(part)) return true
  const rects = Array.from(element.getClientRects()).slice(0, MAX_HIT_RECTS)
  return rects.length > 1 && rects.some((rect) => {
    const piece = visiblePart(toBox(rect), viewport)
    return piece !== undefined && hits(piece)
  })
}

export function positionOf(element: Element, body: Element, viewport: Viewport): ElementPosition | undefined {
  for (let current: Element | undefined = element; current !== undefined && current !== body; current = parentElementOrShadowHost(current)) {
    const position = getElementComputedStyle(current)?.position
    if (position !== 'fixed' && position !== 'sticky') continue
    const rect = current.getBoundingClientRect()
    const isBar = rect.height <= BAR_HEIGHT * viewport.height
    if (isBar && rect.top <= EDGE) return 'sticky_top'
    if (isBar && rect.bottom >= viewport.height - EDGE) return 'sticky_bottom'
    return position === 'fixed' ? 'fixed' : undefined
  }
  return undefined
}

export function isDialog(element: Element): boolean {
  const role = getAriaRole(element)
  return role === 'dialog' || role === 'alertdialog' || element.getAttribute('aria-modal') === 'true'
}

export function coverage(part: Box, viewport: Viewport): number {
  return Math.round((100 * area(part)) / (viewport.width * viewport.height))
}

/**
 * An element is present when a reader can count it as part of the page now. A pinned element (fixed or in a bar) must
 * be in the viewport, because a parked drawer is pinned and sits outside it. An element in the page flow counts at any
 * height, but not when it sits beside the viewport.
 */
export function isPresent(element: Element, body: Element, viewport: Viewport): boolean {
  if (!isElementVisible(element)) return false
  const box = boxOf(element)
  if (box === undefined) return false
  if (positionOf(element, body, viewport) !== undefined) return visiblePart(box, viewport) !== undefined
  return box.right > 0 && box.left < viewport.width
}

function shownLayer(element: Element, viewport: Viewport): Layer | undefined {
  if (!computeBox(element).visible) return undefined
  const box = boxOf(element)
  const part = box && visiblePart(box, viewport)
  if (part === undefined) return undefined
  return { element, part, covers: coverage(part, viewport) }
}

function stackLevel(element: Element, body: Element): number {
  if (element.matches(':modal, :popover-open')) return Number.POSITIVE_INFINITY
  let level = 0
  for (let current: Element | undefined = element; current !== undefined && current !== body; current = parentElementOrShadowHost(current)) {
    const style = getElementComputedStyle(current)
    if (style !== undefined && style.position !== 'static' && style.zIndex !== 'auto') level = Number.parseInt(style.zIndex, 10) || 0
  }
  return level
}

function topFirst(body: Element): (a: Layer, b: Layer) => number {
  return (a, b) => {
    const levelA = stackLevel(a.element, body)
    const levelB = stackLevel(b.element, body)
    if (levelA !== levelB) return levelA > levelB ? -1 : 1
    return a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1
  }
}

export function findLayers(body: Element, viewport: Viewport): Layer[] {
  const dialogs: Layer[] = []
  const fixed: Layer[] = []
  const pageSize = body.getElementsByTagName('*').length
  const holdsThePage = (element: Element) => element.getElementsByTagName('*').length * 2 > pageSize
  const visit = (element: Element, inDialog: boolean, inFixed: boolean) => {
    const style = getElementComputedStyle(element)
    if (style?.display === 'none') return
    let dialog = inDialog
    let pinned = inFixed
    const dialogLayer = inDialog || !isDialog(element) ? undefined : shownLayer(element, viewport)
    if (dialogLayer !== undefined) {
      dialogs.push(dialogLayer)
      dialog = true
    }
    if (!dialog && !inFixed && element !== body && style?.position === 'fixed' && style.pointerEvents !== 'none' && !holdsThePage(element)) {
      const fixedLayer = shownLayer(element, viewport)
      if (fixedLayer !== undefined && fixedLayer.covers >= FIXED_LAYER_COVERS) {
        fixed.push(fixedLayer)
        pinned = true
      }
    }
    for (let child = element.firstElementChild; child !== null; child = child.nextElementSibling) visit(child, dialog, pinned)
    for (let child = element.shadowRoot?.firstElementChild ?? null; child !== null; child = child.nextElementSibling) visit(child, dialog, pinned)
  }
  visit(body, false, false)
  const standalone = fixed.filter((layer) => !dialogs.some((inner) => layer.element.contains(inner.element)))
  return [...dialogs, ...standalone].sort(topFirst(body))
}

export function layerOf<T>(element: Element, layers: ReadonlyMap<Element, T>): T | undefined {
  for (let current: Element | undefined = element; current !== undefined; current = parentElementOrShadowHost(current)) {
    const layer = layers.get(current)
    if (layer !== undefined) return layer
  }
  return undefined
}

function isCentered(part: Box, viewport: Viewport): boolean {
  const dx = Math.abs((part.left + part.right) / 2 - viewport.width / 2)
  const dy = Math.abs((part.top + part.bottom) / 2 - viewport.height / 2)
  return dx <= CENTER_TOLERANCE * viewport.width && dy <= CENTER_TOLERANCE * viewport.height
}

export function layerKind(layer: Layer, viewport: Viewport, text: string): LayerKind {
  if (APP_WALL_PHRASES.some((phrase) => phrase.test(text))) return 'app_wall'
  const atTop = layer.part.top <= EDGE
  const atBottom = layer.part.bottom >= viewport.height - EDGE
  if (layer.covers < BANNER_COVERS && atTop !== atBottom) return 'banner'
  if (atBottom && !atTop && layer.covers < SHEET_COVERS) return 'bottom_sheet'
  if (isCentered(layer.part, viewport)) return 'modal'
  return 'overlay'
}

export function readView(viewport: Viewport): ViewPart {
  const scroller = document.scrollingElement ?? document.documentElement
  const height = Math.max(scroller.scrollHeight, viewport.height)
  const range = height - viewport.height
  const top = Math.min(Math.max(window.scrollY, 0), range)
  const screens = Math.max(1, Math.ceil((height - 1) / viewport.height))
  const screen = top >= range - 1 ? screens : Math.min(screens, Math.round(top / viewport.height) + 1)
  const scrolled = range <= 0 ? 0 : Math.round((100 * top) / range)
  return { screen, screens, width: viewport.width, height: viewport.height, scrolled }
}
