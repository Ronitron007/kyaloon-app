import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { AccessibilityInfo, Pressable, ScrollView, Text, View, useWindowDimensions, type ScrollViewInstance, type TextInstance } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useKeyboardState } from 'react-native-keyboard-controller'
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button } from 'heroui-native'
import { ACTION_STATUS_COPY, DOCK_COPY, DOCK_MARK_COPY } from './agent-ui-copy'
import {
  DEFAULT_SPOT,
  DOCK,
  NO_SWAPS,
  circleAt,
  circlePlaceOf,
  dockLayoutOf,
  dockPanOf,
  dockSwapsOf,
  dockTapOf,
  dockViewOf,
  dockWakeIn,
  spotOf,
  uiActionOf,
  type DockAction,
  type DockButton,
  type DockGeometry,
  type DockMark,
  type DockMoves,
  type DockSpot,
  type DockSwaps,
  type DockView,
  type HandBackRow,
  type SlotKey,
} from './agent-ui-dock'
import type { Style } from './agent-ui-layer'
import { dockOf, type Choice, type FeedLine, type UiAction } from './agent-ui-model'
import { dockTouch, pressHandlers } from './agent-ui-trace'
import { useAgentUiDispatch, useAgentUiSelector } from './AgentUiProvider'
import { sameData } from './same-data'

type Dispatch = (action: UiAction) => void

const SNAP = { duration: 150 }

const MARK_FACE: { readonly [M in DockMark]: { readonly face: string; readonly glyph: string } } = {
  agent: { face: 'bg-surface', glyph: 'text-foreground' },
  you: { face: 'bg-foreground', glyph: 'text-background' },
  needs_you: { face: 'bg-accent', glyph: 'text-accent-foreground' },
}

export function FeedLines({ lines }: { readonly lines: readonly FeedLine[] }): ReactElement {
  return (
    <View className="gap-2">
      {lines.map((line) => (
        <View key={line.toolUseId} className="flex-row justify-between gap-4">
          <Text className="shrink text-base text-foreground">{line.statusLine}</Text>
          {line.outcome === 'ok' ? (
            <Text accessibilityLabel={ACTION_STATUS_COPY.ok} className="text-base text-success">
              ✓
            </Text>
          ) : (
            <Text className="shrink text-right text-sm text-warning">{ACTION_STATUS_COPY[line.outcome]}</Text>
          )}
        </View>
      ))}
    </View>
  )
}

export function DockMarkFace({ mark, small }: { readonly mark: DockMark; readonly small: boolean }): ReactElement {
  const face = MARK_FACE[mark]
  return (
    <Animated.View key={mark} entering={FadeIn.duration(150)} exiting={FadeOut.duration(150)} className={`absolute inset-0 items-center justify-center rounded-full border-2 border-foreground ${face.face}`}>
      <Text allowFontScaling={false} className={`font-semibold ${small ? 'text-[10px]' : 'text-xs'} ${face.glyph}`}>
        {DOCK_MARK_COPY[mark].glyph}
      </Text>
    </Animated.View>
  )
}

function useDockGeometry(): DockGeometry {
  const screen = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardState((state) => state.height)
  return useMemo(
    () => ({ width: screen.width, height: screen.height, top: insets.top, bottom: insets.bottom, keyboard, fontScale: screen.fontScale }),
    [screen.width, screen.height, insets.top, insets.bottom, keyboard, screen.fontScale],
  )
}

function traceChoiceOf(action: DockAction): Choice | 'free_resume' | 'keep_control' | 'back' {
  return action.kind === 'choose' ? action.choice : action.kind
}

interface DockActionButtonProps {
  readonly button: DockButton
  readonly slot: SlotKey
  readonly dispatch: Dispatch
  readonly onBack: () => void
}

function DockActionButton({ button, slot, dispatch, onBack }: DockActionButtonProps): ReactElement {
  const press = () => {
    const action = uiActionOf(button.action)
    if (action === null) onBack()
    else dispatch(action)
  }
  return (
    <Button size="sm" variant={button.tone} isDisabled={button.disabled} {...pressHandlers('dock', slot, traceChoiceOf(button.action), press)}>
      <Button.Label>{button.label}</Button.Label>
    </Button>
  )
}

interface DockLabelProps {
  readonly label: NonNullable<DockView['label']>
  readonly style: Style
  readonly dispatch: Dispatch
  readonly onBack: () => void
}

function DockLabel({ label, style, dispatch, onBack }: DockLabelProps): ReactElement {
  const scroll = useRef<ScrollViewInstance>(null)
  useEffect(() => {
    scroll.current?.flashScrollIndicators()
  }, [])
  return (
    <View style={style}>
      <View className="absolute -bottom-[3px] -right-[3px] left-[3px] top-[3px] rounded-lg bg-foreground" />
      <View className="shrink gap-2 rounded-lg border-2 border-foreground bg-surface p-3" {...dockTouch(label.slot, label.live)}>
        <ScrollView ref={scroll} className="shrink grow-0" contentContainerClassName="gap-1">
          {label.lines.map((line, index) => (
            <Text key={`${index}:${line}`} className="text-base text-foreground">
              {line}
            </Text>
          ))}
        </ScrollView>
        {label.button === null ? null : (
          <View className="flex-row">
            <DockActionButton button={label.button} slot={label.slot} dispatch={dispatch} onBack={onBack} />
          </View>
        )}
      </View>
    </View>
  )
}

function HandBackLine({ row }: { readonly row: HandBackRow }): ReactElement {
  return (
    <View>
      <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="text-base text-foreground opacity-0">
        {row.room}
      </Text>
      {row.line === null ? null : <Text className="absolute inset-x-0 top-0 text-base text-foreground">{row.line}</Text>}
    </View>
  )
}

interface DockPanelProps {
  readonly panel: NonNullable<DockView['panel']>
  readonly style: Style
  readonly dispatch: Dispatch
  readonly onBack: () => void
  readonly close: () => void
}

function DockPanel({ panel, style, dispatch, onBack, close }: DockPanelProps): ReactElement {
  const title = useRef<TextInstance>(null)
  const scroll = useRef<ScrollViewInstance>(null)
  useEffect(() => {
    const node = title.current
    if (node !== null) AccessibilityInfo.sendAccessibilityEvent(node, 'focus')
    scroll.current?.flashScrollIndicators()
  }, [])
  return (
    <View style={style} onAccessibilityEscape={close}>
      <View className="absolute -bottom-[3px] -right-[3px] left-[3px] top-[3px] rounded-lg bg-foreground" />
      <View className="shrink gap-3 rounded-lg border-2 border-foreground bg-surface p-4" {...dockTouch(panel.slot, panel.live)}>
        <ScrollView ref={scroll} className="shrink grow-0" contentContainerClassName="gap-2">
          <Text ref={title} accessibilityRole="header" className="text-lg font-semibold text-foreground">
            {panel.title}
          </Text>
          {panel.lines.map((line, index) => (
            <Text key={`${index}:${line}`} className="text-base text-foreground">
              {line}
            </Text>
          ))}
          {panel.handBack === null ? null : <HandBackLine row={panel.handBack} />}
          {panel.steps.length === 0 ? null : (
            <View className="gap-2 pt-1">
              <Text className="text-sm font-semibold text-muted">{DOCK_COPY.steps}</Text>
              <FeedLines lines={panel.steps} />
            </View>
          )}
        </ScrollView>
        {panel.fallback === null ? null : <Text className="text-base text-foreground">{panel.fallback}</Text>}
        <View className="gap-2">
          {panel.buttons.map((button) => (
            <DockActionButton key={`${button.action.kind}:${button.label}`} button={button} slot={panel.slot} dispatch={dispatch} onBack={onBack} />
          ))}
        </View>
      </View>
    </View>
  )
}

export const AgentDock = memo(function AgentDock({ onBack }: { readonly onBack: () => void }): ReactElement {
  const dock = useAgentUiSelector(dockOf, sameData)
  const dispatch = useAgentUiDispatch()
  const g = useDockGeometry()
  const [spot, setSpot] = useState<DockSpot>(DEFAULT_SPOT)
  const [kept, setKept] = useState<DockSwaps>(NO_SWAPS)
  const [dragging, setDragging] = useState(false)
  const [tick, setTick] = useState(0)
  const now = Date.now()
  const shown = dock?.kind === 'dock' ? dock : null
  const place = dragging ? null : circlePlaceOf(spot, g)
  const swaps = dockSwapsOf(kept, shown, place, now)
  if (swaps !== kept) setKept(swaps)
  const wake = shown === null ? null : dockWakeIn(shown, swaps, now)
  useEffect(() => {
    if (wake === null) return
    const timer = setTimeout(() => setTick((value) => value + 1), wake)
    return () => clearTimeout(timer)
  }, [wake, tick])
  const view = shown === null ? null : dockViewOf(shown, swaps, place, now)
  const layout = dockLayoutOf(view, spot, g)
  const present = view !== null
  const x = useSharedValue(layout.circle.x)
  const y = useSharedValue(layout.circle.y)
  useEffect(() => {
    if (!present) setDragging(false)
    x.value = withTiming(layout.circle.x, SNAP)
    y.value = withTiming(layout.circle.y, SNAP)
  }, [x, y, layout.circle.x, layout.circle.y, present])
  const geometry = useRef(g)
  useEffect(() => {
    geometry.current = g
  }, [g])
  const origin = useRef({ x: 0, y: 0 })
  const toggle = useCallback(() => dispatch({ type: 'dock_toggled' }), [dispatch])
  const close = useCallback(() => dispatch({ type: 'dock_closed' }), [dispatch])
  const moves = useMemo<DockMoves>(
    () => ({
      start: () => {
        origin.current = { x: x.value, y: y.value }
        setDragging(true)
        dispatch({ type: 'dock_closed' })
      },
      move: (dx, dy) => {
        x.value = origin.current.x + dx
        y.value = origin.current.y + dy
      },
      drop: (dx, dy, vx) => {
        const next = spotOf({ x: origin.current.x + dx, y: origin.current.y + dy, vx }, geometry.current)
        const rect = circleAt(next, geometry.current)
        x.value = withTiming(rect.x, SNAP)
        y.value = withTiming(rect.y, SNAP)
        setSpot(next)
      },
      finish: () => setDragging(false),
    }),
    [x, y, dispatch],
  )
  const gesture = useMemo(() => Gesture.Exclusive(dockPanOf(Gesture.Pan(), moves), dockTapOf(Gesture.Tap(), toggle)), [moves, toggle])
  const circleStyle = useAnimatedStyle(() => ({ position: 'absolute', left: x.value, top: y.value, width: DOCK.size, height: DOCK.size }))
  const mark = view?.mark ?? 'agent'
  const open = view?.expanded ?? false
  const markValue = useMemo(() => ({ text: DOCK_MARK_COPY[mark].value }), [mark])
  const expanded = useMemo(() => ({ expanded: open }), [open])
  return (
    <View pointerEvents="box-none" collapsable={false} className="absolute inset-0">
      {view === null ? null : (
        <>
          {view.scrim ? <Pressable accessible={false} className="absolute inset-0" onPress={close} /> : null}
          {view.label === null || layout.label === null ? null : <DockLabel key={view.label.slot} label={view.label} style={layout.label} dispatch={dispatch} onBack={onBack} />}
          <GestureDetector gesture={gesture}>
            <Animated.View
              collapsable={false}
              accessible
              accessibilityRole="button"
              accessibilityLabel={DOCK_COPY.circle}
              accessibilityValue={markValue}
              accessibilityState={expanded}
              onAccessibilityTap={toggle}
              onAccessibilityEscape={close}
              style={circleStyle}
            >
              <View className="absolute -bottom-[3px] -right-[3px] left-[3px] top-[3px] rounded-full bg-foreground" />
              <DockMarkFace mark={view.mark} small={false} />
            </Animated.View>
          </GestureDetector>
          {view.panel === null || layout.panel === null ? null : <DockPanel key={view.panel.slot} panel={view.panel} style={layout.panel} dispatch={dispatch} onBack={onBack} close={close} />}
        </>
      )}
    </View>
  )
})
