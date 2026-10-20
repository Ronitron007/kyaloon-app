import { describe, expect, it } from 'vitest'
import type { AriaSnapshot } from '../vendor/playwright/injected/ariaSnapshot'
import { distillAriaSnapshot } from '../vendor/playwright/injected/ariaSnapshotDistiller'
import type { AriaNode } from '../vendor/playwright/isomorphic/ariaSnapshot'

function generic(ref: string, cursor: string, children: AriaNode['children'], role: AriaNode['role'] = 'generic'): AriaNode {
  return { role, name: '', ref, children, props: {}, box: { visible: true, inline: false, cursor }, receivesPointerEvents: true }
}

function distilled(nodes: AriaNode[]): Array<[string, string]> {
  const root: AriaNode = { role: 'fragment', name: '', children: nodes, props: {}, box: { visible: true, inline: false }, receivesPointerEvents: true }
  const snapshot: AriaSnapshot = { root, info: new Map(), refs: new Map(), iframeRefs: [] }
  distillAriaSnapshot(snapshot, { mode: 'ai' })
  const kept: Array<[string, string]> = []
  const walk = (node: AriaNode | string): void => {
    if (typeof node === 'string') return
    if (node.ref !== undefined) kept.push([node.ref, node.children.filter((child) => typeof child === 'string').join(' ')])
    node.children.forEach(walk)
  }
  root.children.forEach(walk)
  return kept
}

describe('distillAriaSnapshot in ai mode', () => {
  it('keeps the node and the ref of a text leaf where the pointer cursor starts, also when a nameless wrapper holds only that leaf', () => {
    expect(distilled([generic('wrapper', 'auto', [generic('see-all', 'pointer', ['See all'])])])).toEqual([['see-all', 'See all']])
  })

  it('still puts the text of a leaf that only inherits the pointer cursor into its click target', () => {
    expect(distilled([generic('card', 'pointer', [generic('name', 'pointer', ['Whey Protein'])])])).toEqual([['card', 'Whey Protein']])
  })

  it('puts the text of a click target leaf into its wrapper when a link or a button holds the wrapper', () => {
    for (const role of ['link', 'button'] as const) {
      expect(distilled([generic('control', 'auto', [generic('wrapper', 'auto', [generic('buy', 'pointer', ['Buy'])])], role)])).toEqual([
        ['control', ''],
        ['wrapper', 'Buy'],
      ])
    }
  })
})
