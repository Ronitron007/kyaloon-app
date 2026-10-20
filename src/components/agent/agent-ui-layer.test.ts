import { describe, expect, it } from 'vitest'
import { frameOf, pageRectOf, type HiddenPlacement, type Presentation } from './agent-ui-model'
import { layerProps } from './agent-ui-layer'
import layerSource from './AgentBrowserLayer.tsx?raw'
import dockSource from './AgentDock.tsx?raw'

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

  it('the layer gives the page the rect of pageRectOf(screen, insets), which takes no presentation (CC-D1, N5)', () => {
    expect(/layerProps\(frame, pageRectOf\(screen, insets\), /.test(layerSource)).toBe(true)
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

describe('the dock source (CC-D2)', () => {
  it('the dock renders inside the layer root after the clip, so it sits above the page and inside the modal root (N22-R45)', () => {
    expect({
      dockAfterClip: /<\/View>\s*\)\}\s*<AgentDock onBack=\{onBack\} \/>\s*<\/View>/.test(layerSource),
      banner: /TakeoverBanner|bannerOf|bannerSlotStyle/.test(layerSource),
    }).toEqual({ dockAfterClip: true, banner: false })
  })

  it('the root and the dock render before the page view mounts, so a watched task always has the panel and Back to chat over the bare run screen', () => {
    expect({
      early: /if \(dataStoreId === null\) return null/.test(layerSource),
      clip: /\{dataStoreId === null \? null : \(\s*<View \{\.\.\.props\.clip\}/.test(layerSource),
    }).toEqual({ early: false, clip: true })
  })

  it('the dock host is static and lets touches through, and a scrim renders only under view.scrim (N22-R54)', () => {
    expect({
      host: /<View pointerEvents="box-none" collapsable=\{false\} className="absolute inset-0">/.test(dockSource),
      scrim: /\{view\.scrim \? <Pressable accessible=\{false\} className="absolute inset-0" onPress=\{close\} \/> : null\}/.test(dockSource),
      pressables: dockSource.match(/<Pressable\b/g)?.length ?? 0,
    }).toEqual({ host: true, scrim: true, pressables: 1 })
  })

  it('the label and the panel are keyed by their slot, so a press that starts on one slot cannot land on the next one (N2, CC 300 ms rule)', () => {
    expect({ label: /<DockLabel key=\{view\.label\.slot\}/.test(dockSource), panel: /<DockPanel key=\{view\.panel\.slot\}/.test(dockSource) }).toEqual({ label: true, panel: true })
  })

  it('the label stays on screen during a drag with its place out of the key, and flashes its scroll indicators when it mounts (M3, M5)', () => {
    const label = dockSource.slice(dockSource.indexOf('function DockLabel('), dockSource.indexOf('interface DockPanelProps'))
    expect({
      place: /const place = dragging \? null : circlePlaceOf\(spot, g\)/.test(dockSource),
      shown: /\{view\.label === null \|\| layout\.label === null \? null : <DockLabel /.test(dockSource),
      flash: /\.flashScrollIndicators\(\)/.test(label),
    }).toEqual({ place: true, shown: true, flash: true })
  })

  it('the panel pins the UPI fallback outside its scrolling body, right above the footer, and flashes its scroll indicators when it mounts (m1)', () => {
    const panel = dockSource.slice(dockSource.indexOf('function DockPanel('), dockSource.indexOf('export const AgentDock'))
    expect({
      pinned: /<\/ScrollView>\s*\{panel\.fallback === null \? null : <Text className="text-base text-foreground">\{panel\.fallback\}<\/Text>\}\s*<View className="gap-2">\s*\{panel\.buttons\.map/.test(panel),
      flash: /<ScrollView ref=\{scroll\}/.test(panel) && /scroll\.current\?\.flashScrollIndicators\(\)/.test(panel),
    }).toEqual({ pinned: true, flash: true })
  })

  it('the circle takes the tested pan and tap, in an exclusive pair with the pan first (CC-D6)', () => {
    expect(dockSource).toMatch(/Gesture\.Exclusive\(dockPanOf\(Gesture\.Pan\(\), moves\), dockTapOf\(Gesture\.Tap\(\), toggle\)\)/)
  })

  it('the dock surfaces carry the Debug touch trace with the live flag of their slot, and every dock button carries the press trace (N3, N4)', () => {
    expect({
      touch: dockSource.match(/\{\.\.\.dockTouch\((label|panel)\.slot, \1\.live\)\}/g)?.length ?? 0,
      press: /\{\.\.\.pressHandlers\('dock', slot, traceChoiceOf\(button\.action\), press\)\}/.test(dockSource),
    }).toEqual({ touch: 2, press: true })
  })
})
