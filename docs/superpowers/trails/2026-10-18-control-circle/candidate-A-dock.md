# Candidate A: one dock above the page

Base: `abhay/node-22-control-circle` at `c762eb3`. Design only. No repository file changed.

## Problem

Watch shows the page in 55 percent of the screen (`watchHeight`). A take-over banner shrinks the web view (N22-D32). Ask sheets have no exit except an answer. From chat, only the Start card "Watch" leads back, and it scrolls away.

What makes the shape hard: the one `AgentBrowserView` never unmounts or moves (N22-D3, N22-D33). Take-over controls must sit inside the modal root (N22-R45). The iOS 26 back swipe starts anywhere, so a large target above the navigator takes it (N22-R54). The UI reads no page content (invariant 11), so the circle avoids store chrome by fixed geometry only.

## Decision

1. The page view has one rect in every presentation. Nothing resizes or moves it.
2. `AgentDock` is the last child of the layer root, after the clip. It owns the circle, the label and the panel. The banner is gone. Its data (`holdOf`, the renamed `bannerOf`) feeds the dock.
3. `RunScreen` is bare: a full-screen `WatchTarget` while the page shows, an end view after.
4. The model owns the open panel and the minimised ask.
5. An `asking` ask gets answers only on its sheet. A held ask or a hold gets answers only in the dock.
6. A pinned bar above the chat composer opens the page of the live task, in any chat.

## Usage (caller's view)

> While a task is live, the page fills the screen and one circle floats at the right edge. Tap it to open the panel: status, newest steps, "Take over", "Back to chat". Tap the circle or the page to close it. In a take-over, a label beside the circle carries the next action: "Resume", "Keep control" during the countdown, or "I paid". "See the page" on a sheet moves the ask into the label, which offers only "Show the question". Drag the circle to either edge. In chat, a bar above the composer opens the page.

```tsx
const props = layerProps(frameOf(presentation, screen), pageRectOf(screen, insets), panelOpen)
<View {...props.root}>
  <View {...props.clip}><AgentBrowserView key={dataStoreId} dataStoreId={dataStoreId} style={props.page.style} /></View>
  <AgentDock onBack={onBack} />
</View>

const dock = useAgentUiSelector(dockOf, sameData)
const view = dock?.kind === 'dock' ? dockViewOf(dock, slot, Date.now()) : null
const layout = dockLayoutOf(view, spot, useDockGeometry())
const gesture = Gesture.Exclusive(dockPanOf(Gesture.Pan(), moves), dockTapOf(Gesture.Tap(), () => dispatch({ type: 'dock_toggled' })))

const tap = useMemo(() => watchTapOf(Gesture.Tap(), enabled, () => dispatch({ type: 'watch_tapped' })), [enabled, dispatch])
<GestureDetector gesture={tap}><View collapsable={false} accessible={false} className="absolute inset-0" /></GestureDetector>

const target = useAgentUiSelector(returnOf, sameData)
<Button onPress={() => openRun(target.chatId)} accessibilityHint={returnViewOf(target).line}>...</Button>

{card.minimise ? <Button size="sm" variant="ghost" isDisabled={!card.live} {...pressHandlers('sheet', card.key, 'minimise', () => dispatch({ type: 'ask_minimised', key: card.key }))}>...</Button> : null}
```

## Shape

### Model

```ts
export type DockKey = `${Presentation['kind']}:${string}:${HoldKey | 'none'}`
export interface DockState {
  readonly panel: { readonly key: DockKey; readonly openedAt: number } | null
  readonly minimised: AskKey | null
}
export type UiAction = ExistingUiAction
  | { readonly type: 'dock_toggled' } | { readonly type: 'dock_closed' } | { readonly type: 'watch_tapped' }
  | { readonly type: 'ask_minimised'; readonly key: AskKey } | { readonly type: 'ask_restored'; readonly key: AskKey }

export type HeldChoice = Exclude<Choice, 'pay' | 'take_over' | 'accept' | 'reject' | 'approve' | 'decline' | 'do_not_buy'>

export type Dock = { readonly kind: 'none' } | {
  readonly kind: 'dock'; readonly key: DockKey; readonly chatId: string; readonly modal: boolean
  readonly run: RunView; readonly hold: Hold | null; readonly handBack: HandBackView | null
  readonly waiting: { readonly ask: OpenAsk; readonly task: TaskState | null; readonly minimised: boolean } | null
  readonly notice: AskNotice | null; readonly panel: { readonly openedAt: number } | null
}
export interface ReturnTarget { readonly chatId: string; readonly status: TaskStatus; readonly step: string | null; readonly needsYou: boolean; readonly elsewhere: boolean }

export function dockKeyOf(state: AgentUiState): DockKey | null { throw new Error('not implemented') }
export function panelOpenOf(state: AgentUiState): boolean { throw new Error('not implemented') }
export function dockOf(state: AgentUiState): Dock { throw new Error('not implemented') }
export function watchTargetOf(state: AgentUiState, chatId: string): { readonly shown: boolean; readonly enabled: boolean } { throw new Error('not implemented') }
export function returnOf(state: AgentUiState): ReturnTarget | null { throw new Error('not implemented') }
```

- `dockKeyOf` is null on a `hidden` page with no hold that resumes. During a hand-back resume the dock shows on every route (N22-R35).
- A `Surface` of kind `ask` gains `minimised` and `canMinimise`, both false on a hidden page. So a minimised ask is the sheet again after Back to chat, and a minimise never hides an ask. It still blocks the free take-over (N22-D52).
- `watchTargetOf`: `shown` is `STATUS_RULES[status].watch`, `enabled` is `canFreeTakeOver || panelOpenOf`.
- `returnOf` is null on the run route, while a dock shows, and with no live task. An ask chat wins over `liveChat`.
- A dock button carries only a `HeldChoice`, so the compiler keeps `pay` on the review card.

| Event | Guard | Result |
|---|---|---|
| `dock_toggled` | `dockKeyOf` not null | open on the current key at `at`, or close |
| `dock_closed` | none | `panel: null` |
| `watch_tapped` | | panel open: close it. Else the existing `freeTakeOver` row |
| `ask_minimised` | that ask is `asking`, `dockKeyOf` not null | `minimised: key` |
| `ask_restored` | `minimised === key` | `minimised: null` |

No row emits an effect, except `watch_tapped` when it falls through. A last normalization pass, `dockKept(startsSent(handedBack(pageKept(choreKept(rowOf(...))))))`, closes a panel whose key is not `dockKeyOf(state)` and drops a stale `minimised`. It returns the same object when nothing changes. So a panel never reopens by itself after a take-over and a resume.

### Frame

```ts
export interface LayerFrame { readonly opacity: 0 | 1; readonly full: boolean; readonly clip: Rect }
export function frameOf(presentation: Presentation, screen: Size, hidden?: HiddenPlacement): LayerFrame { throw new Error('not implemented') }
export function pageRectOf(screen: Size, insets: Insets): Rect { throw new Error('not implemented') }
export function layerProps(frame: LayerFrame, page: Rect, panelOpen: boolean): LayerProps { throw new Error('not implemented') }
```

`pageRectOf` takes no presentation, so the type makes a resize impossible. `watchHeight`, `bannerSlotStyle` and the banner height state go. P = `{0, top, W, H − top − bottom}`.

| Presentation | Clip | Opacity | Clip touches | Clip VoiceOver | Root modal | Dock |
|---|---|---|---|---|---|---|
| `hidden` transparent / offscreen | `{0,0,W,H}` / `{W,0,W,H}` | 0 / 1 | none | hidden | no | only while a hold resumes |
| `watch` | `{0,0,W,H}` | 1 | none | hidden | no | circle, label for a minimised ask or a notice |
| `take_over`, `paying` | `{0,0,W,H}`, `bg-background` | 1 | auto | reachable, hidden while the panel is open | yes | circle and label |

### Dock (`agent-ui-dock.ts`, pure)

```ts
export const DOCK = { size: 52, edge: 20, headBand: 112, footBand: 96, keyGap: 12, slop: 10 } as const
export const DEFAULT_SPOT: DockSpot = { side: 'right', at: 0.3 }
export interface DockSpot { readonly side: 'left' | 'right'; readonly at: number }
export type DockAction =
  | { readonly kind: 'choose'; readonly key: AskKey; readonly choice: HeldChoice } | { readonly kind: 'free_resume' }
  | { readonly kind: 'keep_control'; readonly key: AskKey } | { readonly kind: 'restore'; readonly key: AskKey }
  | { readonly kind: 'take_over' } | { readonly kind: 'back' }
export type SlotKey = `${DockKey}|${DockAction['kind'] | 'panel'}`
export type DockShown = Extract<Dock, { readonly kind: 'dock' }>
export interface DockGeometry { readonly width: number; readonly height: number; readonly top: number; readonly bottom: number; readonly keyboard: number }
export interface DockButton { readonly action: DockAction; readonly label: string; readonly tone: ChoiceTone; readonly disabled: boolean }
export interface SlotSwap { readonly key: SlotKey | null; readonly settleAt: number | null }
export interface DockLayout { readonly circle: Rect; readonly label: Style | null; readonly panel: { readonly style: Style; readonly maxHeight: number } | null; readonly scrim: boolean }
export interface DockView {
  readonly mark: 'agent' | 'you' | 'needs_you'; readonly expanded: boolean; readonly scrim: boolean
  readonly label: { readonly slot: SlotKey; readonly lines: readonly string[]; readonly button: DockButton | null } | null
  readonly panel: { readonly slot: SlotKey; readonly title: string; readonly lines: readonly string[]; readonly steps: readonly FeedLine[]; readonly buttons: readonly DockButton[] } | null
}

export function bandOf(g: DockGeometry): { readonly top: number; readonly bottom: number } { throw new Error('not implemented') }
export function circleAt(spot: DockSpot, g: DockGeometry): Rect { throw new Error('not implemented') }
export function spotOf(drop: { readonly x: number; readonly y: number; readonly vx: number }, g: DockGeometry): DockSpot { throw new Error('not implemented') }
export function dockLayoutOf(view: DockView | null, spot: DockSpot, g: DockGeometry): DockLayout { throw new Error('not implemented') }
export function dockViewOf(dock: DockShown, slot: SlotSwap, now: number): DockView { throw new Error('not implemented') }
export function slotSwapOf(swap: SlotSwap, key: SlotKey | null, now: number): SlotSwap { throw new Error('not implemented') }
export function dockWakeIn(dock: DockShown, slot: SlotSwap, now: number): number | null { throw new Error('not implemented') }
export function dockPanOf<T extends DockPanBuilder<T>>(pan: T, moves: DockMoves): T { throw new Error('not implemented') }
export function dockTapOf<T extends WatchTapBuilder<T>>(tap: T, toggle: () => void): T { throw new Error('not implemented') }
```

Label rules. The waiting ask wins the label. The panel always holds every control:

| State | Label lines | Label button |
|---|---|---|
| Watch, nothing waits | no label | |
| Watch, `freeNotice` | "The browser is not ready. Try again." | none |
| Asking ask, minimised | ask title, "The agent needs you." | Show the question |
| Free hold / stopped | "You are in control." / "The agent stopped." | Resume agent / Close |
| Held resolve or commit | ask title | Resume |
| Countdown / kept | "The agent continues in N s." / "You keep control." | Keep control / Resume |
| Spent or notice | ask title, notice | Resume |
| Handing back | "The page goes back to the agent." | none |
| Paying | "Pay on the page.", `UPI_FALLBACK` | I paid |

The panel holds the old banner and the old lower half: title, `HOLD_COPY` lines, `TAP_PAY` and `UPI_FALLBACK` when paying, the hand-back line, the last three steps, and the buttons. Watch: Take over, Back to chat. Held ask: every `choicesOf` button and Keep control. Free: Resume agent. Paying: I paid, I did not pay, Give control back. A take-over has no Back to chat, because its frame shows on every route.

Mark: an asking ask gives `needs_you` (forest-green fill, "?"). A hold that does not hand back gives `you` (ink fill, hand). Else `agent` (surface fill, cart). Circle, label and panel share one frame: `border-2 border-foreground`, `bg-surface`, and a hard ink shadow made of a second shape offset 3 pt. No pulse. A mark change cross-fades in 150 ms.

### Geometry and the drag

`bandOf`: `top = top + 112`, `bottom = H − max(bottom + 96, keyboard + 12) − 52`, never above `top`. The head band clears the store header (back arrow, address, search icon) and the search row. The foot band clears "View Cart" and an ADD row. The circle sits 20 pt in from its edge, at `at` along the band, so the keyboard (react-native-keyboard-controller) pushes it up. The default `{ right, 0.3 }` stays above the lower half, where Blinkit opens login and OTP sheets, on the side where no back swipe starts. `spotOf` snaps to the nearer edge after a 0.1 s fling projection. The spot is session state in `AgentDock`.

`dockPanOf`: `runOnJS(true)`, `minDistance(10)`. `dockTapOf`: `maxDistance(10)`. In `Gesture.Exclusive(pan, tap)`, travel under 10 pt is a tap, more is a drag. A drag moves Reanimated shared values, closes the panel and hides the label until the drop.

Why the drag cannot fight the back swipe or a page tap:

1. UIKit gives a touch only to recognizers on its hit-test view and its ancestors. The pop recognizers, also the iOS 26 content pop, sit on the navigation controller view inside the `Stack` host. The dock descends from the layer root, a sibling of that host. So the two touch sets are disjoint.
2. In Watch the root and the dock host are `box-none` and the clip is `none`. Only the circle, the label and an open panel hit-test. Every other point reaches `WatchTarget` and the pop recognizers, as today. `dockLayoutOf` never gives a scrim in Watch.
3. A touch stays bound to its first hit-test view, so a circle drag never becomes a page tap, and a swipe across the circle never moves it.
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

### Ask sheets and the return bar

The sheet keeps no dismiss path. "See the page" sends `ask_minimised`, which never answers and keeps the ask in `state.asks`. New `sheetOf` rule: a sheet that reopens on the card it last showed is inert for 300 ms, so a double tap on "Show the question" cannot answer.

`PageReturnBar` sits in the `KeyboardStickyView` above the composer, so it never scrolls away. It is one full-width HeroUI `Button` in the dock frame, with a 36 pt copy of the mark. Line: `STATUS_COPY[status]` or "The agent needs you." Sub-line: the newest step, or "In another chat." Text: "Show the page". It calls `openRun(chatId)` with no chat switch, so the page opens with no chat load. The Start card "Watch" becomes "Show the page".

## Accessibility

- VoiceOver order: label, then circle ("Agent controls", value from the mark, `expanded`). When the panel opens, focus moves to its title, then the steps ("Done" on each check), then the buttons. `onAccessibilityEscape` sends `dock_closed`.
- In a take-over the root stays modal with the dock inside it. With the panel open, `layerProps` also hides the clip from VoiceOver, to match the scrim.
- 300 ms inert: a label slot that appears or changes, also Resume to Keep control. A panel for 300 ms after it opens (`openedAt`). Inert buttons render `isDisabled`.
- Largest Dynamic Type: the circle stays 52 pt. The label wraps with no `numberOfLines`, so the UPI fallback is never cut, and its body scrolls inside the band. Panel buttons stack full width above a scrolling body (N22-R72). The return bar wraps its button below the text.

## Spec row amendments

| Row | New text |
|---|---|
| N22-D9 | The UPI fallback shows in the dock label on every payment take-over, panel open or closed. |
| N22-D11 | The run route is bare behind the page, and an end view after the task. |
| N22-D25 | The sheet keeps "Open chat". The return bar opens a live task in any chat with `openRun`. |
| N22-D32 | The page view has one rect, `pageRectOf`, in every presentation. |
| N22-D33 | The layer root renders after the `Stack`, with the clip and the dock as static children. No unmount, no `display:none`, no `zIndex` change. |
| N22-D34 | One ask at a time, no dismiss path. "See the page" moves the ask into the dock and never answers. |
| N22-D52 | The free Take over (page tap or panel) needs an empty ask surface. A minimised ask counts. |
| N22-R25 | "I will pay" shows only on the review card. The dock carries only `HeldChoice`. |
| N22-R34 | Watch takes no page touch. A free take-over starts from the Watch target or the panel. |
| N22-R35 | While a held ask resumes, the dock shows it with the exits on, on every route. |
| N22-R45 | The dock renders inside the modal layer root, after the clip. |
| N22-R54 | The full-screen Watch target is in the stack screen. Above the navigator only the circle, the label and an open panel take touches. Watch has no scrim. |
| N22-R56, R73, R74, R87 | Add: a new dock label slot, a new panel, and a sheet that reopens on its last card are inert 300 ms. "Live at once after none" is gone. |
| N22-R59 | The layer calls `frameOf(presentation, screen)` and `pageRectOf(screen, insets)`. |
| N22-R72 | Add: the panel body scrolls above a fixed footer. |
| Frame table, invariant 13 | The table above. Test: the page rect does not depend on the presentation. |
| Hand-back "The banner" | The countdown shows in the dock label, whose button becomes Keep control. Review item 2 is void. |
| N22-D57 to D61 (new) | D57 the dock hosts every page control. D58 the drag and snap geometry. D59 answers by phase. D60 the model owns the panel and the minimised ask. D61 the return bar. |

## Test plan

Changed: `ui-guard` (`MIGRATED` adds `AgentDock.tsx` and `PageReturnBar.tsx` at 0 styles, N6 regex uses `watch_tapped`). `agent-ui-layer` (no banner input, full-window clips, the banner source checks move to `AgentDock.tsx`, the no-gesture guard stays on the layer). `agent-ui-view` (banner text and swap tests become label and slot tests). `agent-ui-model` (`frameOf` cases, no `watchHeight` test, the page rect property). `agent-ui-trace` (`dock_touch`). `agent-ui-copy` (new strings, the paying label pinned).

| New test | Defect it catches |
|---|---|
| `pageRectOf` equals the view rect of every presentation | a frame that resizes the page while the agent acts |
| `dockLayoutOf` has no scrim in Watch for any input | a dock catcher that takes the iOS 26 back swipe |
| `circleAt` stays out of the edge strips, both bands and the keyboard, also at 375 by 667 | a circle on the store header, the cart bar or under the keyboard |
| `spotOf` snaps to the nearer edge inside the band | a circle left mid-screen |
| pan starts at 10 pt, tap fails at 10 pt | a drag that opens the panel, or a tap that moves the circle |
| property: minimise and restore emit nothing and remove no ask | a minimise that answers or drops an ask |
| a minimised ask is the sheet on a hidden page | an ask that vanishes after Back to chat |
| property: no dock button answers an asking ask or carries `pay` | "I will pay" outside the review card |
| the paying label holds `UPI_FALLBACK`, panel open or closed | a payment take-over with no fallback |
| a label slot swap is off at 299 ms, on at 300 ms | a Resume tap that lands on Keep control |
| a sheet that reopens on its last card is inert 300 ms | a double tap on "Show the question" that answers |
| `watch_tapped` with the panel open only closes it | a tap meant to close the panel that pauses the agent |
| property: an open panel has the current `dockKeyOf` | a panel that reopens by itself after a resume |
| panel buttons are off 300 ms after `dock_toggled` | a double tap on the circle that hits Take over |
| `returnOf`: another chat, ask over running, null on the run route, after the end and while a dock shows | a bar that opens the wrong chat, or two page controls |
| a resuming ask shows in the dock on the chat route, End task on | no control for 15 s during a hand-back |
| source: `<AgentDock` after the clip, scrim only under `layout.scrim`, `<PageReturnBar` inside `KeyboardStickyView` | a dock outside the modal root, or a bar that scrolls away |

## Copy

| Key | Text |
|---|---|
| `DOCK_COPY.circle` | Agent controls |
| `DOCK_COPY.you` | You are in control. |
| `DOCK_COPY.stopped` | The agent stopped. |
| `DOCK_COPY.kept` | You keep control. |
| `DOCK_COPY.pay` | Pay on the page. |
| `DOCK_COPY.restore` | Show the question |
| `DOCK_COPY.steps` | Last steps |
| `SHEET_COPY.minimise` | See the page |
| `RETURN_COPY.open` | Show the page |
| `RETURN_COPY.elsewhere` | In another chat. |

Reused: `STATUS_COPY`, `RUN_COPY`, `HAND_BACK_COPY`, `KEEP_CONTROL`, `RESUME_AGENT`, `CLOSE_PAGE`, `CHOICE_LABEL`, `TAP_PAY`, `UPI_FALLBACK`, `NOTICE_COPY`. `BANNER_COPY` becomes `HOLD_COPY` with the same strings.

## Sketches

```
WATCH, CLOSED                        WATCH, PANEL OPEN (below the circle)
+------------------------------+     +------------------------------+
|<- Ashwagandha       (search) |     |<- Ashwagandha       (search) |
|[ search                    ] |     |[ search                    ] |
| +------+ +------+     .--.   |     | +------+ +------+     .--.   |
| | ADD  | | ADD  |    (cart)# |     | | ADD  | | ADD  |    (cart)# |
| +------+ +------+     '--'#  |     | +------+ +------+     '--'#  |
| +------+ +------+            |     |       +--------------------+ |
| | ADD  | | ADD  |            |     |       |The agent works in  | |
| +------+ +------+            |     |       |the store.          | |
|                              |     |       |Last steps          | |
|                              |     |       |Added to cart   done| |
|                              |     |       |[    Take over     ]| |
|                              |     |       |[   Back to chat   ]| |
|                              |     |       +--------------------+#|
|[1 item Rs185   View Cart  >] |     |[1 item Rs185   View Cart  >] |
+------------------------------+     +------------------------------+
LOGIN TAKE-OVER                      PAYMENT TAKE-OVER
+------------------------------+     +------------------------------+
|<- blinkit                    |     | UPI apps        (PayU page)  |
|  +-----------------+  .--.   |     | +-------------------+ .--.   |
|  |Log in to the    | (hand)# |     | |Pay on the page.   |(hand)# |
|  |store   [Resume] |  '--'#  |     | |If no UPI app opens| '--'#  |
|  +-----------------+#        |     | |choose the QR code |        |
|  In the countdown the label  |     | |or UPI ID option   |        |
|  reads "The agent continues  |     | |on the page.       |        |
|  in 3 s." [Keep control]     |     | |         [I paid]  |        |
| +--------------------------+ |     | +-------------------+#       |
| | Phone [+91 ________]     | |     |                              |
| | [       Continue       ] | |     | [       Pay Rs185        ]   |
+------------------------------+     +------------------------------+
CHAT WITH THE RETURN BAR
+------------------------------+
|(...)    Kyaloon    (+)(hist) |
| Buy with the agent           |
| The agent works in the store.|
|            [Show the page]   |  <- Start card, scrolls away
| +--------------------------+ |
| |(cart) The agent works in | |  <- PageReturnBar, pinned
| |       the store.         | |
| |       Added to cart      | |
| |        [Show the page]   | |
| +--------------------------+#|
|[The agent works in the st...]|  composer, off
+------------------------------+
```

`#` is the hard ink shadow. Words in parentheses are SVG icons.

## Tradeoffs accepted

- We accept two UI facts in the pure model (`DockState`) in exchange for one owner. A panel flag in the component would let a page tap meant to close it take over.
- We accept a page 34 pt shorter than the old Watch frame in exchange for one rect and a store bar above the home strip.
- We accept a label over part of the page in a take-over in exchange for no banner. The label moves with the circle.
- We accept fixed bands that cannot see the store chrome in exchange for invariant 11.
- We accept 300 ms before a new label button works in exchange for one inert rule with no exception.
- We accept the `Banner` to `Hold` rename in exchange for names that match the screen. It is one commit and can drop out.

## Alternatives considered

- Keep the banner for take-overs and add a Watch-only circle: two hosts for one set of controls, and the page still shrinks.
- The dock as a sibling after the layer root: the modal root hides it from VoiceOver, unless a new parent takes the flag and moves the native parent of the view.
- A fixed circle: no drag proof, but it covers the same spot in every take-over, such as a login field or a UPI row.
- The dock inside the stack screen: the back swipe is free, but a take-over shows on every route, and a stack screen renders under the layer.
- A scrim to close the panel in Watch: it blocks the back swipe while the panel is open. Kept only for a take-over, where no back swipe exists.

## Open questions and risks

1. Does the default spot `{ right, 0.3 }` suit Blinkit listing, product, login and payment pages?
2. Should a page tap in Watch still take over, now that the circle is the manager control?
3. Should the return bar switch the chat before it opens the page?
4. Device checks: a back swipe beside the circle, a drag near the left edge, the iOS 26 content pop recognizer on the navigation controller view, the Blinkit cart bar in the new rect, VoiceOver with the panel open, the largest Dynamic Type.
5. `AgentLab` controls sit under a full-screen page. The layer takes `onBack`, so the lab maps Back to chat to `route_blurred`. Is that enough?
6. The agent viewport loses 34 pt once. Does a stored trace depend on the old height?

## Next implementation step

Write `pageRectOf`, the new `frameOf`, `dockKeyOf`, `dockKept` and the five reducer rows, with failing node tests first, because every component reads them.
