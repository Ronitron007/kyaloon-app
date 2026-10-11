import { generateAriaTree, renderAriaTreeAsJSON } from '../vendor/playwright/injected/ariaSnapshot'
import type { AriaNodeJSON } from '../vendor/playwright/isomorphic/ariaSnapshot'

export type { AriaNodeJSON }

export type AriaTree = {
  nodes: AriaNodeJSON[]
  elementOf(node: AriaNodeJSON): Element | undefined
}

const AI_WITH_BOXES = { mode: 'ai', boxes: true } as const

export function readAriaTree(root: Element): AriaTree {
  const snapshot = generateAriaTree(root, AI_WITH_BOXES)
  const { json } = renderAriaTreeAsJSON(snapshot, AI_WITH_BOXES)
  return {
    nodes: json,
    elementOf: (node) => (node.ref === undefined ? undefined : snapshot.info.get(node.ref)?.element),
  }
}

export function refOf(node: AriaNodeJSON): number | undefined {
  return node.ref === undefined ? undefined : Number(node.ref)
}
