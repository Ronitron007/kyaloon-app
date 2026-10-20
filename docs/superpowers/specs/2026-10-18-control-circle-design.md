# Control circle and return bar: design (2026-10-18)

Base: branch `abhay/node-22-control-circle`, on PR #31 (head `73bd43e`). Owner direction: `2026-10-18-control-circle-direction.md`. Code map and the two design candidates: `docs/superpowers/trails/2026-10-18-control-circle/`.

## Problem

In Watch, the page shows in only 55 percent of the screen (`watchHeight`). The run status, the step lines, "Back to chat" and "Take over" fill the rest. In a take-over, a banner sits above the page and makes the web view smaller (N22-D32). From chat, only the Start card "Watch" button leads back to the page, and that card moves out of view when the chat scrolls.

These constraints shape the design:

- One `AgentBrowserView` serves the whole app. It never unmounts and never moves in the tree (N22-D3, N22-D33).
- Take-over controls must sit inside the modal layer root (N22-R45).
- The iOS 26 back swipe starts anywhere on the run route, so a large touch target above the navigator takes it (N22-R54).
- The UI reads no page content (invariant 11). The circle avoids store chrome by fixed geometry only.

## Decisions

| ID | Decision |
|---|---|
| CC-D1 | The page view has one rect in every presentation: `pageRectOf(screen, insets)` = `{0, top, W, H − top − bottom}`. No presentation changes the size or the place of the page. |
| CC-D2 | A new `AgentDock` is the last child of the layer root, after the clip. It holds the control circle, the label beside the circle, and the control panel. The take-over banner goes away. Its data (`bannerOf`, `bannerViewOf`) feeds the dock. |
| CC-D3 | `RunScreen` keeps only a full-screen `WatchTarget` while the page shows, and an end view after the task. The run status and the steps move into the dock panel. |
| CC-D4 | The pure model owns the open panel (`DockState.panel`). A tap on the page while the panel is open only closes the panel. |
| CC-D5 | An ask in the `asking` phase gets answers only on its sheet. A held ask or a hold gets answers only in the dock. Dock buttons carry only a `HeldChoice`, so "I will pay" stays on the payment review card. |
| CC-D6 | The circle can be dragged. On release it snaps to the nearer side edge, 20 pt in, inside a band that keeps it off the store header, the store bottom bar and the keyboard. The default place is the right edge at 30 percent of the band. |
| CC-D7 | A pinned `PageReturnBar` above the chat composer opens the page of a live task with `openRun(chatId)`. It works for a task in any chat. The Start card button "Watch" becomes "Show the page". |
| CC-D8 | A tap on the page in Watch still starts a take-over (N22-R34 stays). The owner can change this later. It is one rule in `watchTargetOf`. |
| CC-D9 | The ask sheets stay as they are in this change. A minimise of a sheet into the circle is a follow-up. Done on 2026-10-20 by `2026-10-20-page-switch-design.md`, PS-D6 to PS-D8. |
| CC-D10 | The Expo dev-client gear is not app UI. Only Debug builds show it. No code change. |

Rejected for this change: a rename of `Banner` to `Hold` (churn across four open PRs), a minimise for the ask sheets (CC-D9), and a fixed circle (it covers the same spot of every login or payment page).

## Usage (caller's view)

While a task is live, the page fills the screen and one circle floats at the right edge. A tap on the circle opens the panel: the status, the newest steps, "Take over" and "Back to chat". A second tap on the circle, or a tap on the page, closes the panel. In a take-over, a label beside the circle carries the next action: "Resume", "Keep control" during the hand-back countdown, or "I paid". The user can drag the circle to either side. In chat, a bar above the composer opens the page.

```tsx
const props = layerProps(frameOf(presentation, screen), pageRectOf(screen, insets), panelOpen)
<View {...props.root}>
  <View {...props.clip}><AgentBrowserView key={dataStoreId} dataStoreId={dataStoreId} style={props.page.style} /></View>
  <AgentDock onBack={onBack} />
</View>

const dock = useAgentUiSelector(dockOf, sameData)
const view = dock.kind === 'dock' ? dockViewOf(dock, slot, Date.now()) : null
const layout = dockLayoutOf(view, spot, useDockGeometry())
const gesture = Gesture.Exclusive(dockPanOf(Gesture.Pan(), moves), dockTapOf(Gesture.Tap(), () => dispatch({ type: 'dock_toggled' })))

const tap = useMemo(() => watchTapOf(Gesture.Tap(), enabled, () => dispatch({ type: 'watch_tapped' })), [enabled, dispatch])
<GestureDetector gesture={tap}><View collapsable={false} accessible={false} className="absolute inset-0" /></GestureDetector>

const target = useAgentUiSelector(returnOf, sameData)
<Button onPress={() => openRun(target.chatId)}>...</Button>
```

## Shape

### Model

```ts
export type DockKey = `${Presentation['kind']}:${string}:${BannerKey | 'none'}`
export interface DockState {
  readonly panel: { readonly key: DockKey; readonly openedAt: number } | null
}
export type UiAction = ExistingUiAction
  | { readonly type: 'dock_toggled' }
  | { readonly type: 'dock_closed' }
  | { readonly type: 'watch_tapped' }

export type HeldChoice = Exclude<Choice, 'pay' | 'take_over' | 'accept' | 'reject' | 'approve' | 'decline' | 'do_not_buy'>

export type Dock = { readonly kind: 'none' } | {
  readonly kind: 'dock'
  readonly key: DockKey
  readonly chatId: string
  readonly modal: boolean
  readonly run: RunView
  readonly banner: Banner | null
  readonly handBack: HandBackView | null
  readonly asking: boolean
  readonly notice: AskNotice | null
  readonly panel: { readonly openedAt: number } | null
}
export interface ReturnTarget {
  readonly chatId: string
  readonly status: TaskStatus
  readonly step: string | null
  readonly needsYou: boolean
  readonly elsewhere: boolean
}

export function dockKeyOf(state: AgentUiState): DockKey | null
export function panelOpenOf(state: AgentUiState): boolean
export function dockOf(state: AgentUiState): Dock
export function watchTargetOf(state: AgentUiState, chatId: string): { readonly shown: boolean; readonly enabled: boolean }
export function returnOf(state: AgentUiState, activeChatId: string | null): ReturnTarget | null
```

- `dockKeyOf` is null on a hidden page with no hold that resumes. While a held ask resumes, the dock shows on every route (N22-R35).
- `watchTargetOf`: `shown` is `STATUS_RULES[status].watch`. `enabled` is `canFreeTakeOver || panelOpenOf(state)`.
- `returnOf` is null on the run route, while the dock shows, and with no live task. The chat of an open ask wins over `liveChat`. `elsewhere` is true when that chat is not `activeChatId`.

| Event | Guard | Result |
|---|---|---|
| `dock_toggled` | `dockKeyOf` not null | open on the current key at `at`, or close |
| `dock_closed` | none | `panel: null` |
| `watch_tapped` | | panel open: close it. Else the existing `free_take_over` row |

No row emits an effect, except `watch_tapped` when it falls through to `free_take_over`. A final pass, `dockKept(startsSent(handedBack(pageKept(choreKept(rowOf(...))))))`, closes a panel whose key is not `dockKeyOf(state)`. It returns the same object when nothing changes. So a panel never opens again by itself after a take-over and a resume.

### Frame

```ts
export interface LayerFrame { readonly opacity: 0 | 1; readonly full: boolean; readonly clip: Rect }
export function frameOf(presentation: Presentation, screen: Size, hidden?: HiddenPlacement): LayerFrame
export function pageRectOf(screen: Size, insets: Insets): Rect
export function layerProps(frame: LayerFrame, page: Rect, panelOpen: boolean): LayerProps
```

`pageRectOf` takes no presentation, so the type makes a resize impossible. `watchHeight`, the banner slot style and the banner height state go away.

| Presentation | Clip | Opacity | Clip touches | Clip VoiceOver | Root modal | Dock |
|---|---|---|---|---|---|---|
| `hidden` transparent / offscreen | `{0,0,W,H}` / `{W,0,W,H}` | 0 / 1 | none | hidden | no | only while a hold resumes |
| `watch` | `{0,0,W,H}` | 1 | none | hidden | no | circle, plus a label for a notice |
| `take_over`, `paying` | `{0,0,W,H}`, `bg-background` | 1 | auto | reachable, hidden while the panel is open | yes | circle and label |

### Dock (`agent-ui-dock.ts`, pure)

```ts
export const DOCK = { size: 52, edge: 20, headBand: 112, footBand: 96, keyGap: 12, slop: 10 } as const
export const DEFAULT_SPOT: DockSpot = { side: 'right', at: 0.3 }
export interface DockSpot { readonly side: 'left' | 'right'; readonly at: number }
export type DockAction =
  | { readonly kind: 'choose'; readonly key: AskKey; readonly choice: HeldChoice }
  | { readonly kind: 'free_resume' }
  | { readonly kind: 'keep_control'; readonly key: AskKey }
  | { readonly kind: 'take_over' }
  | { readonly kind: 'back' }
export type SlotKey = `${DockKey}|${DockAction['kind'] | 'panel'}`
export interface DockGeometry { readonly width: number; readonly height: number; readonly top: number; readonly bottom: number; readonly keyboard: number }
export interface DockButton { readonly action: DockAction; readonly label: string; readonly tone: ChoiceTone; readonly disabled: boolean }
export interface SlotSwap { readonly key: SlotKey | null; readonly settleAt: number | null }
export interface DockLayout { readonly circle: Rect; readonly label: Style | null; readonly panel: { readonly style: Style; readonly maxHeight: number } | null; readonly scrim: boolean }
export interface DockView {
  readonly mark: 'agent' | 'you' | 'needs_you'
  readonly expanded: boolean
  readonly scrim: boolean
  readonly label: { readonly slot: SlotKey; readonly lines: readonly string[]; readonly button: DockButton | null } | null
  readonly panel: { readonly slot: SlotKey; readonly title: string; readonly lines: readonly string[]; readonly steps: readonly FeedLine[]; readonly buttons: readonly DockButton[] } | null
}

export function bandOf(g: DockGeometry): { readonly top: number; readonly bottom: number }
export function circleAt(spot: DockSpot, g: DockGeometry): Rect
export function spotOf(drop: { readonly x: number; readonly y: number; readonly vx: number }, g: DockGeometry): DockSpot
export function dockLayoutOf(view: DockView | null, spot: DockSpot, g: DockGeometry): DockLayout
export function dockViewOf(dock: DockShown, slot: SlotSwap, now: number): DockView
export function slotSwapOf(swap: SlotSwap, key: SlotKey | null, now: number): SlotSwap
export function dockWakeIn(dock: DockShown, slot: SlotSwap, now: number): number | null
export function dockPanOf<T extends DockPanBuilder<T>>(pan: T, moves: DockMoves): T
export function dockTapOf<T extends WatchTapBuilder<T>>(tap: T, toggle: () => void): T
```

Label rules. The panel always holds every control. The label holds one line set and at most one button:

| State | Label lines | Label button |
|---|---|---|
| Watch, nothing waits | no label | |
| Watch, `freeNotice` | "The browser is not ready. Try again." | none |
| Free hold / stopped | "You are in control." / "The agent stopped." | Resume agent / Close |
| Held resolve or commit | the ask title | Resume |
| Countdown / kept | "The agent continues in N s." / "You keep control." | Keep control / Resume |
| Spent, or a notice | the ask title, the notice | Resume |
| Handing back | "The page goes back to the agent." | none |
| Paying | "Pay on the page.", `UPI_FALLBACK` | I paid |

The panel holds the old banner and the old lower half of the run screen:

- The title, the banner lines, and `TAP_PAY` and `UPI_FALLBACK` while paying.
- The hand-back line, and the last three steps.
- The buttons. Watch: Take over, Back to chat. Held ask: every `choicesOf` button and Keep control. Free hold: Resume agent. Paying: I paid, I did not pay, Give control back.
- A take-over has no Back to chat, because its frame shows on every route.

The mark of the circle:

- An `asking` ask gives `needs_you` (forest-green fill, "?").
- A hold that does not hand back gives `you` (ink fill, a hand).
- Else `agent` (surface fill, a cart).

Circle, label and panel share one frame: `border-2 border-foreground`, `bg-surface`, and a hard ink shadow, made of a second shape offset by 3 pt. No pulse. A mark change cross-fades in 150 ms.

### Geometry and the drag

- `bandOf`: `top = top + 112`. `bottom = H − max(bottom + 96, keyboard + 12) − 52`, never above `top`.
- The head band clears the store header (back arrow, address, search icon) and the search row. The foot band clears "View Cart" and an ADD row.
- The circle sits 20 pt in from its edge, at `at` along the band, so the keyboard pushes it up.
- The default spot `{ right, 0.3 }` stays above the lower half, where Blinkit opens its login and OTP sheets, on the side where no back swipe starts.
- `spotOf` snaps to the nearer edge after a 0.1 s fling projection. The spot is session state in `AgentDock`.
- `dockPanOf` uses `runOnJS(true)` and `minDistance(10)`. `dockTapOf` uses `maxDistance(10)`. In `Gesture.Exclusive(pan, tap)`, a move under 10 pt is a tap, and a longer move is a drag. A drag moves Reanimated shared values, closes the panel and hides the label until the drop.

Why the drag does not fight the back swipe or a page tap:

1. UIKit gives a touch only to recognizers on its hit-test view and that view's ancestors. The pop recognizers sit on the navigation controller view inside the `Stack` host. The dock descends from the layer root, a sibling of that host. So the two touch sets do not overlap.
2. In Watch the root and the dock host are `box-none` and the clip is `none`. Only the circle, the label and an open panel hit-test. Every other point reaches `WatchTarget` and the pop recognizers, as today. `dockLayoutOf` never gives a scrim in Watch.
3. A touch stays bound to its first hit-test view, so a drag of the circle never becomes a page tap.
4. The circle never enters the 20 pt edge strips.
5. In a take-over the clip takes every touch, so no back swipe exists, and the circle sits above the clip.

The cost: a back swipe that starts on the 52 pt circle drags the circle.

### Tree, back to front

```
GestureHandlerRootView > HeroUINativeProvider (sheet portal, frontmost)
  AgentUiProvider
    1 Stack: "/" ChatScreen (PageReturnBar above ChatComposer)
             "/task/[id]" RunScreen: bg-background > WatchTarget (inset-0), or RunEnd
    2 layer root (absolute, box-none, modal in a take-over)
        a clip (static) > AgentBrowserView (static)
        b AgentDock host (static, box-none): scrim (take-over, panel open), panel, label, circle
    3 AskSurfaceHost: ConsentOverlay | BottomSheet
```

Only children of the dock host mount and unmount.

### The return bar

`PageReturnBar` sits in the `KeyboardStickyView` above the composer, so it never scrolls away. It is one full-width HeroUI `Button` in the dock frame, with a 36 pt copy of the mark.

- Line: `STATUS_COPY[status]`, or "The agent needs you." when an answer waits.
- Sub-line: the newest step, or "The task is in another chat." (CC-R24)
- Button text: "Show the page".
- It calls `openRun(chatId)` and does not switch the chat.

## Accessibility

- VoiceOver order: the label, then the circle ("Agent controls", its value from the mark, `expanded`). When the panel opens, focus moves to its title, then the steps ("Done" on each check), then the buttons. `onAccessibilityEscape` sends `dock_closed`.
- In a take-over the root stays modal, with the dock inside it. With the panel open, `layerProps` also hides the clip from VoiceOver, to match the scrim.
- 300 ms inert: a label slot that appears or changes (also Resume to Keep control), and a panel for 300 ms after it opens (`openedAt`). Inert buttons render `isDisabled`.
- Largest Dynamic Type: the circle stays 52 pt. The label wraps with no `numberOfLines`, so the UPI fallback is never cut, and its body scrolls inside the band. The panel buttons stack full width below a scrolling body (N22-R72). The return bar wraps its button below the text.

## Spec row amendments (node 22 spec and hand-back spec)

| Row | New text |
|---|---|
| N22-D9 | The UPI fallback shows on every payment take-over, in the dock label, or in the panel while it is open (CC-R19). |
| N22-D11 | The run route is bare behind the page, with an end view after the task. |
| N22-D25 | The sheet keeps "Open chat". The return bar opens a live task in any chat with `openRun`. |
| N22-D32 | The page view has one rect, `pageRectOf`, in every presentation. |
| N22-D33 | The layer root renders after the `Stack`, with the clip and the dock as static children. No unmount, no `display:none`, no `zIndex` change. |
| N22-R25 | "I will pay" shows only on the review card. The dock carries only `HeldChoice`. |
| N22-R34 | Watch takes no page touch. A free take-over starts from the Watch target or the panel. |
| N22-R35 | While a held ask resumes, the dock shows it with the exits on, on every route. |
| N22-R45 | The dock renders inside the modal layer root, after the clip. |
| N22-R54 | The full-screen Watch target is in the stack screen. Above the navigator, only the circle, the label and an open panel take touches. Watch has no scrim. |
| N22-R56, R73, R74, R87 | Add: a new dock label slot and a new panel are inert for 300 ms. |
| N22-R59 | The layer calls `frameOf(presentation, screen)` and `pageRectOf(screen, insets)`. |
| N22-R72 | Add: the panel body scrolls above a fixed footer. |
| Frame table, invariant 13 | The table above. Test: the page rect does not depend on the presentation. |
| Hand-back, "The banner" | The countdown shows in the dock label, whose button becomes Keep control. |

New rows N22-D57 to N22-D61 point to CC-D2, CC-D6, CC-D5, CC-D4 and CC-D7.

## Test plan

Changed:

- `ui-guard`: `MIGRATED` adds `AgentDock.tsx` and `PageReturnBar.tsx` at 0 styles. The N6 regex uses `watch_tapped`.
- `agent-ui-layer`: no banner input, full-window clips. The banner source checks move to `AgentDock.tsx`. The no-gesture guard stays on the layer.
- `agent-ui-view`: the banner text and swap tests become label and slot tests.
- `agent-ui-model`: the `frameOf` cases, no `watchHeight` test, the page rect property.
- `agent-ui-trace`: `dock_touch`.
- `agent-ui-copy`: the new strings, and the paying label pinned.

| New test | Defect it catches |
|---|---|
| `pageRectOf` equals the view rect of every presentation | a frame that resizes the page while the agent acts |
| `dockLayoutOf` has no scrim in Watch for any input | a dock catcher that takes the iOS 26 back swipe |
| `circleAt` stays out of the edge strips, both bands and the keyboard, also at 375 by 667 | a circle on the store header, the cart bar or under the keyboard |
| `spotOf` snaps to the nearer edge inside the band | a circle left in the middle of the screen |
| the pan starts at 10 pt, the tap fails at 10 pt | a drag that opens the panel, or a tap that moves the circle |
| property: no dock button answers an `asking` ask or carries `pay` | "I will pay" outside the review card |
| the paying label holds `UPI_FALLBACK`, panel open or closed | a payment take-over with no fallback |
| a label slot swap is off at 299 ms, on at 300 ms | a Resume tap that lands on Keep control |
| `watch_tapped` with the panel open only closes it | a tap meant to close the panel that pauses the agent |
| property: an open panel has the current `dockKeyOf` | a panel that opens again by itself after a resume |
| the panel buttons are off for 300 ms after `dock_toggled` | a double tap on the circle that hits Take over |
| `returnOf`: another chat, an ask over running, null on the run route, after the end and while a dock shows | a bar that opens the wrong chat, or two page controls |
| a resuming ask shows in the dock on the chat route, End task on | no control for 15 s during a hand-back |
| source: `<AgentDock` after the clip, a scrim only under `layout.scrim`, `<PageReturnBar` inside `KeyboardStickyView` | a dock outside the modal root, or a bar that scrolls away |

## Copy

| Key | Text |
|---|---|
| `DOCK_COPY.circle` | Agent controls |
| `DOCK_COPY.you` | You are in control. |
| `DOCK_COPY.stopped` | The agent stopped. |
| `DOCK_COPY.kept` | You keep control. |
| `DOCK_COPY.pay` | Pay on the page. |
| `DOCK_COPY.steps` | Last steps |
| `RETURN_COPY.open` | Show the page |
| `RETURN_COPY.needs_you` | The agent needs you. |
| `RETURN_COPY.elsewhere` | The task is in another chat. (CC-R24) |

Reused: `STATUS_COPY`, `RUN_COPY`, `HAND_BACK_COPY`, `KEEP_CONTROL`, `RESUME_AGENT`, `CLOSE_PAGE`, `CHOICE_LABEL`, `TAP_PAY`, `UPI_FALLBACK`, `NOTICE_COPY`, `BANNER_COPY`. The Start card label "Watch" becomes `RETURN_COPY.open`.

## Synthesis decision

Two Opus runners drew candidates. Both are in the trail folder.

- **Base: candidate A, "one dock above the page".** It meets the owner's words: every page control lives in one circle and one panel, and the page never shrinks. Candidate B kept a 56 pt strip in a take-over, which the owner can read as "still a banner".
- **Taken from B:** keep the `Banner` names and the banner data functions, keep the ask sheets as they are, and keep the page tap take-over in Watch. Each cut lowers the churn on the four open PRs (#27, #29, #30, #31).
- **Rejected from A:** the minimise of the ask sheets (follow-up, CC-D9) and the `Banner` to `Hold` rename.
- **Rejected from B:** the fixed top-left circle (it covers the same spot of every login page) and the panel flag in component state (a page tap meant to close the panel would take over).

## Tradeoffs accepted

- We accept one UI fact in the pure model (`DockState.panel`) in exchange for one owner of the panel and a safe page tap.
- We accept a page 34 pt shorter than the old Watch frame in exchange for one rect, and a store bar above the home strip.
- We accept a label over part of the page in a take-over in exchange for no banner. The user can drag it away.
- We accept fixed bands that cannot see the store chrome in exchange for invariant 11.
- We accept 300 ms before a new label button works in exchange for one inert rule with no exception.

## Alternatives considered

- Keep the banner for take-overs and add a Watch-only circle: two hosts for one set of controls, and the page still shrinks.
- The dock as a sibling after the layer root: the modal root hides it from VoiceOver.
- A fixed circle: it covers the same spot in every take-over, such as a login field or a UPI row.
- The dock inside the stack screen: a stack screen renders under the layer, so the page covers it.
- A scrim to close the panel in Watch: it blocks the back swipe while the panel is open. The scrim stays only in a take-over, where no back swipe exists.

## Open questions and risks

1. Does the default spot `{ right, 0.3 }` suit the Blinkit list, product, login and payment pages?
2. Device checks: a back swipe beside the circle, a drag near the left edge, the Blinkit cart bar in the new rect, VoiceOver with the panel open, the largest Dynamic Type.
3. `AgentLab` controls sit under a full-screen page. The layer takes `onBack`, so the lab maps Back to chat to `route_blurred`.
4. The agent viewport loses 34 pt one time. A stored trace that depends on the old height needs a check.
5. Should the paying label also hold "I did not pay"? Today the label holds only "I paid", and "I did not pay" and "Give control back" are in the panel (CC-R27). If the owner says yes, the label table must allow two buttons while paying.

## Implementation reconciliation

Built on 2026-10-18 on `abhay/node-22-control-circle`, from the plan `docs/superpowers/plans/2026-10-18-control-circle.md`. Each row is a deviation from the shape above, or a detail that the shape leaves out. No row changes invariants 7, 11, 14, 15 or 18, or the payment rules N22-R25, N22-D9, N22-D8 and N22-D5. CC-R19 and CC-R27 change only the wording of N22-D9 and N22-D8 to the dock. The rules stay.

| ID | Change | Why |
|---|---|---|
| CC-R1 | `Dock` carries `presentation: Presentation['kind']` in place of `modal: boolean`. | The panel needs Watch apart from hidden: Take over and Back to chat show only in Watch. One field cannot contradict itself, and two flags can. The dock derives `modal` from it. |
| CC-R2 | `SlotKey` has a third tail, `'none'`, for a label with no button. `labelSlotOf(dock)` gives the label slot, and a slot whose key does not match the label keeps the button off. | A label with lines and no button (a notice, the hand-back line) still needs a key. When a button appears in it, the key changes, so the button is inert for 300 ms. |
| CC-R3 | A label slot that appears after none is inert for 300 ms too. The old banner was live at once after none (N22-R74). | The accessibility section says "a label slot that appears or changes". The take-over label appears right after a tap on Take over. |
| CC-R4 | The panel takes the side of the circle with more room inside the safe area. The label grows the other way from the circle, inside the safe area, not only inside the band. | The label shows with the panel open (N22-D9), so the two must not overlap. A label inside the band has only 52 pt when the circle is at the band top. The circle itself stays inside the band. A property checks that the label and an open panel never overlap. |
| CC-R5 | `bannerViewOf`, `BannerView`, `BannerSwap`, `bannerSwapOf`, `bannerWakeIn`, `NO_BANNER`, `handBackLineOf`, `bannerTouch`, `bannerSlotStyle` and `watchHeight` are deleted. The dock reads `bannerOf` and `bannerTextOf`. `BannerKey` and `bannerKeyOf` move, unchanged, to `agent-ui-select.ts`. | No caller stays after the banner goes. `slotSwapOf` replaces `bannerSwapOf`. The names `Banner`, `bannerOf` and `bannerTextOf` stay, as the synthesis asks. |
| CC-R6 | The marks are text glyphs in the system type: "Agent", "You" and "?". `DOCK_MARK_COPY` holds each glyph and its VoiceOver value. | `src/components/icons/ChatIcons.tsx` has no cart icon and no hand icon. The glyph does not scale with Dynamic Type, so it stays inside the 52 pt circle. Two SVG icons are a follow-up. |
| CC-R7 | The panel shows no Keep control while a held ask hands back. | The resume is already in flight, so a tap changes nothing that the user sees. |
| CC-R8 | The panel title is the banner title, else the run status. The Watch panel lines are the now line and the free notice. | The run screen is bare now, so the panel holds what its lower half held. |
| CC-R9 | `dockTapOf` is `watchTapOf` with `enabled` true: 10 pt max distance and a 60 s max duration. | One tested tap rule. `DOCK.slop` and the Watch slop are both 10 pt. |
| CC-R10 | The circle snaps to its spot with a 150 ms timing animation. The dock timer re-arms on each tick. | A snap with no animation jumps. A timer keyed only by the wake time does not re-arm when two wakes are equal. |
| CC-R11 | The lab Watch target covers the whole lab, and only while the presentation is `watch`. The lab maps Back to chat to `route_blurred`. | The lab route can be blurred while the task is live. A target over a hidden page would block the lab controls. |
| CC-R12 | `pressHandlers` takes `'dock'` in place of `'banner'`, and `dockTouch` logs `agent_ui.dock_touch`. `START_CARD_COPY.watch` is gone. | The banner is gone. The Start card uses `RETURN_COPY.open`. |
| CC-R13 | The layer root and the dock render before the page view mounts. Only the clip waits for the data store ID. | The run screen is bare. Without the dock, a watched task whose data store loads late or fails showed a blank screen with no Back to chat (review finding 2). |
| CC-R14 | `DockMoves` has `finish()`, which the pan calls in `onFinalize`. The dock also clears the drag when it hides, and the drop reads the geometry from a ref. | A drag that the system cancels, or a dock that hides mid-drag, left the drag flag set, and the flag hides the label, also the paying label with the UPI fallback (review finding 1). |
| CC-R15 | While a chore watch exists, the panel keeps Keep control in its footer slot, off when `HAND_BACK_COPY[kind].keep` is false. The panel view has a `handBack` row apart from `lines`: the live line over an invisible copy of the longest hand-back line (`HAND_BACK_ROOM`), so the row keeps one height for watching, the countdown and kept. A held ask that hands back still shows no Keep control (CC-R7), because its dock key differs. | Review B1: Keep control removed itself and the kept line grew the body in one live panel slot, so a double tap on Keep control landed on End task and sent `cancelled`. This is the defect class of N22-R26. |
| CC-R16 | The dock keeps two swaps, `DockSwaps { label, panel }`. The panel swap key is the panel slot plus the button kinds and the body line count (`panelKeyOf`). A new key keeps every panel button off for 300 ms, on top of the 300 ms after `openedAt`. `dockKeysOf` replaces `labelSlotOf`, and `dockSwapsOf` replaces the single label swap. The countdown seconds change only the text, so the panel stays live while it counts. | Review B1, part two: any change of the buttons or of the lines in one panel slot can move the footer. One inert rule covers every such change, also a new step row or a notice in the Watch panel. |
| CC-R17 | `DockState` has `closedAt`. `watch_tapped` that closes the panel stores its time. A `watch_tapped` within `SWAP_INERT_MS` (300 ms) of that time does nothing. `SWAP_INERT_MS` moves to `agent-ui-state.ts`, so the reducer and the views read one constant. The C6 property taps the Watch target after that window. | Review M2: a double tap on the page closed the panel with the first tap and started a take-over with the second, 120 ms later. |
| CC-R18 | `CHORE_GUARDS` has a fifth guard, `panel`, that holds while the control panel is open. The guard reads `state.dock.panel`, which `dockKept` keeps equal to `panelOpenOf(state)` after every event (the CC-D4 property "an open panel always has the current dock key"). The hand-back module cannot import the selectors, because `agent-ui-select.ts` imports it. The native `quiet_ms` check needs no change, because the model opens no resume. This amends HB-D8. | Review M7: in a take-over the open panel has the scrim, so no touch reaches the page and the idle rule arms by construction. The return then answered `resolved` while the user read the panel to choose "I cannot do this" or "End task". |
| CC-R19 | The label hides while the panel is open. The panel already holds every line and button, also `TAP_PAY` and the UPI fallback while paying, so N22-D9 stays met. The label key is null while the panel is open, so a label that comes back after a close is off for 300 ms. The label and the panel never show together, so the CC-R4 overlap rule has nothing left to keep apart. The copy has one source per sentence: "You are in control.", "Pay on the page.", "The agent stopped.", "You keep control." and "The agent needs you." are each one constant, and the longer strings build on them. | Device run 1, D1: the label repeated the primary button below the open panel ("Resume", "I paid"), which is the clutter the owner asked to remove. Review N1: the kept and paying lines showed twice with the panel open, and two constants held equal strings. |
| CC-R20 | The label grows toward the side of the circle with more room inside the safe area, from the circle top down or from the circle bottom up. The label flashes its scroll indicators when it mounts, as the ask card does (W1). | Review M5: the label grew away from the panel side also with the panel closed, so at the band top the paying label had 152 pt and could cut the last UPI line with no scroll cue. Since CC-R19 the label never shows with the panel, so the panel side no longer limits it. |
| CC-R21 | The label key holds the label place, `labelPlaceOf(spot, geometry)` (`side:y:up` or `side:y:down`). During a drag the place is null: the label stays on screen at its last place with every line, and its button stays off. A drop, a drag that ends in place, and a keyboard that moves the band each give a new key, so the button is off for 300 ms at the new place. The drag no longer hides the label. | Review M1: the label came back live at once at a new place after a drop, so a quick tap on the page could hit "I paid" or "Resume". Review M3: the drag hid the label, so no UPI fallback showed while the finger moved the circle in a payment take-over (N22-D9). |
| CC-R22 | `dockLayoutOf` reads the button count of the open panel and asks for `panelFloorOf(buttons)`: the 2 pt borders, the 16 pt padding, the 12 pt footer gap, one 28 pt title line, and 40 pt per button with 8 pt between. The panel takes the side with more room when that room holds the floor. When neither side holds it, the panel takes the whole span inside the limits and covers the circle, which the scrim, a page tap or Escape still closes. `DockLayout.panel` is now the style alone, because `maxHeight` repeated `style.maxHeight` (review N3). The tests measure the floor against the limits, not the `maxHeight` box. | Review M4: with the keyboard up on 390 by 844, a held login panel got 191 pt below the circle, so the body shrank to zero and the four-button footer ran under the keyboard. The old property measured the `maxHeight` box, so it passed for the wrong reason. |
| CC-R23 | Only the Watch panel shows "Last steps". A take-over, paying or resuming panel shows the title, the ask lines, the hand-back row and the buttons. | Device run 1, D2: in a take-over panel the "Last steps" heading showed with no visible step line under four buttons. The agent does not act during a take-over, so the steps add nothing there. |
| CC-R24 | An open panel gets the scrim in every presentation but Watch: a take-over, paying, and `hidden`, where the dock shows only while a held ask resumes, mostly on the chat route. A tap on the scrim closes the panel. Watch keeps no scrim, so the back swipe stays free there (N22-R54). The scrim fact lives only in `DockView.scrim`, and `DockLayout.scrim` is gone. The scrim test now varies what the scrim reads, the presentation and the panel. `RETURN_COPY.elsewhere` is the sentence "The task is in another chat." | Review N7: on the chat route the open panel had no tap-out, so a tap on the transcript acted on the chat and the panel stayed open. "In another chat." was a fragment. Review N3 and N5: the view and the layout held the same scrim fact, and the old scrim test varied the spot and the phone, which the scrim does not read. |
| CC-R25 | `PageReturnBar` takes `onOpen(chatId)`. The chat screen passes `openRun`. The lab panel renders the bar with `onOpen` mapped to `route_focused`, as Back to chat maps to `route_blurred` (CC-R11). Dev only. | Device run 1, D3: the lab has no chat screen, so a device check could not see the return bar when the lab route was chat. In the lab, `openRun` would push the real task route. |
| CC-R26 | Clean-up. The barrel no longer exports `bannerKeyOf`, `BannerKey`, `DockState`, `Insets` and `Size`, and `rectStyle` is local to the layer (N22-R59). `Dock.chatId` is gone, because no production code read it. The dock reads `liveAt` and `wakeIn` from `agent-ui-view.ts` in place of its own copies. `TAP_SLOP` (10 pt) is the one constant for the Watch tap, the circle tap and the start of the circle pan, and `DOCK.slop` is gone. `DockView.label.live` and `DockView.panel.live` carry the live flag of the slot, and the Debug touch trace reads them. New tests: a source check that the layer gives the page `pageRectOf(screen, insets)`, and a label swap from an ask to a stopped hold that keeps Close off for 300 ms. | Review N2 to N6. N4: the trace derived `live` from `button.disabled`, so a button that the model turned off logged `live: false` after the window. N6: the dropped banner test (ask to free) had no dock version, and that is the case where a second tap closes the page. |
| CC-R27 | N22-D8 now names the dock: the label shows "I paid" with the UPI fallback, and the panel shows "I paid", "I did not pay" and "Give control back". The label keeps one button. Whether the paying label should also hold "I did not pay" is an open question for the owner (open question 5). | Review M6: N22-D8 still named the banner, and the reconciliation said that no row changed it. |
| CC-R28 | While paying, the panel pins the UPI fallback outside its scrolling body, right above the footer. `BannerText` has a `fallback` field: `bannerTextOf` gives `UPI_FALLBACK` for a payment ask that does not hand back, and the payment lines are now the payment line and `TAP_PAY`. `panelFloorOf(panel)` takes the panel and counts the fallback: a 12 pt gap and two 24 pt lines. So a paying panel asks for 272 pt, and it takes the full span when the side of the circle cannot hold that. The panel key counts the fallback as one body line. The panel body flashes its scroll indicators when it mounts, as the label does (CC-R20). | Review 2, m1: the label hides while the panel is open (CC-R19), so the panel is the only place for the fallback. With the page keyboard up (291 pt) at the default spot, the panel body had 39 pt, so `TAP_PAY` and the fallback sat below the fold with no scroll cue. Two lines is an estimate for the default text size in the narrowest panel body (299 pt on a 375 pt phone). The device checks confirm it, together with the largest Dynamic Type. |
| CC-R29 | The panel key holds the identity of each shown step, its `toolUseId` and its outcome, in place of the step count. A new step that pushes out a shown step, or a shown step whose outcome changes in place, gives a new key. So Take over and Back to chat are off for 300 ms after any step change. The other body lines still count by number. | Review 2, m2: the key counted the step rows, and the count stops at three. A new step that replaced a row kept the key. Its status line could wrap to one more line and move the footer 24 pt, so a tap aimed at Back to chat could land on Take over and pause the agent. |
| CC-R30 | The label place becomes the circle place. `circlePlaceOf(spot, geometry)` gives `side:y:up:top:bottom` or `side:y:down:top:bottom`: the side and the top of the circle, the way the label grows, and the top and the bottom of the limits. The panel key now ends with the circle place, as the label key does. So a keyboard change that moves an open panel keeps its buttons off for 300 ms. During a drag the place is null, so both keys are null. The label key now also changes when the keyboard changes the limits but does not move the circle. One inert rule covers both slots. | Review 2, n1: the panel key had no place. With the OTP keyboard up, an open login panel took the full span. When the keyboard dropped, the panel moved below the circle with every button live. The old label place was not enough. At the band top the circle stays where it is when the keyboard changes, but on 375 by 667 the panel jumps from the full span (32 pt to 395 pt) to below the circle (192 pt to 655 pt). |
| CC-R31 | A `dock_toggled` that opens the panel moves a settling chore step back to watching (`chorePanelOpened`). So `handBackOf` shows the watching line at once, and the chore step stays the one source of the countdown. The `panel` guard keeps the step at watching while the panel stays open (CC-R18), and the settle starts again after the close. | Review 2, n2: the guard acted only at the next read, so for up to 1 s the open panel said "The agent continues in N s." while no return could happen. Also, a panel that opened and closed between two reads kept the old settle, so the return could go out at the first read after the close. A check in `handBackOf` alone fixes the line but not the return. |
| CC-R32 | `DockGeometry` carries `fontScale` from `useWindowDimensions`. `panelFloorOf(panel, fontScale)` scales the title line, the pinned UPI fallback (its line count and its line height) and the button height by `max(1, fontScale)`. So with larger text the panel takes the side or the full span that holds the scaled fallback and footer. If even the full span cannot hold them, the footer can still leave the box. That case needs a device check at the accessibility sizes. | Review 3, m3: the floor used fixed point sizes. Near the side threshold on 375 by 667, at xxxLarge text the body shrank to about 2 pt, and at AX1 the footer left the box by about 60 pt. |
| CC-R33 | Accepted, no change: with the Watch panel open, each new step keeps Take over and Back to chat off for 300 ms (CC-R29). At one step per second, about 30 percent of taps on Take over land on a disabled button, and the user taps again. It fails safe and cannot stay off, because a step needs a native action and a Worker turn. | Review 3, n3. A fixed-height step block would remove the cost. It is a follow-up if the owner finds the missed taps annoying. |

Tests that changed meaning, in the open:

- The frame tests: every clip covers the window. The `watchHeight` test is gone. New: the page rect does not depend on the presentation, and every clip starts at the top with the window height.
- The banner swap tests (B3-2) became the label slot tests in `agent-ui-dock.test.ts`.
- The hand-back line test (hand-back review item 2) is gone with `handBackLineOf`.
- `arbScript` has three more commands: `dock_toggled`, `dock_closed` and `watch_tapped`. `USER_ACTIONS` names them. The C6 property also checks that the Watch target is on exactly when `watch_tapped` acts.
- The trace tests use `dock` in place of `banner`.
- Fix round: the C6 property taps the Watch target after the 300 ms close window (CC-R17). The dock C6 and the "no pay" properties check the label with the panel closed and the panel with it open, because the label hides while the panel is open (CC-R19). The scrim property expects a scrim with the panel open in every presentation but Watch (CC-R24). The label and panel overlap property is gone: the label never shows with the panel, and a floor property checks the panel against the limits (CC-R22).

Test count: 2535 tests in 81 files before, 2592 tests in 82 files after.

An independent Opus review ran on the code commits. It found no blocker. The two should-fix findings are CC-R13 and CC-R14. These findings stay open on purpose:

- During a "Give control back" resume, the payment ask still shows in the dock with its exits on (N22-R35). The panel unmounts when its key changes, so a press in flight ends there. But the user can open the panel again during the resume, and after 300 ms "I paid" and "I did not pay" are live and answer the payment ask (`user_says_ordered` or `user_says_not_ordered`). This is the N22-R35 rule, not a regression: the old banner kept the same exits on. A guard in `choose` would change an existing reducer row, which this change does not do.
- A free hold that becomes a stopped hold turns "Resume agent" into "Close" in the same label slot, with no 300 ms window. Both send `free_resume`, and the old banner had the same rule. After a stop the agent cannot resume.
- The circle catches up 10 pt with the finger when the pan starts. This keeps the finger on the same point of the circle.

The iOS bundle builds with `npx expo export --platform ios`, so every import resolves and the Reanimated worklets compile. Device run 1 (`docs/superpowers/trails/2026-10-18-control-circle/device-run-1.md`) found three defects, D1 to D3, which CC-R19, CC-R23 and CC-R25 fix.

A second independent Opus review ran at `e0f8353`. It found one blocker (B1), seven minor findings (M1 to M7) and seven nits (N1 to N7). CC-R15 to CC-R27 fix all of them. Fix-round test count: 2610 tests in 82 files at the head, up from 2592. Device checks that stay open: the drag and the snap, a back swipe beside the circle, VoiceOver with the panel open, the largest Dynamic Type, the Blinkit cart bar in the new page rect, the page keyboard under the circle, and the `bg-foreground` shadow and `h-auto` button overrides under Uniwind. New for the fix round: a double tap on Keep control in an open panel, the hand-back row height for watching, the countdown and kept, the label after a drop and with the panel open, a panel with the page keyboard up, the scrim tap-out on the chat route, and the return bar in the lab panel.

A third independent review ran on the fix round, at `9b3077a`. It found no blocker and no major finding, two minor findings (m1, m2) and two nits (n1, n2). CC-R28 to CC-R31 fix all four. Test count: 2615 tests in 82 files at the head, up from 2610.

A fourth independent review ran on those four fixes, at `323e2c7`, with the verdict "ready after nits". It found one minor finding (m3), which CC-R32 fixes, and one nit (n3), which CC-R33 accepts. New device checks: the pinned UPI fallback at the default and the largest Dynamic Type, and an open panel while the page keyboard comes up and goes down.

## Next implementation step

Write `pageRectOf`, the new `frameOf`, `dockKeyOf`, `dockKept` and the three reducer rows, with failing node tests first, because every component reads them.
