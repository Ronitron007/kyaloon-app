import { readAriaTree } from '../../../src/agent/runtime/reader/aria'
import { RefRegistry } from '../../../src/agent/runtime/refs'
import type { AriaNode } from '../../../src/agent/runtime/vendor/playwright/isomorphic/ariaSnapshot'

function collect(node: AriaNode, found: string[]): void {
  for (const child of node.children) {
    if (typeof child === 'string') {
      found.push(child)
    } else {
      found.push(child.name)
      collect(child, found)
    }
  }
}

// Every string of the aria tree: the text children and the names.
const api = {
  treeStrings(): string[] {
    const registry = new RefRegistry()
    registry.setBase(0)
    const found: string[] = []
    collect(readAriaTree(document.body, registry).root, found)
    return found
  },
}

declare global {
  var __kyAria: typeof api | undefined
}

globalThis.__kyAria = api
