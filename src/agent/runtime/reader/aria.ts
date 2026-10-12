import type { RefRegistry } from '../refs'
import { generateAriaTree, renderAriaTreeAsJSON } from '../vendor/playwright/injected/ariaSnapshot'
import type { AriaNodeJSON } from '../vendor/playwright/isomorphic/ariaSnapshot'

export type { AriaNodeJSON }

export type AriaTree = {
  nodes: AriaNodeJSON[]
  elementOf(node: AriaNodeJSON): Element | undefined
}

const AI_WITH_BOXES = { mode: 'ai', boxes: true } as const

export function readAriaTree(root: Element, registry: RefRegistry): AriaTree {
  const snapshot = generateAriaTree(root, AI_WITH_BOXES)
  for (const { element } of snapshot.info.values()) registry.notice(element)
  const { json } = renderAriaTreeAsJSON(snapshot, AI_WITH_BOXES)
  return {
    nodes: json,
    elementOf: (node) => (node.ref === undefined ? undefined : snapshot.info.get(node.ref)?.element),
  }
}
