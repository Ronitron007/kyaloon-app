import { describe, expect, it } from 'vitest'
import { parseContract, parseObservation, renderObservation, type ObservationDoc } from '../agent-contracts'
import { ObserveParts } from '../runtime/bridge'

const snapshots = import.meta.glob<string>('../../../modules/agent-browser/golden/PageSnapshot.runtime-product.json', { eager: true, import: 'default', query: '?raw' })
const replies = import.meta.glob<string>('../../../modules/agent-browser/golden/runtime/observe.product.json', { eager: true, import: 'default', query: '?raw' })

function onlyFile(files: Record<string, string>): unknown {
  const texts = Object.values(files)
  expect(texts).toHaveLength(1)
  return JSON.parse(texts[0] ?? 'null')
}

function documentOf(parts: ObserveParts, page: ObservationDoc['page']): ObservationDoc {
  const { content } = parts
  return {
    page,
    view: parts.view,
    blocking: parts.blocking,
    content: 'unavailable' in content
      ? content
      : { count: content.items.length, ...(content.truncated > 0 ? { truncated: content.truncated } : {}), items: content.items },
    offscreen: parts.offscreen,
    frames: parts.frames,
    reads: [],
    signals: parts.signals,
  }
}

describe('Swift observation composer against the contract renderer', () => {
  it('renders the observe.product parts byte for byte as renderObservation does', () => {
    const snapshot = parseContract('PageSnapshot', onlyFile(snapshots))
    const parts = ObserveParts.parse(onlyFile(replies))
    expect(snapshot.ok ? [] : snapshot.errors).toEqual([])
    if (!snapshot.ok) return
    const parsed = parseObservation(snapshot.value.observation)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(snapshot.value.observation).toBe(renderObservation(documentOf(parts, { ...parsed.value.page, stage: parts.stage })))
  })
})
