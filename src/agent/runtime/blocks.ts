import { isField } from './reader/fields'
import { normalizeWhiteSpace } from './text'
import { elementSafeTagName, parentElementOrShadowHost } from './vendor/playwright/injected/domUtils'

export type Block = { element: Element; text: string; heading: boolean; nodes: Text[] }

const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'IFRAME', 'FRAME', 'OBJECT', 'EMBED', 'CANVAS', 'SVG', 'VIDEO', 'AUDIO'])

/**
 * The one text walker of the runtime: every read and every text match goes through it. A field gives no text, and a
 * root inside a field gives no block, so a value never reaches the model as page text and a guess never matches one.
 * The reader shows a value through the field path only, masked when it is a secret (spec 5.4).
 */
export function textBlocks(root: Element, skip: (element: Element) => boolean = () => false): Block[] {
  const blocks: Block[] = []
  if (insideField(root)) return blocks
  let owner = root
  let parts: string[] = []
  let nodes: Text[] = []
  const flush = (): void => {
    const text = normalizeWhiteSpace(parts.join(''))
    if (text) blocks.push({ element: owner, text, heading: isHeading(owner), nodes })
    parts = []
    nodes = []
  }
  const visit = (node: Node, visible: boolean): void => {
    if (node instanceof Text) {
      if (visible && node.data) {
        parts.push(node.data)
        nodes.push(node)
      }
      return
    }
    if (!(node instanceof Element)) return
    const tag = elementSafeTagName(node)
    if (SKIPPED_TAGS.has(tag) || isField(node) || skip(node)) return
    if (tag === 'BR') {
      flush()
      return
    }
    const style = getComputedStyle(node)
    if (style.display === 'none') return
    const block = !style.display.startsWith('inline') && style.display !== 'contents'
    const outer = owner
    if (block) {
      flush()
      owner = node
    }
    for (const child of childrenOf(node)) visit(child, style.visibility === 'visible')
    if (block) {
      flush()
      owner = outer
    }
  }
  visit(root, true)
  flush()
  return blocks
}

export function findText(root: Element, text: string): Block | undefined {
  const needle = normalizeWhiteSpace(text).toLowerCase()
  return textBlocks(root).find((block) => block.text.toLowerCase().includes(needle))
}

export function textOf(root: Element): string {
  return textBlocks(root)
    .map((block) => block.text)
    .join(' ')
}

export function pageRoot(): Element {
  return document.body ?? document.documentElement
}

function insideField(element: Element): boolean {
  for (let node: Element | undefined = element; node !== undefined; node = parentElementOrShadowHost(node)) {
    if (isField(node)) return true
  }
  return false
}

function isHeading(element: Element): boolean {
  return /^H[1-6]$/.test(elementSafeTagName(element)) || element.getAttribute('role') === 'heading'
}

function childrenOf(element: Element): Iterable<Node> {
  if (element.shadowRoot) return element.shadowRoot.childNodes
  if (element instanceof HTMLSlotElement) {
    const assigned = element.assignedNodes({ flatten: true })
    return assigned.length > 0 ? assigned : element.childNodes
  }
  return element.childNodes
}
