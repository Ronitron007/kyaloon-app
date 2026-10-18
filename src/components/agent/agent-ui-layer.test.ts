import { describe, expect, it } from 'vitest'
import { frameOf, pageRectOf, type HiddenPlacement, type Presentation } from './agent-ui-model'
import { layerProps } from './agent-ui-layer'
import layerSource from './AgentBrowserLayer.tsx?raw'

const SCREEN = { width: 390, height: 844 }
const INSETS = { top: 47, bottom: 34 }
const CHAT = 'chat-a'

const PRESENTATIONS: { readonly [K in Presentation['kind']]: Presentation } = {
  hidden: { kind: 'hidden' },
  watch: { kind: 'watch', chatId: CHAT },
  take_over: { kind: 'take_over', chatId: CHAT, ask: null },
  paying: { kind: 'paying', chatId: CHAT, ask: `ask:${CHAT}:toolu_pay` },
}

function propsOf(kind: Presentation['kind'], hidden: HiddenPlacement = 'transparent', panelOpen = false) {
  return layerProps(frameOf(PRESENTATIONS[kind], SCREEN, hidden), pageRectOf(SCREEN, INSETS), panelOpen)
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

  it('the root never takes a touch itself, so only the clip and the dock can', () => {
    expect(KINDS.map((kind) => propsOf(kind).root.pointerEvents)).toEqual(['box-none', 'box-none', 'box-none', 'box-none'])
  })

  it('in hidden and Watch the page takes no touch and VoiceOver cannot reach it, with the panel open or closed', () => {
    const clips = (['hidden', 'watch'] as const).flatMap((kind) => [false, true].map((open) => propsOf(kind, 'transparent', open).clip))
    expect(clips.map((clip) => [clip.pointerEvents, clip.accessibilityElementsHidden, clip.importantForAccessibility])).toEqual(Array.from({ length: 4 }, () => ['none', true, 'no-hide-descendants']))
  })

  it('in a take-over the clip takes every touch, also in the status bar and home strips, so no tap reaches the screen below', () => {
    expect((['take_over', 'paying'] as const).flatMap((kind) => [false, true].map((open) => propsOf(kind, 'transparent', open).clip.pointerEvents))).toEqual(['auto', 'auto', 'auto', 'auto'])
  })

  it('a take-over frame is modal for VoiceOver, and the other frames are not', () => {
    expect(KINDS.map((kind) => [kind, propsOf(kind).root.accessibilityViewIsModal])).toEqual([
      ['hidden', false],
      ['watch', false],
      ['take_over', true],
      ['paying', true],
    ])
  })

  it('in a take-over VoiceOver reaches the page while the panel is closed, and not while it is open, to match the scrim (CC accessibility)', () => {
    const reach = (open: boolean) => (['take_over', 'paying'] as const).map((kind) => [propsOf(kind, 'transparent', open).clip.accessibilityElementsHidden, propsOf(kind, 'transparent', open).clip.importantForAccessibility])
    expect({ closed: reach(false), open: reach(true) }).toEqual({
      closed: [
        [false, 'auto'],
        [false, 'auto'],
      ],
      open: [
        [true, 'no-hide-descendants'],
        [true, 'no-hide-descendants'],
      ],
    })
  })

  it('places the clip over the whole window with the frame opacity, and the page below the status bar and above the home strip', () => {
    const props = propsOf('take_over')
    expect({ clip: props.clip.style, page: props.page.style }).toEqual({
      clip: { position: 'absolute', left: 0, top: 0, width: 390, height: 844, opacity: 1, overflow: 'hidden' },
      page: { position: 'absolute', left: 0, top: INSETS.top, width: 390, height: 844 - INSETS.top - INSETS.bottom },
    })
  })

  it('the page has the same rect in every presentation, placement and panel state, so no frame resizes or moves the page while the agent acts (CC-D1)', () => {
    const pages = [...KINDS, 'offscreen' as const].flatMap((kind) =>
      [false, true].map((open) => (kind === 'offscreen' ? propsOf('hidden', 'offscreen', open) : propsOf(kind, 'transparent', open)).page.style),
    )
    expect(pages).toEqual(Array.from({ length: 10 }, () => ({ position: 'absolute', left: 0, top: 47, width: 390, height: 763 })))
  })
})

describe('the Watch touch target (B2-1, B3-3)', () => {
  it('the browser layer never sends free_take_over, because it sits outside the stack screen and a target there swallows the back swipe', () => {
    expect(layerSource).not.toMatch(/free_take_over/)
  })

  it('the browser layer has no touch target of its own: it imports no gesture handler, uses no Pressable and uses no WatchTarget (N5)', () => {
    expect({
      gestures: /react-native-gesture-handler|\bGestureDetector\b|\bGesture\./.test(layerSource),
      pressable: /\bPressable\b/.test(layerSource),
      watchTarget: /\bWatchTarget\b|from '\.\/RunScreen'/.test(layerSource),
    }).toEqual({ gestures: false, pressable: false, watchTarget: false })
  })
})

describe('the take-over banner source', () => {
  it('the banner keys its button row by the banner key, so a press that starts on one ask cannot land on the next ask (N2)', () => {
    expect(layerSource).toMatch(/<View key=\{view\.key\} className="flex-row/)
  })

  it('the banner surface carries the Debug touch trace and the free button carries the press trace (N3)', () => {
    expect({
      surface: /<Surface [^>]*\{\.\.\.bannerTouch\(view\.key, view\.live\)\}/.test(layerSource),
      free: /\{\.\.\.pressHandlers\('banner', view\.key, 'free_resume', \(\) => dispatch\(\{ type: 'free_resume' \}\)\)\}/.test(layerSource),
    }).toEqual({ surface: true, free: true })
  })
})
