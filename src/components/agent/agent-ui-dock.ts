import { BANNER_COPY, CHOICE_LABEL, DOCK_COPY, HAND_BACK_COPY, KEEP_CONTROL, NOTICE_COPY, RETURN_COPY, RUN_COPY, STATUS_COPY, UPI_FALLBACK } from './agent-ui-copy'
import type { Style } from './agent-ui-layer'
import {
  countdownSeconds,
  handBackWakeIn,
  isHeldChoice,
  type AskKey,
  type AskNotice,
  type Banner,
  type Dock,
  type DockKey,
  type FeedLine,
  type HeldChoice,
  type Rect,
  type ReturnTarget,
  type RunView,
  type UiAction,
} from './agent-ui-model'
import { SWAP_INERT_MS, askCopyOf, bannerTextOf, choiceTone, freeActionOf, handBackTextOf, watchTapOf, type ChoiceTone, type WatchTapBuilder } from './agent-ui-view'

export const DOCK = { size: 52, edge: 20, headBand: 112, footBand: 96, keyGap: 12, slop: 10 } as const

const GAP = 8
const PANEL_WIDTH = 360
const FLING_S = 0.1
const STEP_COUNT = 3

export type DockSide = 'left' | 'right'

export interface DockSpot {
  readonly side: DockSide
  readonly at: number
}

export const DEFAULT_SPOT: DockSpot = { side: 'right', at: 0.3 }

export type DockShown = Extract<Dock, { readonly kind: 'dock' }>

export type DockMark = 'agent' | 'you' | 'needs_you'

export type DockAction =
  | { readonly kind: 'choose'; readonly key: AskKey; readonly choice: HeldChoice }
  | { readonly kind: 'free_resume' }
  | { readonly kind: 'keep_control'; readonly key: AskKey }
  | { readonly kind: 'take_over' }
  | { readonly kind: 'back' }

export type SlotKey = `${DockKey}|${DockAction['kind'] | 'panel' | 'none'}`

export interface DockGeometry {
  readonly width: number
  readonly height: number
  readonly top: number
  readonly bottom: number
  readonly keyboard: number
}

export interface DockButton {
  readonly action: DockAction
  readonly label: string
  readonly tone: ChoiceTone
  readonly disabled: boolean
}

export interface SlotSwap {
  readonly key: SlotKey | null
  readonly settleAt: number | null
}

export const NO_SLOT: SlotSwap = { key: null, settleAt: null }

export interface DockLayout {
  readonly circle: Rect
  readonly label: Style | null
  readonly panel: { readonly style: Style; readonly maxHeight: number } | null
  readonly scrim: boolean
}

export interface DockView {
  readonly mark: DockMark
  readonly expanded: boolean
  readonly scrim: boolean
  readonly label: { readonly slot: SlotKey; readonly lines: readonly string[]; readonly button: DockButton | null } | null
  readonly panel: { readonly slot: SlotKey; readonly title: string; readonly lines: readonly string[]; readonly steps: readonly FeedLine[]; readonly buttons: readonly DockButton[] } | null
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

export function bandOf(g: DockGeometry): { readonly top: number; readonly bottom: number } {
  const top = g.top + DOCK.headBand
  return { top, bottom: Math.max(top, g.height - Math.max(g.bottom + DOCK.footBand, g.keyboard + DOCK.keyGap) - DOCK.size) }
}

export function circleAt(spot: DockSpot, g: DockGeometry): Rect {
  const band = bandOf(g)
  const x = spot.side === 'left' ? DOCK.edge : g.width - DOCK.edge - DOCK.size
  return { x, y: Math.round(band.top + clamp01(spot.at) * (band.bottom - band.top)), width: DOCK.size, height: DOCK.size }
}

export function spotOf(drop: { readonly x: number; readonly y: number; readonly vx: number }, g: DockGeometry): DockSpot {
  const band = bandOf(g)
  const span = band.bottom - band.top
  const center = drop.x + DOCK.size / 2 + drop.vx * FLING_S
  return { side: center < g.width / 2 ? 'left' : 'right', at: span <= 0 ? 0 : clamp01((drop.y - band.top) / span) }
}

function isModal(presentation: DockShown['presentation']): boolean {
  return presentation === 'take_over' || presentation === 'paying'
}

type AskBanner = Extract<Banner, { readonly kind: 'ask' }>

interface LabelButton {
  readonly action: DockAction
  readonly label: string
  readonly tone: ChoiceTone
  readonly enabled: boolean
}

interface LabelParts {
  readonly lines: readonly string[]
  readonly button: LabelButton | null
}

function noticeLines(notice: AskNotice | null): readonly string[] {
  return notice === null ? [] : [NOTICE_COPY[notice]]
}

function chooseButton(banner: AskBanner, choice: HeldChoice): LabelButton | null {
  if (!banner.choices.includes(choice)) return null
  return { action: { kind: 'choose', key: banner.ask.key, choice }, label: CHOICE_LABEL[choice], tone: choiceTone(banner.choices, choice), enabled: banner.enabled.includes(choice) }
}

function keepButton(key: AskKey): LabelButton {
  return { action: { kind: 'keep_control', key }, label: KEEP_CONTROL, tone: 'secondary', enabled: true }
}

function askLabel(dock: DockShown, banner: AskBanner, now: number): LabelParts {
  if (banner.handingBack) return { lines: [BANNER_COPY.handingBack], button: null }
  const { ask } = banner
  if (ask.family === 'payment') return { lines: [DOCK_COPY.pay, UPI_FALLBACK, ...noticeLines(dock.notice)], button: chooseButton(banner, 'paid') }
  const back = dock.handBack
  if (back?.kind === 'countdown') return { lines: [HAND_BACK_COPY.countdown.line(countdownSeconds(back.endsAt, now))], button: keepButton(ask.key) }
  if (back?.kind === 'kept') return { lines: [DOCK_COPY.kept], button: chooseButton(banner, 'resume') }
  return { lines: [askCopyOf(ask, dock.run.task).title, ...noticeLines(dock.notice)], button: chooseButton(banner, 'resume') }
}

function labelPartsOf(dock: DockShown, now: number): LabelParts | null {
  const { banner } = dock
  if (banner === null) return dock.notice === null ? null : { lines: noticeLines(dock.notice), button: null }
  if (banner.kind === 'ask') return askLabel(dock, banner, now)
  return {
    lines: [banner.stopped ? DOCK_COPY.stopped : DOCK_COPY.you, ...noticeLines(dock.notice)],
    button: { action: { kind: 'free_resume' }, label: freeActionOf(banner), tone: 'primary', enabled: banner.canResume },
  }
}

function slotOf(dock: DockShown, parts: LabelParts): SlotKey {
  return `${dock.key}|${parts.button?.action.kind ?? 'none'}`
}

export function labelSlotOf(dock: DockShown): SlotKey | null {
  const parts = labelPartsOf(dock, 0)
  return parts === null ? null : slotOf(dock, parts)
}

export function slotSwapOf(swap: SlotSwap, key: SlotKey | null, now: number): SlotSwap {
  if (key === swap.key) return swap
  return { key, settleAt: key === null ? null : now + SWAP_INERT_MS }
}

function liveAt(settleAt: number | null, now: number): boolean {
  return settleAt === null || now >= settleAt
}

function waitFor(settleAt: number | null, now: number): number | null {
  return settleAt === null || now >= settleAt ? null : settleAt - now
}

function runTitleOf(run: RunView): string {
  if (run.agent !== 'running') return RUN_COPY.halted
  return run.task === null ? RUN_COPY.noTask : STATUS_COPY[run.task.status]
}

function bannerButtons(dock: DockShown, banner: Banner, live: boolean): readonly DockButton[] {
  if (banner.kind === 'free') return [{ action: { kind: 'free_resume' }, label: freeActionOf(banner), tone: 'primary', disabled: !live || !banner.canResume }]
  const { ask } = banner
  const choices = banner.choices.flatMap((choice): readonly DockButton[] =>
    isHeldChoice(choice) ? [{ action: { kind: 'choose', key: ask.key, choice }, label: CHOICE_LABEL[choice], tone: choiceTone(banner.choices, choice), disabled: !live || !banner.enabled.includes(choice) }] : [],
  )
  const keep = !banner.handingBack && dock.handBack !== null && HAND_BACK_COPY[dock.handBack.kind].keep
  return keep ? [...choices, { action: { kind: 'keep_control', key: ask.key }, label: KEEP_CONTROL, tone: 'secondary', disabled: !live }] : choices
}

function watchButtons(dock: DockShown, live: boolean): readonly DockButton[] {
  if (dock.presentation !== 'watch') return []
  const back: DockButton = { action: { kind: 'back' }, label: RUN_COPY.back, tone: 'secondary', disabled: !live }
  if (dock.banner !== null) return [back]
  return [{ action: { kind: 'take_over' }, label: RUN_COPY.takeOver, tone: 'primary', disabled: !live || !dock.run.canTakeOver }, back]
}

function panelOf(dock: DockShown, now: number): DockView['panel'] {
  const panel = dock.panel
  if (panel === null) return null
  const live = now >= panel.openedAt + SWAP_INERT_MS
  const { banner, run } = dock
  const text = banner === null ? null : bannerTextOf(banner, run.task)
  const lines = text === null ? [...(run.nowLine === null ? [] : [run.nowLine]), ...noticeLines(dock.notice)] : [...text.lines, ...(text.notice === null ? [] : [text.notice])]
  const back = handBackTextOf(dock.handBack, now).line
  return {
    slot: `${dock.key}|panel`,
    title: text?.title ?? runTitleOf(run),
    lines: back === null ? lines : [...lines, back],
    steps: run.feed.slice(-STEP_COUNT),
    buttons: [...(banner === null ? [] : bannerButtons(dock, banner, live)), ...watchButtons(dock, live)],
  }
}

function markOf(dock: DockShown): DockMark {
  if (dock.asking) return 'needs_you'
  const { banner } = dock
  return banner !== null && !(banner.kind === 'ask' && banner.handingBack) ? 'you' : 'agent'
}

export function dockViewOf(dock: DockShown, slot: SlotSwap, now: number): DockView {
  const parts = labelPartsOf(dock, now)
  const labelSlot = parts === null ? null : slotOf(dock, parts)
  const live = labelSlot !== null && slot.key === labelSlot && liveAt(slot.settleAt, now)
  const button = parts?.button ?? null
  return {
    mark: markOf(dock),
    expanded: dock.panel !== null,
    scrim: isModal(dock.presentation) && dock.panel !== null,
    label:
      parts === null || labelSlot === null
        ? null
        : { slot: labelSlot, lines: parts.lines, button: button === null ? null : { action: button.action, label: button.label, tone: button.tone, disabled: !live || !button.enabled } },
    panel: panelOf(dock, now),
  }
}

function earliest(times: readonly (number | null)[]): number | null {
  return times.reduce<number | null>((first, time) => (time === null ? first : first === null ? time : Math.min(first, time)), null)
}

export function dockWakeIn(dock: DockShown, slot: SlotSwap, now: number): number | null {
  const panel = dock.panel === null ? null : waitFor(dock.panel.openedAt + SWAP_INERT_MS, now)
  return earliest([waitFor(slot.settleAt, now), panel, handBackWakeIn(dock.handBack, now)])
}

interface Span {
  readonly top: number
  readonly bottom: number
}

type Vertical = { readonly top: number; readonly maxHeight: number } | { readonly bottom: number; readonly maxHeight: number }

function sideOf(side: DockSide, inset: number): { readonly left: number } | { readonly right: number } {
  return side === 'left' ? { left: inset } : { right: inset }
}

function grow(down: boolean, anchor: number, limits: Span, height: number): Vertical {
  if (down) return { top: anchor, maxHeight: Math.max(DOCK.size, limits.bottom - anchor) }
  return { bottom: height - anchor, maxHeight: Math.max(DOCK.size, anchor - limits.top) }
}

export function dockLayoutOf(view: DockView | null, spot: DockSpot, g: DockGeometry): DockLayout {
  const circle = circleAt(spot, g)
  if (view === null) return { circle, label: null, panel: null, scrim: false }
  const limits: Span = { top: g.top + DOCK.keyGap, bottom: g.height - Math.max(g.bottom, g.keyboard) - DOCK.keyGap }
  const below = limits.bottom - (circle.y + DOCK.size + GAP) >= circle.y - GAP - limits.top
  const panel = grow(below, below ? circle.y + DOCK.size + GAP : circle.y - GAP, limits, g.height)
  const label = grow(!below, below ? circle.y + DOCK.size : circle.y, limits, g.height)
  return {
    circle,
    label: view.label === null ? null : { position: 'absolute', ...sideOf(spot.side, DOCK.edge + DOCK.size + GAP), maxWidth: g.width - 2 * DOCK.edge - DOCK.size - GAP, ...label },
    panel: view.panel === null ? null : { style: { position: 'absolute', ...sideOf(spot.side, DOCK.edge), width: Math.min(g.width - 2 * DOCK.edge, PANEL_WIDTH), ...panel }, maxHeight: panel.maxHeight },
    scrim: view.scrim,
  }
}

export function uiActionOf(action: DockAction): UiAction | null {
  switch (action.kind) {
    case 'choose':
      return { type: 'choose', key: action.key, choice: action.choice }
    case 'free_resume':
      return { type: 'free_resume' }
    case 'keep_control':
      return { type: 'keep_control', key: action.key }
    case 'take_over':
      return { type: 'free_take_over' }
    case 'back':
      return null
  }
}

export interface ReturnView {
  readonly mark: DockMark
  readonly line: string
  readonly sub: string | null
}

export function returnViewOf(target: ReturnTarget): ReturnView {
  return {
    mark: target.needsYou ? 'needs_you' : 'agent',
    line: target.needsYou ? RETURN_COPY.needs_you : STATUS_COPY[target.status],
    sub: target.elsewhere ? RETURN_COPY.elsewhere : target.step,
  }
}

export interface DockPanEvent {
  readonly translationX: number
  readonly translationY: number
  readonly velocityX: number
}

export interface DockPanBuilder<T> {
  runOnJS(runOnJS: boolean): T
  minDistance(distance: number): T
  onStart(callback: (event: unknown) => void): T
  onUpdate(callback: (event: DockPanEvent) => void): T
  onEnd(callback: (event: DockPanEvent, success: boolean) => void): T
  onFinalize(callback: (event: DockPanEvent, success: boolean) => void): T
}

export interface DockMoves {
  start(): void
  move(dx: number, dy: number): void
  drop(dx: number, dy: number, vx: number): void
  finish(): void
}

export function dockPanOf<T extends DockPanBuilder<T>>(pan: T, moves: DockMoves): T {
  return pan
    .runOnJS(true)
    .minDistance(DOCK.slop)
    .onStart(() => moves.start())
    .onUpdate((event) => moves.move(event.translationX, event.translationY))
    .onEnd((event) => moves.drop(event.translationX, event.translationY, event.velocityX))
    .onFinalize(() => moves.finish())
}

export function dockTapOf<T extends WatchTapBuilder<T>>(tap: T, toggle: () => void): T {
  return watchTapOf(tap, true, toggle)
}
