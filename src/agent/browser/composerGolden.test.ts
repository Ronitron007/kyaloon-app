import { describe, expect, it } from 'vitest'
import { parseContract, parseObservation, renderObservation, type ObservationDoc } from '../agent-contracts'
import snapshotText from '../../../modules/agent-browser/golden/PageSnapshot.runtime-product.json?raw'
import dialogText from '../../../modules/agent-browser/golden/PageSnapshot.dialog-confirm.json?raw'
import replyText from '../../../modules/agent-browser/golden/runtime/observe.product.json?raw'
import { ObserveParts } from '../runtime/bridge'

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
    const snapshot = parseContract('PageSnapshot', JSON.parse(snapshotText))
    const parts = ObserveParts.parse(JSON.parse(replyText))
    expect(snapshot.ok ? [] : snapshot.errors).toEqual([])
    if (!snapshot.ok) return
    const parsed = parseObservation(snapshot.value.observation)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(snapshot.value.observation).toBe(renderObservation(documentOf(parts, { ...parsed.value.page, stage: parts.stage })))
  })

  it('renders the dialog page byte for byte as renderObservation does', () => {
    const snapshot = parseContract('PageSnapshot', JSON.parse(dialogText))
    expect(snapshot.ok ? [] : snapshot.errors).toEqual([])
    if (!snapshot.ok) return
    const parsed = parseObservation(snapshot.value.observation)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.dialog).toEqual({ kind: 'confirm', text: 'Remove Whey Protein 2 lb from the cart?' })
    expect(snapshot.value.observation).toBe(renderObservation(parsed.value))
  })
})
