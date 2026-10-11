import type { RefRegistry } from '../refs'
import { generateAriaTree } from '../vendor/playwright/injected/ariaSnapshot'
import { setGlobalOptions } from '../vendor/playwright/injected/domUtils'
import type { AriaNode } from '../vendor/playwright/isomorphic/ariaSnapshot'

setGlobalOptions({ browserNameForWorkarounds: 'webkit' })

export interface AriaRead {
  root: AriaNode
  names: WeakMap<AriaNode, string>
}

export function readAriaTree(body: HTMLElement, registry: RefRegistry): AriaRead {
  const names = new WeakMap<AriaNode, string>()
  const snapshot = generateAriaTree(body, {
    mode: 'ai',
    boxes: true,
    refFor: (node, element) => {
      names.set(node, node.name)
      return registry.refFor(element)
    },
  })
  return { root: snapshot.root, names }
}
