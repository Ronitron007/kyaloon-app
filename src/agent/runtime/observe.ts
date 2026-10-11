import type { BlockingLayerPart, ObservationItemPart, ObserveCall, ObserveParts, OffscreenPart } from './bridge'
import { readAriaTree } from './reader/aria'
import { collectItems, type Candidate } from './reader/items'
import {
  boxOf,
  elementAtCenter,
  findLayers,
  intersect,
  layerKind,
  layerOf,
  positionOf,
  reachable,
  readView,
  readViewport,
  visiblePart,
  type Box,
  type Layer,
  type Viewport,
} from './reader/layout'
import { documentRefs, type RefRegistry } from './refs'
import { LABEL_UNITS, pageString } from './text'
import { beginAriaCaches, endAriaCaches, getElementAccessibleNameText } from './vendor/playwright/injected/roleUtils'

const MAX_LAYERS = 8
const MAX_LAYER_ITEMS = 30
const MAX_LANDMARKS = 5

interface LayerGroup {
  layer: Layer
  items: Candidate[]
  texts: string[]
}

function itemText(item: ObservationItemPart): string {
  return item.kind === 'element' ? item.name : item.text
}

function layerLabel(group: LayerGroup): string {
  const name = getElementAccessibleNameText(group.layer.element, false)
  if (name.trim() !== '') return pageString(name, LABEL_UNITS)
  const first = group.items.find(({ item }) => item.kind === 'heading') ?? group.items.find(({ item }) => itemText(item) !== '')
  return first === undefined ? '' : pageString(itemText(first.item), LABEL_UNITS)
}

function layerPart(group: LayerGroup, viewport: Viewport): BlockingLayerPart {
  const label = layerLabel(group)
  return {
    kind: layerKind(group.layer, viewport, [label, ...group.texts].join(' ')),
    label,
    covers: group.layer.covers,
    items: group.items.slice(0, MAX_LAYER_ITEMS).map(({ item }) => item),
  }
}

function withPosition(item: ObservationItemPart, element: Element, body: Element, viewport: Viewport): ObservationItemPart {
  if (item.kind !== 'element') return item
  const pos = positionOf(element, body, viewport)
  return pos === undefined ? item : { ...item, attrs: { ...item.attrs, pos } }
}

function readPage(body: HTMLElement, registry: RefRegistry): ObserveParts {
  const viewport = readViewport()
  const candidates = collectItems(readAriaTree(body, registry), registry)
  const groups = findLayers(body, viewport).map((layer): LayerGroup => ({ layer, items: [], texts: [] }))
  const groupOf = new Map(groups.map((group) => [group.layer.element, group]))
  const coveredByOtherLayer = (part: Box, own: LayerGroup | undefined) => {
    const hit = elementAtCenter(part)
    const over = hit === null ? undefined : layerOf(hit, groupOf)
    return over !== undefined && over !== own
  }
  const content: ObservationItemPart[] = []
  const landmarks: string[] = []
  let above = 0
  let below = 0
  for (const candidate of candidates) {
    const box = boxOf(candidate.element)
    if (box === undefined) continue
    const part = visiblePart(box, viewport)
    const group = layerOf(candidate.element, groupOf)
    const shown = part !== undefined && (candidate.hitTest ? reachable(candidate.element, part, viewport) : !coveredByOtherLayer(part, group))
    if (group !== undefined) {
      group.texts.push(itemText(candidate.item))
      if (shown && intersect(part, group.layer.part) !== undefined) group.items.push(candidate)
    } else if (part !== undefined) {
      if (shown) content.push(withPosition(candidate.item, candidate.element, body, viewport))
    } else if (box.bottom <= 0) {
      above += 1
    } else if (box.top >= viewport.height) {
      below += 1
      if (candidate.landmark !== undefined && landmarks.length < MAX_LANDMARKS) landmarks.push(candidate.landmark)
    }
  }
  const offscreen: OffscreenPart = landmarks.length > 0 ? { above, below, landmarks_below: landmarks } : { above, below }
  return {
    stage: 'unknown',
    view: readView(viewport),
    blocking: groups.slice(0, MAX_LAYERS).map((group) => layerPart(group, viewport)),
    content: { items: content, truncated: 0 },
    offscreen,
    signals: {},
  }
}

export function observe(call: ObserveCall): ObserveParts {
  const body = document.body
  if (body === null) return { stage: 'unknown', blocking: [], content: { unavailable: 'loading' }, signals: {} }
  documentRefs.setBase(call.ref_base)
  documentRefs.beginObserve()
  beginAriaCaches()
  try {
    return readPage(body, documentRefs)
  } finally {
    endAriaCaches()
    documentRefs.endObserve()
  }
}
