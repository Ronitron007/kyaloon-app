import type { ObservationItem } from '../../agent-contracts'
import type { ObserveCall, ObserveParts } from '../bridge'
import { refs, type RefRegistry } from '../refs'
import { LABEL_UNITS, LANDMARK_UNITS, MAX_FRAMES, MAX_LANDMARKS, MAX_LAYER_ITEMS, MAX_LAYERS, pageString } from '../text'
import { isInsideScope } from '../vendor/playwright/injected/domUtils'
import { readAriaTree, type AriaNodeJSON, type AriaTree } from './aria'
import { readFrames } from './frames'
import { identityOf, isControl, isFormNode, mapNode, subtreeText, textItem, type Mapped, type Region } from './items'
import { anchorReader, coverage, flatText, hitAt, isLayerCandidate, layerKind, locate, reaches, textRuns, textsBox, view, viewport, type Box, type Viewport } from './layout'
import { readSignals } from './signals'
import { readStage, rememberPaymentHosts } from './stage'

type LayerParts = ObserveParts['blocking'][number]
type Layer = { parts: LayerParts; root: AriaNodeJSON; element: Element }
type Scope = { box: Box; element: Element; layer: Layer | undefined }

export function observe(call: ObserveCall): ObserveParts {
  return observeWith(call, refs)
}

export function observeWith(call: ObserveCall, registry: RefRegistry): ObserveParts {
  registry.setBase(call.ref_base)
  rememberPaymentHosts(call.payment_hosts)
  const body = document.body
  if (!body) return { stage: 'unknown', blocking: [], content: { unavailable: 'loading' }, signals: {} }
  registry.beginObserve()
  try {
    return read(body, call.payment_hosts, registry)
  } finally {
    registry.endObserve()
  }
}

function read(body: HTMLElement, paymentHosts: string[], registry: RefRegistry): ObserveParts {
  const vp = viewport()
  const tree = readAriaTree(body, registry)
  const layers = findLayers(tree, vp)
  const layerOfRoot = new Map(layers.map((layer) => [layer.root, layer]))
  const anchorOf = anchorReader(vp)
  const content: ObservationItem[] = []
  const landmarks: string[] = []
  let above = 0
  let below = 0

  const uncovered = (part: Box): boolean => {
    const hit = hitAt(part)
    return hit !== undefined && !layers.some((layer) => isInsideScope(layer.element, hit))
  }

  const toItem = (mapped: Mapped, layer: Layer | undefined): ObservationItem | undefined => {
    if (mapped.kind === 'static') return mapped.item
    const ref = registry.refFor(mapped.element)
    if (ref === undefined) return mapped.name ? { kind: 'text', text: mapped.name } : undefined
    registry.see(ref, identityOf(mapped.element))
    const pos = layer === undefined ? anchorOf(mapped.element)?.position : undefined
    const attrs = pos === undefined ? mapped.attrs : { ...mapped.attrs, pos }
    return { kind: 'element', fresh: registry.isFresh(mapped.element), ref, role: mapped.role, name: mapped.name, attrs, options: mapped.options }
  }

  const admit = (mapped: Mapped, box: Box, element: Element | undefined, layer: Layer | undefined): void => {
    const location = locate(box, vp)
    if (location.placement === 'inside') {
      const visible = element === undefined ? uncovered(location.part) : reaches(element, location.part)
      if (!visible) return
      const items = layer === undefined ? content : layer.parts.items
      if (layer !== undefined && items.length >= MAX_LAYER_ITEMS) return
      const item = toItem(mapped, layer)
      if (item !== undefined) items.push(item)
      return
    }
    if (layer !== undefined) return
    if (location.placement === 'above') above += 1
    if (location.placement === 'below') {
      below += 1
      if (mapped.kind === 'static' && mapped.item.kind === 'heading' && landmarks.length < MAX_LANDMARKS) landmarks.push(pageString(mapped.item.text, LANDMARK_UNITS))
    }
  }

  const controlAnchors = new Set<Element>()
  const findControls = (node: AriaNodeJSON | string): void => {
    if (typeof node === 'string') return
    const element = tree.elementOf(node)
    const anchor = element !== undefined && isControl(node, element) ? anchorOf(element) : undefined
    if (anchor !== undefined) controlAnchors.add(anchor.element)
    node.children?.forEach(findControls)
  }
  tree.nodes.forEach(findControls)

  const isBareBottomBar = (element: Element): boolean => {
    const anchor = anchorOf(element)
    return anchor !== undefined && anchor.bottomBar && !controlAnchors.has(anchor.element)
  }

  const visit = (node: AriaNodeJSON, scope: Scope): void => {
    const element = tree.elementOf(node)
    const box = node.box ?? scope.box
    const layer = layerOfRoot.get(node) ?? scope.layer
    const inner: Scope = { box, element: element ?? scope.element, layer }
    const region: Region = layer !== undefined ? 'layer' : isBareBottomBar(inner.element) ? 'bottom_bar' : 'content'
    if (!layerOfRoot.has(node)) {
      const mapped = mapNode(node, tree, region)
      if (mapped !== undefined) {
        admit(mapped, box, element, scope.layer)
        if (mapped.consumed) return
      }
    }
    const children = node.children ?? []
    const cuts = new Set(children.flatMap((child) => (typeof child === 'string' ? [] : (tree.elementOf(child) ?? []))))
    const runs = element !== undefined && children.some((child) => typeof child === 'string') ? textRuns(element, cuts) : []
    let next = 0
    for (const child of children) {
      if (typeof child !== 'string') {
        visit(child, inner)
        continue
      }
      const run = runs.slice(next).find((candidate) => child.includes(candidate.text))
      if (run !== undefined) next = runs.indexOf(run) + 1
      const mapped = textItem(child)
      if (mapped !== undefined) admit(mapped, (run === undefined ? undefined : textsBox(run.nodes)) ?? box, inner.element, layer)
    }
  }

  const bodyRect = body.getBoundingClientRect()
  const root: Scope = { box: { x: bodyRect.x, y: bodyRect.y, width: bodyRect.width, height: bodyRect.height }, element: body, layer: undefined }
  tree.nodes.forEach((node) => visit(node, root))

  const blocking = layers
    .filter((layer) => layer.parts.items.length > 0 || layer.parts.label !== '')
    .reverse()
    .slice(0, MAX_LAYERS)
    .map((layer) => layer.parts)
  const frames = readFrames(paymentHosts).slice(0, MAX_FRAMES)
  return {
    stage: readStage(),
    view: view(vp),
    blocking,
    content: { items: content, truncated: 0 },
    offscreen: landmarks.length > 0 ? { above, below, landmarks_below: landmarks } : { above, below },
    ...(frames.length > 0 ? { frames } : {}),
    signals: readSignals(),
  }
}

type Candidate = { node: AriaNodeJSON; element: Element; box: Box }

function findLayers(tree: AriaTree, vp: Viewport): Layer[] {
  const candidates: Candidate[] = []
  const scan = (node: AriaNodeJSON | string): void => {
    if (typeof node === 'string') return
    const element = tree.elementOf(node)
    if (element !== undefined && node.box !== undefined && isLayerCandidate(node.role, element, node.box, vp)) candidates.push({ node, element, box: node.box })
    node.children?.forEach(scan)
  }
  tree.nodes.forEach(scan)

  const contains = (outer: Candidate, inner: Candidate): boolean => outer !== inner && outer.element.contains(inner.element)
  const roots = candidates.filter((candidate) => !candidates.some((other) => contains(other, candidate)))
  return roots.map((root) => {
    const face = candidates.find((candidate) => (candidate === root || contains(root, candidate)) && !candidates.some((other) => contains(candidate, other))) ?? root
    const parts: LayerParts = {
      kind: layerKind(face.box, vp, flatText(root.element)),
      label: pageString(layerLabel(face.node), LABEL_UNITS),
      covers: coverage(face.box, vp),
      items: [],
    }
    return { parts, root: root.node, element: root.element }
  })
}

function layerLabel(node: AriaNodeJSON): string {
  if (node.name) return node.name
  const heading = findNode(node, (child) => child.role === 'heading')
  if (heading !== undefined) return heading.name || subtreeText(heading)
  const leaf = findNode(node, (child) => child.text !== undefined || (child.children === undefined && !!child.name))
  return leaf?.text ?? leaf?.name ?? firstString(node) ?? ''
}

function findNode(node: AriaNodeJSON, matches: (child: AriaNodeJSON) => boolean): AriaNodeJSON | undefined {
  for (const child of node.children ?? []) {
    if (typeof child === 'string' || isFormNode(child)) continue
    if (matches(child)) return child
    const found = findNode(child, matches)
    if (found !== undefined) return found
  }
  return undefined
}

function firstString(node: AriaNodeJSON): string | undefined {
  for (const child of node.children ?? []) {
    if (typeof child === 'string') return child
    if (isFormNode(child)) continue
    const found = firstString(child)
    if (found !== undefined) return found
  }
  return undefined
}
