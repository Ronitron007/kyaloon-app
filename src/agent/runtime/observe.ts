import type { BlockingLayerPart, ObservationItemPart, ObserveCall, ObserveParts, OffscreenPart } from './bridge'
import { readAriaTree } from './reader/aria'
import { frameParts } from './reader/frames'
import { collectItems, toItem, type Candidate, type ItemDraft } from './reader/items'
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
  textsBox,
  visiblePart,
  type Box,
  type Layer,
  type Viewport,
} from './reader/layout'
import { scanPage } from './reader/scan'
import { readSignals } from './reader/signals'
import { readStage } from './reader/stage'
import { documentRefs, type RefRegistry } from './refs'
import { LABEL_UNITS, pageString } from './text'
import { beginAriaCaches, endAriaCaches, getElementAccessibleNameText } from './vendor/playwright/injected/roleUtils'

const MAX_LAYERS = 8
const MAX_LAYER_ITEMS = 30
const MAX_LANDMARKS = 5

interface LayerGroup {
  layer: Layer
  listed: boolean
  items: ObservationItemPart[]
  texts: string[]
  heading?: string
  firstText?: string
}

function draftText(draft: ItemDraft): string {
  return draft.kind === 'element' ? draft.name : draft.text
}

function layerPart(group: LayerGroup, viewport: Viewport): BlockingLayerPart {
  const name = getElementAccessibleNameText(group.layer.element, false)
  const label = pageString(name.trim() !== '' ? name : (group.heading ?? group.firstText ?? ''), LABEL_UNITS)
  return { kind: layerKind(group.layer, viewport, [label, ...group.texts].join(' ')), label, covers: group.layer.covers, items: group.items }
}

function withPosition(item: ObservationItemPart, element: Element, body: Element, viewport: Viewport): ObservationItemPart {
  if (item.kind !== 'element') return item
  const pos = positionOf(element, body, viewport)
  return pos === undefined ? item : { ...item, attrs: { ...item.attrs, pos } }
}

function readPage(body: HTMLElement, registry: RefRegistry, paymentHosts: readonly string[]): ObserveParts {
  const viewport = readViewport()
  const groups = findLayers(body, viewport).map((layer, index): LayerGroup => ({ layer, listed: index < MAX_LAYERS, items: [], texts: [] }))
  const groupOf = new Map(groups.map((group) => [group.layer.element, group]))
  const candidates = collectItems(readAriaTree(body, registry), new Set(groupOf.keys()))
  const coveredByOtherLayer = (part: Box, own: LayerGroup | undefined) => {
    const hit = elementAtCenter(part)
    const over = hit === null ? undefined : layerOf(hit, groupOf)
    return over !== undefined && over !== own
  }
  const emit = (candidate: Candidate) => {
    const ref = candidate.draft.kind === 'element' ? registry.refFor(candidate.element) : undefined
    return toItem(candidate.draft, ref, ref !== undefined && registry.isFresh(ref))
  }
  const content: ObservationItemPart[] = []
  const landmarks: string[] = []
  let above = 0
  let below = 0
  for (const candidate of candidates) {
    const box = candidate.texts === undefined ? boxOf(candidate.element) : textsBox(candidate.texts)
    if (box === undefined) continue
    const part = visiblePart(box, viewport)
    const group = layerOf(candidate.element, groupOf)
    const shown = part !== undefined && (candidate.hitTest ? reachable(candidate.element, part, viewport) : !coveredByOtherLayer(part, group))
    if (group !== undefined) {
      const text = draftText(candidate.draft)
      group.texts.push(text)
      if (!shown || intersect(part, group.layer.part) === undefined) continue
      if (candidate.draft.kind === 'heading') group.heading ??= text
      if (text !== '') group.firstText ??= text
      const item = group.listed && group.items.length < MAX_LAYER_ITEMS ? emit(candidate) : undefined
      if (item !== undefined) group.items.push(item)
    } else if (part !== undefined) {
      const item = shown ? emit(candidate) : undefined
      if (item !== undefined) content.push(withPosition(item, candidate.element, body, viewport))
    } else if (box.bottom <= 0) {
      above += 1
    } else if (box.top >= viewport.height) {
      below += 1
      if (candidate.landmark !== undefined && landmarks.length < MAX_LANDMARKS) landmarks.push(candidate.landmark)
    }
  }
  const offscreen: OffscreenPart = landmarks.length > 0 ? { above, below, landmarks_below: landmarks } : { above, below }
  const blocking = groups.filter((group) => group.listed).map((group) => layerPart(group, viewport))
  const scan = scanPage(
    body,
    groups.map((group) => group.layer),
  )
  const signals = readSignals(scan)
  // The [blocking] kinds and the app_wall signal must agree, so the signal follows the kinds that the reply shows.
  if (blocking.some((layer) => layer.kind === 'app_wall')) signals.app_wall = true
  else delete signals.app_wall
  const frames = frameParts(scan.frames(), paymentHosts)
  return {
    stage: readStage(paymentHosts, scan),
    view: readView(viewport),
    blocking,
    content: { items: content, truncated: 0 },
    offscreen,
    ...(frames.length > 0 ? { frames } : {}),
    signals,
  }
}

export function observeWith(call: ObserveCall, registry: RefRegistry): ObserveParts {
  const body = document.body
  if (body === null) return { stage: 'unknown', blocking: [], content: { unavailable: 'loading' }, signals: {} }
  registry.setBase(call.ref_base)
  registry.beginObserve()
  beginAriaCaches()
  try {
    return readPage(body, registry, call.payment_hosts)
  } finally {
    endAriaCaches()
    registry.endObserve()
  }
}

export function observe(call: ObserveCall): ObserveParts {
  return observeWith(call, documentRefs)
}
