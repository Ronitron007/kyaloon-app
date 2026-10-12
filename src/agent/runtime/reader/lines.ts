import { getElementComputedStyle, parentElementOrShadowHost } from '../vendor/playwright/injected/domUtils'
import { normalizeWhiteSpace } from '../vendor/playwright/isomorphic/stringUtils'
import { fieldClassOf, isSecretField } from './fields'

/** One line of visible text, with the text nodes that make it. */
export interface TextLine {
  text: string
  nodes: readonly Text[]
}

/**
 * Elements whose text is not page text. A field is left out because its value is not text and can be a secret
 * (spec 5.4): the reads never show a value of a field. A select is left out with its option list.
 */
const SKIPPED: ReadonlySet<string> = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'input',
  'textarea',
  'select',
  'option',
  'optgroup',
  'datalist',
  'iframe',
  'object',
  'embed',
  'canvas',
  'video',
  'audio',
  'svg',
])

function isInline(display: string): boolean {
  return display.startsWith('inline') || display === 'contents' || display.startsWith('ruby')
}

// The text of an element shows when its visibility is visible and it has a box (not inside a closed details element).
// A `display: contents` element has no box of its own, but its text shows.
function showsText(element: Element): boolean {
  const style = getElementComputedStyle(element)
  if (style === undefined) return true
  return style.visibility === 'visible' && (style.display === 'contents' || element.checkVisibility())
}

// An editable element that holds a secret (an OTP box made of a div) shows its value as text, so it is left out too.
function isSecretEditable(element: Element): boolean {
  return element instanceof HTMLElement && element.hasAttribute('contenteditable') && element.isContentEditable && isSecretField(fieldClassOf(element))
}

function isHidden(element: Element): boolean {
  return SKIPPED.has(element.localName) || isSecretEditable(element)
}

/** True when the element, or an element that holds it, is a field, an option list or a secret editable element. */
function insideHidden(element: Element): boolean {
  for (let current: Element | undefined = element; current !== undefined; current = parentElementOrShadowHost(current)) {
    if (isHidden(current)) return true
  }
  return false
}

function childrenOf(element: Element): readonly Node[] {
  if (element instanceof HTMLSlotElement) {
    const assigned = element.assignedNodes({ flatten: true })
    if (assigned.length > 0) return assigned
  }
  return Array.from((element.shadowRoot ?? element).childNodes)
}

/**
 * The visible text under `root` in reading order (the flat tree), one line per block. A `display: none` subtree and
 * text with `visibility: hidden` are left out. `skip` leaves out more subtrees.
 */
export function textLines(root: Element, skip?: (element: Element, style: CSSStyleDeclaration) => boolean): TextLine[] {
  const lines: TextLine[] = []
  let parts: string[] = []
  let nodes: Text[] = []
  const flush = () => {
    const text = normalizeWhiteSpace(parts.join(''))
    if (text !== '') lines.push({ text, nodes })
    parts = []
    nodes = []
  }
  const visit = (node: Node, parent: Element) => {
    if (node instanceof Text) {
      if (showsText(node.parentElement ?? parent)) {
        parts.push(node.data)
        nodes.push(node)
      }
      return
    }
    if (!(node instanceof Element) || isHidden(node)) return
    const style = getElementComputedStyle(node)
    if (style === undefined || style.display === 'none' || skip?.(node, style) === true) return
    if (node.localName === 'br') return flush()
    const block = !isInline(style.display)
    if (block) flush()
    for (const child of childrenOf(node)) visit(child, node)
    if (block) flush()
  }
  // A root inside a field gives no line: a read of a text area or of a secret editable element shows nothing.
  if (insideHidden(root)) return lines
  for (const child of childrenOf(root)) visit(child, root)
  flush()
  return lines
}

/** The first line under `root` that holds `text`, without case, with one space for each white space run. */
export function findLine(root: Element, text: string): TextLine | undefined {
  const wanted = normalizeWhiteSpace(text).toLowerCase()
  return textLines(root).find((line) => line.text.toLowerCase().includes(wanted))
}
