import type { ElementPosition, LayerKind } from '../../agent-contracts'
import { normalizeWhiteSpace } from '../text'
import { elementSafeTagName, isElementVisible, isInsideScope, parentElementOrShadowHost } from '../vendor/playwright/injected/domUtils'
import { isElementHiddenForAria } from '../vendor/playwright/injected/roleUtils'

export type Box = { x: number; y: number; width: number; height: number }
export type TextRun = { text: string; nodes: Text[] }
export type Viewport = { width: number; height: number }
export type View = { screen: number; screens: number; width: number; height: number; scrolled: number }
export type Location = { placement: 'inside'; part: Box } | { placement: 'above' | 'below' | 'aside' }

const CODE_TAGS = new Set(['SCRIPT', 'STYLE'])

export function scroller(): Element {
  return document.scrollingElement ?? document.documentElement
}

export function viewport(): Viewport {
  return { width: Math.max(1, window.innerWidth), height: Math.max(1, window.innerHeight) }
}

export function view(vp: Viewport): View {
  const total = Math.max(scroller().scrollHeight, vp.height)
  const top = Math.max(0, window.scrollY)
  const screens = Math.max(1, Math.ceil(total / vp.height))
  const screen = Math.min(screens, Math.floor((top + 0.5) / vp.height) + 1)
  const range = total - vp.height
  const scrolled = range <= 0 ? 0 : clampPercent((top / range) * 100)
  return { screen, screens, width: vp.width, height: vp.height, scrolled }
}

export function locate(box: Box, vp: Viewport): Location {
  if (box.width <= 0 || box.height <= 0) return { placement: 'aside' }
  const part = visiblePart(box, vp)
  if (part) return { placement: 'inside', part }
  if (box.y + box.height <= 0) return { placement: 'above' }
  if (box.y >= vp.height) return { placement: 'below' }
  return { placement: 'aside' }
}

export function textRuns(element: Element, cuts: ReadonlySet<Element>): TextRun[] {
  let current: Text[] = []
  const runs = [current]
  const walk = (parent: Node, shown: boolean): void => {
    for (let child = parent.firstChild; child !== null; child = child.nextSibling) {
      if (child instanceof Text) {
        if (shown) current.push(child)
      } else if (child instanceof Element) {
        if (cuts.has(child)) runs.push((current = []))
        else walkElement(child)
      }
    }
  }
  const walkElement = (el: Element): void => {
    const shown = !isElementHiddenForAria(el) || isElementVisible(el)
    walk(el, shown)
    if (el.shadowRoot !== null) walk(el.shadowRoot, shown)
  }
  walkElement(element)
  return runs.map((nodes) => ({ text: normalizeWhiteSpace(nodes.map((node) => node.data).join('')), nodes })).filter((run) => run.text !== '')
}

let textRange: Range | undefined

export function textsBox(nodes: readonly Text[]): Box | undefined {
  return nodes.reduce<Box | undefined>((union, node) => join(union, textBox(node)), undefined)
}

function textBox(node: Text): Box | undefined {
  const range = (textRange ??= document.createRange())
  range.selectNodeContents(node)
  const rect = range.getBoundingClientRect()
  range.setStart(document, 0)
  range.collapse(true)
  return rect.width > 0 && rect.height > 0 ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : undefined
}

function join(a: Box | undefined, b: Box | undefined): Box | undefined {
  if (a === undefined) return b
  if (b === undefined) return a
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y }
}

export function coverage(box: Box, vp: Viewport): number {
  const part = visiblePart(box, vp)
  return part ? clampPercent((part.width * part.height * 100) / (vp.width * vp.height)) : 0
}

export function elementAt(point: { x: number; y: number }): Element | undefined {
  let element = document.elementFromPoint(point.x, point.y) ?? undefined
  while (element?.shadowRoot) {
    const inner = element.shadowRoot.elementFromPoint(point.x, point.y)
    if (inner === null || inner === element) break
    element = inner
  }
  return element
}

export function flatChildren(element: Element): Iterable<Node> {
  if (element.shadowRoot) return element.shadowRoot.childNodes
  if (element instanceof HTMLSlotElement) {
    const assigned = element.assignedNodes({ flatten: true })
    return assigned.length > 0 ? assigned : element.childNodes
  }
  return element.childNodes
}

export function flatParent(element: Element): Element | undefined {
  return element.assignedSlot ?? parentElementOrShadowHost(element)
}

export function flatText(node: Node): string {
  if (node instanceof Text) return node.data
  if (!(node instanceof Element) || CODE_TAGS.has(elementSafeTagName(node))) return ''
  return Array.from(flatChildren(node), flatText).join('')
}

export function queryAllDeep(selector: string, root: Document | ShadowRoot = document): Element[] {
  const found = Array.from(root.querySelectorAll(selector))
  for (const element of root.querySelectorAll('*')) {
    if (element.shadowRoot) found.push(...queryAllDeep(selector, element.shadowRoot))
  }
  return found
}

export function hitAt(part: Box): Element | undefined {
  return elementAt({ x: part.x + part.width / 2, y: part.y + part.height / 2 })
}

export function reaches(element: Element, part: Box): boolean {
  return isInsideScope(element, hitAt(part))
}

export function isLayerCandidate(role: string, element: Element, box: Box, vp: Viewport): boolean {
  if (role === 'dialog' || role === 'alertdialog') return true
  if (element.getAttribute('aria-modal')?.toLowerCase() === 'true') return true
  return getComputedStyle(element).position === 'fixed' && coverage(box, vp) >= 30
}

export const APP_WALL = /\b(get|download|open|install)\b[^.]{0,40}\bapp\b|\bcontinue (on|in) (the )?(web|browser|website)\b|ऐप डाउनलोड|ऐप में खोल|ऐप पाएं|ऐप प्राप्त|वेब पर जारी/i

export function layerKind(box: Box, vp: Viewport, text: string): LayerKind {
  if (APP_WALL.test(text)) return 'app_wall'
  const covers = coverage(box, vp)
  const atTop = box.y <= 1
  const atBottom = box.y + box.height >= vp.height - 1
  if (covers < 20 && (atTop || atBottom)) return 'banner'
  if (atBottom && covers < 60) return 'bottom_sheet'
  if (!atTop && !atBottom) return 'modal'
  return 'overlay'
}

export type Anchor = { element: Element; position: ElementPosition; bottomBar: boolean }

export function anchorReader(vp: Viewport): (element: Element) => Anchor | undefined {
  const cache = new Map<Element, Anchor | undefined>()
  return (element) => {
    const chain: Element[] = []
    let found: Anchor | undefined
    for (let node: Element | undefined = element; node && node !== document.body; node = parentElementOrShadowHost(node)) {
      if (cache.has(node)) {
        found = cache.get(node)
        break
      }
      chain.push(node)
      const style = getComputedStyle(node)
      if (style.position === 'fixed' || style.position === 'sticky') {
        const position = anchoredPosition(node.getBoundingClientRect(), vp)
        found = { element: node, position, bottomBar: position === 'sticky_bottom' && (style.position === 'fixed' || style.bottom !== 'auto') }
        break
      }
    }
    for (const node of chain) cache.set(node, found)
    return found
  }
}

function visiblePart(box: Box, vp: Viewport): Box | undefined {
  const left = Math.max(box.x, 0)
  const top = Math.max(box.y, 0)
  const right = Math.min(box.x + box.width, vp.width)
  const bottom = Math.min(box.y + box.height, vp.height)
  if (right <= left || bottom <= top) return undefined
  return { x: left, y: top, width: right - left, height: bottom - top }
}

function anchoredPosition(rect: DOMRect, vp: Viewport): ElementPosition {
  const center = rect.top + rect.height / 2
  if (center < vp.height * 0.3) return 'sticky_top'
  if (center > vp.height * 0.7) return 'sticky_bottom'
  return 'fixed'
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)))
}
