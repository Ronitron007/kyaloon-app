import { describe, expect, it } from 'vitest'
import { frameOf, type HiddenPlacement, type LayerInput, type Presentation } from './agent-ui-model'
import { layerProps } from './agent-ui-layer'
import layerSource from './AgentBrowserLayer.tsx?raw'
import runScreenSource from './RunScreen.tsx?raw'

const SCREEN = { width: 390, height: 844 }
const INSETS = { top: 47, bottom: 34 }
const BANNER = 120
const CHAT = 'chat-a'

const PRESENTATIONS: { readonly [K in Presentation['kind']]: Presentation } = {
  hidden: { kind: 'hidden' },
  watch: { kind: 'watch', chatId: CHAT },
  take_over: { kind: 'take_over', chatId: CHAT, ask: null },
  paying: { kind: 'paying', chatId: CHAT, ask: `ask:${CHAT}:toolu_pay` },
}

function layerOfKind(kind: Presentation['kind']): LayerInput {
  return { presentation: PRESENTATIONS[kind], resuming: false }
}

function propsOf(kind: Presentation['kind'], hidden: HiddenPlacement = 'transparent') {
  const layer = layerOfKind(kind)
  return layerProps(frameOf(layer, SCREEN, INSETS, BANNER, hidden))
}

const KINDS: readonly Presentation['kind'][] = ['hidden', 'watch', 'take_over', 'paying']

describe('layerProps', () => {
  it('keeps the root and the clip as native views in every presentation, so a frame change never moves the page view', () => {
    const flags = [...KINDS.map((kind) => propsOf(kind)), propsOf('hidden', 'offscreen')].map((props) => [props.root.collapsable, props.clip.collapsable])
    expect(flags).toEqual(Array.from({ length: 5 }, () => [false, false]))
  })

  it('the clip clips the page in every presentation', () => {
    for (const kind of KINDS) expect(propsOf(kind).clip.style).toMatchObject({ overflow: 'hidden' })
  })

  it('the root never takes a touch itself, so only the clip and the banner can', () => {
    expect(KINDS.map((kind) => propsOf(kind).root.pointerEvents)).toEqual(['box-none', 'box-none', 'box-none', 'box-none'])
  })

  it('in hidden and Watch the page takes no touch and VoiceOver cannot reach it', () => {
    const clips = (['hidden', 'watch'] as const).map((kind) => propsOf(kind).clip)
    expect(clips.map((clip) => [clip.pointerEvents, clip.accessibilityElementsHidden, clip.importantForAccessibility])).toEqual([
      ['none', true, 'no-hide-descendants'],
      ['none', true, 'no-hide-descendants'],
    ])
  })

  it('in a take-over the clip takes every touch, also in the status bar and home strips, so no tap reaches the screen below', () => {
    expect((['take_over', 'paying'] as const).map((kind) => propsOf(kind).clip.pointerEvents)).toEqual(['auto', 'auto'])
  })

  it('a take-over frame is modal for VoiceOver, and the other frames are not', () => {
    expect(KINDS.map((kind) => [kind, propsOf(kind).root.accessibilityViewIsModal])).toEqual([
      ['hidden', false],
      ['watch', false],
      ['take_over', true],
      ['paying', true],
    ])
  })

  it('in a take-over VoiceOver reaches the page', () => {
    const clip = propsOf('take_over').clip
    expect([clip.accessibilityElementsHidden, clip.importantForAccessibility]).toEqual([false, 'auto'])
  })

  it('while a resume runs, the page takes no touch', () => {
    const frame = frameOf({ presentation: PRESENTATIONS.take_over, resuming: true }, SCREEN, INSETS, BANNER)
    expect(layerProps(frame).clip.pointerEvents).toBe('none')
  })

  it('places the clip and the page at the frame rects, with the frame opacity', () => {
    const props = propsOf('take_over')
    expect({ clip: props.clip.style, page: props.page.style }).toEqual({
      clip: { position: 'absolute', left: 0, top: 0, width: 390, height: 844, opacity: 1, overflow: 'hidden' },
      page: { position: 'absolute', left: 0, top: INSETS.top + BANNER, width: 390, height: 844 - INSETS.top - BANNER - INSETS.bottom },
    })
  })
})

describe('the Watch touch target (B2-1)', () => {
  it('the browser layer never sends free_take_over, because it sits outside the stack screen and a target there swallows the back swipe', () => {
    expect(layerSource).not.toMatch(/free_take_over/)
  })

  it('the run screen spacer under the Watch clip is a Pressable that sends free_take_over, inside the stack screen', () => {
    expect(runScreenSource).toMatch(/<Pressable\b[^>]*\bstyle=\{spacer\}[^>]*\bonPress=\{takeOver\}/)
  })
})
