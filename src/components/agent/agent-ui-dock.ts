import { BANNER_COPY, CHOICE_LABEL, DOCK_COPY, HAND_BACK_COPY, KEEP_CONTROL, NOTICE_COPY, PAGE_SWITCH_COPY, RETURN_COPY, RUN_COPY, STATUS_COPY, UPI_FALLBACK } from './agent-ui-copy'
import type { Style } from './agent-ui-layer'
import {
  SWAP_INERT_MS,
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
  type ReturnWait,
  type RunView,
  type UiAction,
} from './agent-ui-model'
import { TAP_SLOP, askCopyOf, bannerTextOf, choiceTone, freeActionOf, handBackTextOf, liveAt, wakeIn, watchTapOf, type ChoiceTone, type WatchTapBuilder } from './agent-ui-view'

export const DOCK = { size: 52, edge: 20, headBand: 112, footBand: 96, keyGap: 12 } as const

const GAP = 8
const PANEL_WIDTH = 360
const BUTTON_HEIGHT = 40
const PANEL_BORDER = 2
const PANEL_PADDING = 16
const FOOTER_GAP = 12
const TITLE_LINE = 28
const BODY_LINE = 24
const FALLBACK_LINES = 2
const PANEL_FRAME = 2 * PANEL_BORDER + 2 * PANEL_PADDING + FOOTER_GAP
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
  | { readonly kind: 'restore'; readonly key: AskKey }
  | { readonly kind: 'tuck' }

export type SlotKey = `${DockKey}|${DockAction['kind'] | 'panel' | 'none'}`

export type SwapKey = `${SlotKey}@${string}`

export type CirclePlace = `${DockSide}:${number}:${'up' | 'down'}:${number}:${number}`

export interface DockGeometry {
  readonly width: number
  readonly height: number
  readonly top: number
  readonly bottom: number
  readonly keyboard: number
  readonly fontScale: number
}

export interface DockButton {
  readonly action: DockAction
  readonly label: string
  readonly tone: ChoiceTone
  readonly disabled: boolean
}

export interface Swap<K extends string> {
  readonly key: K | null
  readonly settleAt: number | null
}

export type SlotSwap = Swap<SwapKey>

export const NO_SLOT: SlotSwap = { key: null, settleAt: null }

export interface DockSwaps {
  readonly label: SlotSwap
  readonly panel: SlotSwap
}

export const NO_SWAPS: DockSwaps = { label: NO_SLOT, panel: NO_SLOT }

export interface DockKeys {
  readonly label: SwapKey | null
  readonly panel: SwapKey | null
}

export interface HandBackRow {
  readonly line: string | null
  readonly room: string
}

export interface DockLayout {
  readonly circle: Rect
  readonly label: Style | null
  readonly panel: Style | null
}

export interface DockView {
  readonly mark: DockMark
  readonly expanded: boolean
  readonly scrim: boolean
  readonly label: { readonly slot: SlotKey; readonly lines: readonly string[]; readonly button: DockButton | null; readonly live: boolean } | null
  readonly panel: {
    readonly slot: SlotKey
    readonly title: string
    readonly lines: readonly string[]
    readonly handBack: HandBackRow | null
    readonly steps: readonly FeedLine[]
    readonly fallback: string | null
    readonly buttons: readonly DockButton[]
    readonly live: boolean
  } | null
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

type AskBanner = Extract<Banner, { readonly kind: 'ask' }>

interface PartButton {
  readonly action: DockAction
  readonly label: string
  readonly tone: ChoiceTone
  readonly enabled: boolean
}

interface LabelParts {
  readonly lines: readonly string[]
  readonly button: PartButton | null
}

interface PanelParts {
  readonly slot: SlotKey
  readonly title: string
  readonly lines: readonly string[]
  readonly handBack: HandBackRow | null
  readonly steps: readonly FeedLine[]
  readonly fallback: string | null
  readonly buttons: readonly PartButton[]
}

function noticeLines(notice: AskNotice | null): readonly string[] {
  return notice === null ? [] : [NOTICE_COPY[notice]]
}

function chooseButton(banner: AskBanner, choice: HeldChoice): PartButton | null {
  if (!banner.choices.includes(choice)) return null
  return { action: { kind: 'choose', key: banner.ask.key, choice }, label: CHOICE_LABEL[choice], tone: choiceTone(banner.choices, choice), enabled: banner.enabled.includes(choice) }
}

function keepButton(key: AskKey): PartButton {
  return { action: { kind: 'keep_control', key }, label: KEEP_CONTROL, tone: 'secondary', enabled: true }
}

function restoreButton(key: AskKey): PartButton {
  return { action: { kind: 'restore', key }, label: PAGE_SWITCH_COPY.show_question, tone: 'primary', enabled: true }
}

const TUCK_BUTTON: PartButton = { action: { kind: 'tuck' }, label: PAGE_SWITCH_COPY.back, tone: 'secondary', enabled: true }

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
  if (dock.panel !== null) return null
  const { banner, waiting } = dock
  if (waiting !== null && dock.presentation !== 'paying') return { lines: [askCopyOf(waiting.ask, waiting.task).title], button: restoreButton(waiting.ask.key) }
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

function swapOf<K extends string>(swap: Swap<K>, key: K | null, now: number): Swap<K> {
  if (key === swap.key) return swap
  return { key, settleAt: key === null ? null : now + SWAP_INERT_MS }
}

function runTitleOf(run: RunView): string {
  if (run.agent !== 'running') return RUN_COPY.halted
  return run.task === null ? RUN_COPY.noTask : STATUS_COPY[run.task.status]
}

const STEADY_HAND_BACK = ['watching', 'kept', 'returning', 'spent'] as const

const HAND_BACK_ROOM = STEADY_HAND_BACK.map((kind) => HAND_BACK_COPY[kind].line).reduce<string>((room, line) => (line !== null && line.length > room.length ? line : room), HAND_BACK_COPY.countdown.line(10))

function bannerButtons(dock: DockShown, banner: Banner): readonly PartButton[] {
  if (banner.kind === 'free') return [{ action: { kind: 'free_resume' }, label: freeActionOf(banner), tone: 'primary', enabled: banner.canResume }]
  const { ask } = banner
  const choices = banner.choices.flatMap((choice): readonly PartButton[] =>
    isHeldChoice(choice) ? [{ action: { kind: 'choose', key: ask.key, choice }, label: CHOICE_LABEL[choice], tone: choiceTone(banner.choices, choice), enabled: banner.enabled.includes(choice) }] : [],
  )
  if (banner.handingBack || dock.handBack === null) return choices
  return [...choices, { ...keepButton(ask.key), enabled: HAND_BACK_COPY[dock.handBack.kind].keep }]
}

function watchButtons(dock: DockShown): readonly PartButton[] {
  if (dock.presentation !== 'watch') return []
  const back: PartButton = { action: { kind: 'back' }, label: RUN_COPY.back, tone: 'secondary', enabled: true }
  if (dock.banner !== null) return [back]
  return [{ action: { kind: 'take_over' }, label: RUN_COPY.takeOver, tone: 'primary', enabled: dock.run.canTakeOver }, back]
}

function panelPartsOf(dock: DockShown, now: number): PanelParts | null {
  if (dock.panel === null) return null
  const { banner, run } = dock
  const text = banner === null ? null : bannerTextOf(banner, run.task)
  const lines = text === null ? [...(run.nowLine === null ? [] : [run.nowLine]), ...noticeLines(dock.notice)] : [...text.lines, ...(text.notice === null ? [] : [text.notice])]
  return {
    slot: `${dock.key}|panel`,
    title: text?.title ?? runTitleOf(run),
    lines,
    handBack: dock.handBack === null ? null : { line: handBackTextOf(dock.handBack, now).line, room: HAND_BACK_ROOM },
    steps: dock.presentation === 'watch' ? run.feed.slice(-STEP_COUNT) : [],
    fallback: text?.fallback ?? null,
    buttons: [...(dock.waiting === null ? [] : [restoreButton(dock.waiting.ask.key)]), ...(banner === null ? [] : bannerButtons(dock, banner)), ...watchButtons(dock), ...(dock.canTuck ? [TUCK_BUTTON] : [])],
  }
}

function buttonIdOf(button: PartButton): string {
  return button.action.kind === 'choose' ? button.action.choice : button.action.kind
}

function stepIdOf(step: FeedLine): string {
  return `/${step.toolUseId}:${step.outcome}`
}

function panelKeyOf(panel: PanelParts, place: CirclePlace): SwapKey {
  const lines = panel.lines.length + (panel.handBack === null ? 0 : 1) + (panel.fallback === null ? 0 : 1)
  return `${panel.slot}@${panel.buttons.map(buttonIdOf).join(',')}#${lines}${panel.steps.map(stepIdOf).join('')}@${place}`
}

function keysOf(dock: DockShown, label: LabelParts | null, panel: PanelParts | null, place: CirclePlace | null): DockKeys {
  if (place === null) return { label: null, panel: null }
  return { label: label === null ? null : `${slotOf(dock, label)}@${place}`, panel: panel === null ? null : panelKeyOf(panel, place) }
}

export function dockKeysOf(dock: DockShown, place: CirclePlace | null): DockKeys {
  return keysOf(dock, labelPartsOf(dock, 0), panelPartsOf(dock, 0), place)
}

export function dockSwapsOf(swaps: DockSwaps, dock: DockShown | null, place: CirclePlace | null, now: number): DockSwaps {
  const keys = dock === null ? null : dockKeysOf(dock, place)
  const label = swapOf(swaps.label, keys?.label ?? null, now)
  const panel = swapOf(swaps.panel, keys?.panel ?? null, now)
  return label === swaps.label && panel === swaps.panel ? swaps : { label, panel }
}

function dockButtonOf(button: PartButton, live: boolean): DockButton {
  return { action: button.action, label: button.label, tone: button.tone, disabled: !live || !button.enabled }
}

function markOf(dock: DockShown): DockMark {
  if (dock.asking || dock.waiting !== null) return 'needs_you'
  const { banner } = dock
  return banner !== null && !(banner.kind === 'ask' && banner.handingBack) ? 'you' : 'agent'
}

function swapLive<K extends string>(swap: Swap<K>, key: K | null, now: number): boolean {
  return key !== null && swap.key === key && liveAt(swap.settleAt, now)
}

export function dockViewOf(dock: DockShown, swaps: DockSwaps, place: CirclePlace | null, now: number): DockView {
  const label = labelPartsOf(dock, now)
  const panel = panelPartsOf(dock, now)
  const keys = keysOf(dock, label, panel, place)
  const labelLive = swapLive(swaps.label, keys.label, now)
  const panelLive = dock.panel !== null && now >= dock.panel.openedAt + SWAP_INERT_MS && swapLive(swaps.panel, keys.panel, now)
  return {
    mark: markOf(dock),
    expanded: dock.panel !== null,
    scrim: dock.presentation !== 'watch' && dock.panel !== null,
    label: label === null ? null : { slot: slotOf(dock, label), lines: label.lines, button: label.button === null ? null : dockButtonOf(label.button, labelLive), live: labelLive },
    panel:
      panel === null
        ? null
        : { slot: panel.slot, title: panel.title, lines: panel.lines, handBack: panel.handBack, steps: panel.steps, fallback: panel.fallback, buttons: panel.buttons.map((button) => dockButtonOf(button, panelLive)), live: panelLive },
  }
}

function earliest(times: readonly (number | null)[]): number | null {
  return times.reduce<number | null>((first, time) => (time === null ? first : first === null ? time : Math.min(first, time)), null)
}

export function dockWakeIn(dock: DockShown, swaps: DockSwaps, now: number): number | null {
  const opened = dock.panel === null ? null : wakeIn(dock.panel.openedAt + SWAP_INERT_MS, now)
  return earliest([wakeIn(swaps.label.settleAt, now), wakeIn(swaps.panel.settleAt, now), opened, handBackWakeIn(dock.handBack, now)])
}

interface Span {
  readonly top: number
  readonly bottom: number
}

type Vertical = { readonly top: number; readonly maxHeight: number } | { readonly bottom: number; readonly maxHeight: number }

function sideOf(side: DockSide, inset: number): { readonly left: number } | { readonly right: number } {
  return side === 'left' ? { left: inset } : { right: inset }
}

function limitsOf(g: DockGeometry): Span {
  return { top: g.top + DOCK.keyGap, bottom: g.height - Math.max(g.bottom, g.keyboard) - DOCK.keyGap }
}

function labelGrowsDown(circle: Rect, limits: Span): boolean {
  return limits.bottom - circle.y >= circle.y + DOCK.size - limits.top
}

function labelVerticalOf(circle: Rect, limits: Span, height: number): Vertical {
  if (labelGrowsDown(circle, limits)) return { top: circle.y, maxHeight: limits.bottom - circle.y }
  return { bottom: height - circle.y - DOCK.size, maxHeight: circle.y + DOCK.size - limits.top }
}

export function circlePlaceOf(spot: DockSpot, g: DockGeometry): CirclePlace {
  const circle = circleAt(spot, g)
  const limits = limitsOf(g)
  return `${spot.side}:${circle.y}:${labelGrowsDown(circle, limits) ? 'down' : 'up'}:${limits.top}:${limits.bottom}`
}

export function panelFloorOf(panel: Pick<NonNullable<DockView['panel']>, 'fallback' | 'buttons'>, fontScale: number): number {
  const scale = Math.max(1, fontScale)
  const buttons = panel.buttons.length
  const fallback = panel.fallback === null ? 0 : FOOTER_GAP + Math.ceil(FALLBACK_LINES * scale) * BODY_LINE * scale
  return PANEL_FRAME + TITLE_LINE * scale + fallback + buttons * BUTTON_HEIGHT * scale + Math.max(0, buttons - 1) * GAP
}

function panelVerticalOf(circle: Rect, limits: Span, height: number, floor: number): Vertical {
  const below = limits.bottom - (circle.y + DOCK.size + GAP)
  const above = circle.y - GAP - limits.top
  if (Math.max(below, above) < floor) return { top: limits.top, maxHeight: limits.bottom - limits.top }
  if (below >= above) return { top: circle.y + DOCK.size + GAP, maxHeight: below }
  return { bottom: height - circle.y + GAP, maxHeight: above }
}

export function dockLayoutOf(view: DockView | null, spot: DockSpot, g: DockGeometry): DockLayout {
  const circle = circleAt(spot, g)
  if (view === null) return { circle, label: null, panel: null }
  const limits = limitsOf(g)
  return {
    circle,
    label: view.label === null ? null : { position: 'absolute', ...sideOf(spot.side, DOCK.edge + DOCK.size + GAP), maxWidth: g.width - 2 * DOCK.edge - DOCK.size - GAP, ...labelVerticalOf(circle, limits, g.height) },
    panel:
      view.panel === null
        ? null
        : { position: 'absolute', ...sideOf(spot.side, DOCK.edge), width: Math.min(g.width - 2 * DOCK.edge, PANEL_WIDTH), ...panelVerticalOf(circle, limits, g.height, panelFloorOf(view.panel, g.fontScale)) },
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
    case 'restore':
      return { type: 'ask_restored', key: action.key }
    case 'tuck':
      return { type: 'page_tucked' }
  }
}

export type ReturnSlot = `${string}|${ReturnWait['kind']}|${AskKey | 'none'}`

export type ReturnSwap = Swap<ReturnSlot>

export const NO_RETURN_SWAP: ReturnSwap = { key: null, settleAt: null }

export type ReturnAction = { readonly kind: 'show'; readonly chatId: string } | { readonly kind: 'answer'; readonly key: AskKey }

export interface ReturnButton {
  readonly action: ReturnAction
  readonly label: string
  readonly tone: ChoiceTone
  readonly disabled: boolean
}

export interface ReturnView {
  readonly slot: ReturnSlot
  readonly mark: DockMark
  readonly line: string
  readonly sub: string | null
  readonly buttons: readonly ReturnButton[]
}

const RETURN_MARK: { readonly [K in ReturnWait['kind']]: DockMark } = { agent: 'agent', held: 'you', asking: 'needs_you', minimised: 'needs_you' }

function returnLineOf(target: ReturnTarget): string {
  switch (target.wait.kind) {
    case 'agent':
      return STATUS_COPY[target.status]
    case 'held':
      return PAGE_SWITCH_COPY.held
    case 'asking':
    case 'minimised':
      return PAGE_SWITCH_COPY.needs_you
  }
}

function slotOfTarget(target: ReturnTarget): ReturnSlot {
  const { wait } = target
  return `${encodeURIComponent(target.chatId)}|${wait.kind}|${wait.kind === 'minimised' ? wait.key : 'none'}`
}

export function returnSlotOf(target: ReturnTarget | null): ReturnSlot | null {
  return target === null ? null : slotOfTarget(target)
}

export function returnSwapOf(swap: ReturnSwap, slot: ReturnSlot | null, now: number): ReturnSwap {
  return swapOf(swap, slot, now)
}

export function returnWakeIn(swap: ReturnSwap, now: number): number | null {
  return wakeIn(swap.settleAt, now)
}

export function returnViewOf(target: ReturnTarget, swap: ReturnSwap, now: number): ReturnView {
  const slot = slotOfTarget(target)
  const live = swapLive(swap, slot, now)
  const show: ReturnButton = { action: { kind: 'show', chatId: target.chatId }, label: RETURN_COPY.open, tone: 'secondary', disabled: !live }
  const { wait } = target
  return {
    slot,
    mark: RETURN_MARK[wait.kind],
    line: returnLineOf(target),
    sub: target.elsewhere ? RETURN_COPY.elsewhere : target.step,
    buttons: wait.kind === 'minimised' ? [show, { action: { kind: 'answer', key: wait.key }, label: PAGE_SWITCH_COPY.answer, tone: 'primary', disabled: !live }] : [show],
  }
}

export function returnActionOf(action: ReturnAction): UiAction {
  return action.kind === 'show' ? { type: 'page_shown', chatId: action.chatId } : { type: 'ask_restored', key: action.key }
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
    .minDistance(TAP_SLOP)
    .onStart(() => moves.start())
    .onUpdate((event) => moves.move(event.translationX, event.translationY))
    .onEnd((event) => moves.drop(event.translationX, event.translationY, event.velocityX))
    .onFinalize(() => moves.finish())
}

export function dockTapOf<T extends WatchTapBuilder<T>>(tap: T, toggle: () => void): T {
  return watchTapOf(tap, true, toggle)
}
