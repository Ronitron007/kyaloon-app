# Candidate B: the least change that meets the owner's words

Angle: keep the model, the layer, the modal root (N22-R45) and the take-over frame rule (N22-D32). Change only what the two owner requests force. Base: PR #31 head `73bd43e`, worktree `abhay/node-22-control-circle`.

## Problem

The owner wants the page visible in Watch with the controls in a small circle, and a very evident way back to the page from chat. Three facts shape the answer:

1. The layer renders after the `Stack`, so a control in the run screen sits under the page. A control above the page must live in the layer, which has a guard against Watch touch targets (N22-R54, B2-1).
2. In a take-over the page takes touches. A control over the page can sit on the one control the user must tap, as the dev gear sat on the Blinkit search icon.
3. Four unmerged PRs (#27, #29, #30, #31) carry four review rounds and device runs. An edit to the reducer, store or hand-back model reopens their properties.

So the reducer, state, store, hand-back model, trace module and ask sheets stay byte-for-byte. All new logic is pure functions appended to `agent-ui-view.ts` and `agent-ui-select.ts`.

## Usage (caller's view)

The chat screen gets one line under the header:

```tsx
<ChatHeader title={chatTitle(conversations, activeChatId)} ... />
<LivePageBar activeChatId={activeChatId} />
```

`LivePageBar.tsx` (new, 0 `style={{`):

```tsx
export const LivePageBar = memo(function LivePageBar({ activeChatId }: { readonly activeChatId: string | null }): ReactElement | null {
  const page = useAgentUiSelector(livePageOf, sameData)
  if (page === null) return null
  const view = livePageViewOf(page, activeChatId)
  return (
    <Surface className="mx-4 mb-2 flex-row items-center gap-3 rounded-2xl border-2 border-foreground px-4 py-3">
      <View className="shrink grow gap-0.5">
        <Text className="text-base font-semibold text-foreground">{view.line}</Text>
        {view.note === null ? null : <Text className="text-sm text-muted">{view.note}</Text>}
      </View>
      <Button size="sm" onPress={() => openRun(page.chatId)}>
        <Button.Label>{view.label}</Button.Label>
      </Button>
    </Surface>
  )
})
```

The layer replaces the banner slot with one controls slot. The view stays the first child:

```tsx
const controls = state === null ? NO_CONTROLS : controlsOf(presentationOf(state), bannerOf(state))
return (
  <View {...props.root}>
    <View {...props.clip} className={frame.full ? 'bg-background' : undefined}>
      <AgentBrowserView key={dataStoreId} dataStoreId={dataStoreId} style={props.page.style} />
    </View>
    {controls.kind === 'none' ? null : <AgentControls controls={controls} state={state} top={insets.top} dispatch={dispatch} onHeight={setStripHeight} />}
  </View>
)
```

The run screen in Watch renders only the full-height page target:

```tsx
if (watching) return <View className="flex-1 bg-background" style={safeArea}><WatchTarget canTakeOver={view.canTakeOver} /></View>
```

A view test reads like this:

```ts
const strip = stripOf(loginBanner, bannerViewOf(loginBanner, task, NO_BANNER, 0), countdown(3_000), 1_000)
expect([strip.line, strip.action.label, strip.action.press]).toEqual(['The agent continues in 2 s.', 'Keep control', { type: 'keep_control', key: LOGIN }])
```

## Shape

### Data

`agent-ui-select.ts`, appended and exported through the barrel:

```ts
export interface LivePage {
  readonly chatId: string
  readonly status: TaskStatus
}

export function livePageOf(state: AgentUiState): LivePage | null {
  throw new Error('not implemented')
}
```

`livePageOf` takes the chat of a held ask, else `liveChat(state)`. It never reads `activeChat`, so it works for any chat.

`agent-ui-view.ts`, appended:

```ts
export type Controls =
  | { readonly kind: 'none' }
  | { readonly kind: 'circle'; readonly chatId: string }
  | { readonly kind: 'strip'; readonly banner: Banner }

export const NO_CONTROLS: Controls = { kind: 'none' }
export function controlsOf(presentation: Presentation, banner: Banner | null): Controls { throw new Error('not implemented') }
export function panelKeyOf(controls: Controls): 'watch' | BannerKey | null { throw new Error('not implemented') }

export type StripActionId = Choice | 'free_resume' | 'keep_control'
export type StripKey = `${BannerKey}:${StripActionId}`

export interface StripAction {
  readonly id: StripActionId
  readonly label: string
  readonly tone: ChoiceTone
  readonly disabled: boolean
  readonly press: UiAction
}

export interface Strip {
  readonly key: StripKey
  readonly line: string
  readonly tone: 'plain' | 'danger'
  readonly note: string | null
  readonly action: StripAction
}

export function stripOf(banner: Banner, view: BannerView, handBack: HandBackView | null, now: number): Strip { throw new Error('not implemented') }

export interface StripSwap { readonly key: StripKey | null; readonly settleAt: number | null }
export const NO_STRIP: StripSwap = { key: null, settleAt: null }
export function stripSwapOf(swap: StripSwap, key: StripKey, now: number): StripSwap { throw new Error('not implemented') }
export function stripLive(swap: StripSwap, now: number): boolean { throw new Error('not implemented') }
export function stripWakeIn(swap: StripSwap, now: number): number | null { throw new Error('not implemented') }

export const PANEL_STEPS = 3
export function panelFeedOf(feed: RunView['feed']): RunView['feed'] { throw new Error('not implemented') }
export function panelMaxHeight(screen: { readonly height: number }, insets: { readonly top: number; readonly bottom: number }, below: number): number { throw new Error('not implemented') }

export interface LivePageView { readonly line: string; readonly note: string | null; readonly label: string }
export function livePageViewOf(page: LivePage, activeChatId: string | null): LivePageView { throw new Error('not implemented') }
```

Load-bearing decisions:

- **`controlsOf` puts the banner first.** A banner gives the strip, also during a resume in Watch, where the banner shows today. Else Watch gives the circle.
- **`stripOf` picks one line and one action.** Line: the resume line, the countdown or kept line, the notice (`danger`), the strip copy (free, stopped, paying), then the card title. Action: Keep control during the countdown, else Resume agent or Close, else the first choice. `press` is the exact `UiAction` of the matching panel button, so the strip cannot invent an answer (invariant 14).
- **Every paying strip carries `UPI_FALLBACK` as `note`** (N22-D9). It is the only two-row strip.
- **The strip key is banner key plus action id.** The countdown changes the line, not the key, so Keep control stays live. A new key keeps the action off for `SWAP_INERT_MS` through the private `settleAfterSwap`. A double tap on Keep control then lands on an inert Resume.
- **The panel flag is component state.** `open` is `openFor === panelKeyOf(controls)`, so a new key closes the panel with no effect. One writer, one reader: no reducer change (per laziness-protocol).
- **Only the strip reports its height.** The panel overlays the page and never moves it.

### Component tree and z-order (bottom to top)

```
ChatAgentUi > AgentUiProvider
1 <Stack>
    "/"          ChatScreen: ChatHeader, LivePageBar (new), transcript, composer
    "/task/[id]" RunScreen: Watch = WatchTarget, full height
                            other = RunStatus, StepFeed, Back to chat
2 ChatBrowserLayer root (box-none, accessibilityViewIsModal = frame.full)
    2.1 clip > AgentBrowserView          first child, never moves (N22-D33)
    2.2 backdrop Pressable               only while the panel is open, closes it
    2.3 slot, top = insets.top           box-none, accessibilityViewIsModal = open
          Watch:     circle row (h-14 px-3, circle size-11 at the left)
                     WatchPanel while open
          take-over: Takeover = TakeoverStrip + TakeoverBanner body while open
3 AskSurfaceHost                         consent overlay, ask BottomSheet portal
```

`Takeover` takes today's `TakeoverBanner` hooks (banner swap, tick, wake) plus the strip swap. `TakeoverBanner` keeps its JSX body, so its source guards stay green. `WatchPanel` reuses `RunStatus` and a `StepLines` part of `StepFeed`, exported from `RunScreen.tsx`.

The circle is `Button variant="outline" isIconOnly className="size-11 rounded-full border-2 border-foreground bg-surface"` with `MoreIcon`, at the place of the chat header "Chat actions" circle. On both screens the top-left circle opens the actions. The panel is a `Surface` with `rounded-2xl border-2 border-foreground` and a hard shadow if Uniwind compiles one. An ink rule sits under the strip.

### Frame table per presentation

`strip` is the measured strip height: about 56 pt, about 96 pt while paying. Today's banner estimate is 160 pt (`BANNER_ESTIMATE`, renamed `STRIP_ESTIMATE` = 56).

| Presentation | opacity | full | clip | view (in clip) | controls |
|---|---|---|---|---|---|
| hidden, transparent | 0 | false | `{0, top, W, H-top}` | `{0, 0, W, H-top}` | none, or the strip during a resume |
| hidden, offscreen | 1 | false | `{W, top, W, H-top}` | same | same |
| watch | 1 | false | `{0, top, W, H-top}` (was `watchHeight`) | `{0, 0, W, H-top}` | circle at `{12, top+6, 44, 44}`, panel under it |
| take_over | 1 | true | `{0, 0, W, H}` | `{0, top+strip, W, H-top-strip-bottom}` | strip at `{0, top, W, strip}`, panel over the page |
| paying | 1 | true | same as take_over | same, strip has the UPI row | same |

`frameOf` changes one case: Watch returns the transparent hidden frame at opacity 1. `watchHeight` and `WATCH_FRACTION` go away. The take-over rows stay.

### Why the page still shrinks in a take-over

In a take-over the user taps the page: login field, OTP box, address, Pay. A strip above the page covers none of them, and a floating label can. The strip keeps the frame rule and its tests. The cost is 56 pt, about a third of the banner estimate.

### Circle position: fixed top-left, no drag

- Watch takes no page touch, so the circle hides only pixels: the Blinkit back arrow or the start of "Blinkit in 8 minutes". The agent rarely taps either.
- The top-right holds the search icon and, in Debug, the dev gear. The centre-right edge sits on the right-column ADD buttons, the tap the user most wants to see.
- The sticky bottom bar ("View Cart", ADD) stays clear in every frame.
- In a take-over the circle is the left end of the strip, at the same point. The primary action sits at the far right, so a miss on the circle cannot answer an ask.

### Touch, back swipe and accessibility

- Watch: a tap on the page passes the root and clip and reaches `WatchTarget`, which takes over (N22-R34). A tap on the circle opens the panel. While open, the backdrop takes every outside tap and only closes the panel.
- Back swipe: `WatchTarget` stays in the stack screen, now full height. Its tap fails after 10 pt, so the native swipe wins as today. A swipe that starts on the circle or the open backdrop may not reach the navigator. Device check.
- Take-over: the root stays modal (N22-R45). The slot is modal only while the panel is open, so VoiceOver skips the page. `onAccessibilityEscape` closes the panel.
- VoiceOver, Watch: the circle ("Agent controls", collapsed), then the panel: status heading, now line, notice, step lines ("Done" on ✓), Back to chat, Take over. `WatchTarget` is not an element, so one Take over exists.
- VoiceOver, take-over: the page, then the strip (circle, line, action), as today. With the panel open: the strip, then the panel.
- Inert 300 ms: the panel buttons keep `bannerSwapOf` (N22-R74), the strip action uses `stripSwapOf`, and the panel closes on a key change instead of a swap in place.
- Largest Dynamic Type: the strip line is `numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}`, then ellipsis, and VoiceOver reads it in full. The strip grows and reports its height. The circle stays 44 pt. Both panels scroll their body under `panelMaxHeight` with pinned buttons. The live page bar wraps.

## Screens

Watch, panel closed:

```
+----------------------------------------+
| 9:41                          5G  [==] |
| (...) Blinkit in 8 minutes    [search] |  circle over the page header
|       Home - 12 MG Road                |
| [ Search "ashwagandha"               ] |
| +-----------------+ +----------------+ |
| | Organic India   | | Himalaya       | |
| | Ashwagandha     | | Ashvagandha    | |
| | 60 caps   [ADD] | | 60 tabs  [ADD] | |
| +-----------------+ +----------------+ |
| [ 1 item  ₹349           View Cart > ] |  never covered
+----------------------------------------+
```

Watch, panel open (a tap below the panel closes it):

```
| (...)                                  |  expanded
| +------------------------------------+ |
| | The agent works in the store.      | |
| | Working in the store               | |
| | ---------------------------------- | |
| | Searched for ashwagandha         ✓ | |
| | Opened the product page          ✓ | |
| | Added 1 to the cart              ✓ | |
| | [ Back to chat ]    [ Take over ]  | |
| +------------------------------------+ |
|   page, still moving                   |
```

Login take-over:

```
| (...) Log in to the store   [ Resume ] |  strip, 56 pt
|========================================|
| <-  Log in                             |  page starts here, nothing covered
|     Enter your mobile number           |
|     [ +91 ______________ ]             |
countdown: (...) The agent continues in 3 s. [ Keep control ]
kept:      (...) You keep control. Tap Re… [ Resume ]
tap (...): panel with the full body and Resume, I cannot do this, End task, Keep control
```

Payment take-over:

```
| (...) Pay on the page.      [ I paid ] |
|       If no UPI app opens, choose the  |  note row, every paying strip
|       QR code or UPI ID option on the  |
|       page.                            |
|========================================|
| Select payment method                  |
|  ( ) UPI apps    ( ) Cards             |
| [            Pay ₹349            ]     |
```

Chat screen with a live task:

```
| (...)          Ashwagandha         (=) |  ChatHeader
| +------------------------------------+ |
| | The agent works in the store.      | |
| | The task is in another chat.       | |  only when not this chat
| |                      [ Open page ] | |
| +------------------------------------+ |
|  KYALOON ... transcript ...            |
```

## Spec row amendments

Node 22 spec, five rows amended, three prose blocks amended, two rows added:

| Row | New text |
|---|---|
| N22-D32 | The view changes size only in the user frame, where the strip height sets its top. Hidden and Watch share the view and the clip. Only the opacity differs. |
| N22-D33 | Unchanged. The backdrop and the slot render after the clip, so the view stays the first child. |
| N22-R34 | Watch takes no page touch and no accessibility. A take-over starts only from Take over in the open panel or a tap on the run screen spacer. |
| N22-R45 | The strip, circle, panel and backdrop render in the layer root, outside the clip. The root is modal in a take-over. An open panel makes its slot modal. |
| N22-R54 | The Watch page target stays the run screen spacer, now full height. The layer holds one Watch target, the 44 pt top-left circle, plus the panel and a closing backdrop while open. |
| N22-R74 | Extended. The strip action keys its slot by banner key and action id. A new key keeps it off for 300 ms. Countdown seconds do not change the key. |
| Frame table, `watchHeight` paragraph | Watch clip `{0, top, W, H-top}`. Column `banner` becomes `strip`. The paragraph goes. |
| "`TakeoverBanner` reads `bannerOf`" | The strip shows `stripOf` (one line, one action, the UPI note while paying). The panel shows the banner body. Only the strip reports its height. |
| Hand-back spec, "The banner" | During the countdown the strip shows the count and Keep control. The panel offers Keep control in `watching` and `countdown`. |
| New N22-R9x | In Watch the page fills the screen under the status bar. The circle opens a panel: status, last three steps, Back to chat, Take over. |
| New N22-R9y | The chat screen shows the live page bar under the header while `livePageOf` is not null. Open page calls `openRun` for that chat, also from another chat. |

Re-checked, unchanged: N22-D3, D5, D8, D9, D11, D13, D25, D34, D45, D52, R25, R56, R72, R73, R83, R87, invariants 7, 11, 14, 15, 18.

## Test plan

Changed: 5. New: 18. Untouched: every reducer, store, hand-back, trace, copy and sheet test.

| Test | Change | Defect it catches |
|---|---|---|
| model: hidden and Watch frames | Watch clip 438 to 797 | Watch still crops the page |
| model: `watchHeight` equals the clip | deleted with the function | none |
| layer: never sends `free_take_over` | only `WatchPanel` sends it, once | a page-wide take-over target in the layer (B2-1) |
| layer: no touch target (N5) | no gesture, no `WatchTarget`, one `Pressable` (the backdrop) that dispatches nothing | a backdrop that takes over or answers |
| ui-guard `MIGRATED` | adds `LivePageBar.tsx`, styles 0 | hex colors or inline styles |
| view: `controlsOf` | new | the circle replaces the strip in a resume and hides the exits |
| view: strip line order | new | the title hides the countdown |
| view: strip action per banner | new | the strip sends an action no panel button sends |
| view: paying note | new | the UPI fallback vanishes (N22-D9) |
| view: Keep control to Resume, 299 ms off, 300 ms on | new | a double tap on Keep control resumes the agent |
| view: strip off during a banner swap | new | the R74 bug returns in the strip |
| view: countdown keeps the strip key | new | Keep control goes inert each second |
| view: `panelFeedOf` | new | the panel shows the oldest steps |
| view: `panelMaxHeight` | new | panel buttons under the home strip at the largest type |
| view: `livePageViewOf` | new | chat B shows chat A's task as its own |
| model: `livePageOf` examples | new | no bar for another chat's task, or a bar after the order |
| model: `livePageOf` property over `arbScript` | new | a live task with no way back from chat |
| layer: controls after the clip | new | a control before the clip moves the view (N22-D33) |
| layer: only the strip calls `onHeight` | new | the panel resizes the page under the finger |
| layer: strip action row keyed by `strip.key` | new | a press on Resume lands on the next action (N2) |
| layer: slot modal only while open, backdrop not accessible | new | VoiceOver reads the page under the panel |
| ui-guard: `<LivePageBar` follows the header | new | the bar scrolls away in the transcript |
| ui-guard: Watch branch renders only `WatchTarget` | new | a second, hidden Take over for VoiceOver |

## Copy

| Key | Text |
|---|---|
| `STRIP_COPY.free` | The agent waits. |
| `STRIP_COPY.stopped` | The agent stopped. |
| `STRIP_COPY.paying` | Pay on the page. |
| `CONTROLS_COPY.label` | Agent controls |
| `LIVE_PAGE_COPY.open` | Open page |
| `LIVE_PAGE_COPY.elsewhere` | The task is in another chat. |

The panels reuse `STATUS_COPY`, `RUN_COPY`, `BANNER_COPY`, `HAND_BACK_COPY`, `CHOICE_LABEL`, `TAP_PAY` and `UPI_FALLBACK`. The M4 test covers the new strings with no edit.

## Why fewer changes is safer on this stack

- **The safety logic stays put.** Invariants 1 to 19 live in the state, reducer, store and hand-back files. This design edits none, so the random-sequence properties keep their proof.
- **Appends, not edits.** View, select and copy changes go at the end of each file, so a review fix on #27, #29 or #30 rebases cleanly.
- **The device evidence stays valid.** The sheet code, the sheet timing (R56, R73, R87) and the banner body JSX stay. Only the strip, circle and full-height spacer need new device runs.
- **One PR on top of #31,** with no edit to the four open diffs.

## Where the owner's words force a bigger change

- **Watch full screen** moves Take over from the stack screen into the layer. The B2-1 guards and N22-R54 change in meaning, not only in text. No smaller shape exists: a control under the layer is under the page.
- **"A very evident button"** is a new selector, component and ChatScreen edit.
- **"Controls in a small circle"** in a take-over: the strip is still a band. The owner can read it as "still a banner". Removing it needs floating controls over a touchable page and a new frame rule.
- **N22-D9** forces a second row on the paying strip.
- **The ask sheets stay pop-ups.** The agent waits during an ask, so they hide no work. If the owner counts them as the overlap, this design does not answer it.

## Tradeoffs accepted

- We accept a 56 pt strip in a take-over in exchange for zero overlap with page controls and an unchanged take-over frame.
- We accept a circle over the top-left page corner in Watch in exchange for a full page and one spot shared with the strip and the chat header.
- We accept a backdrop that can block a back swipe while the panel is open in exchange for "a tap outside closes" with no take-over.
- We accept two entries to the run route (Start card Watch, the bar), both through `openRun`, in exchange for no change to `startCardOf`.
- We accept panel state that resets on each key change in exchange for no reducer change.

## Alternatives considered

- **Floating label beside the circle, no shrink.** It sits on the control the user must tap and rewrites N22-D32 and its properties.
- **Draggable circle with edge snap.** A drag in the layer competes with the iOS 26 back swipe and needs position state. A fixed spot needs neither.
- **Panel state in the reducer.** A new `UiAction` and field for a one-writer flag reopens the reducer under four unmerged PRs.
- **Minimise for the ask sheets.** Each ask gets a third state, a restore path and a "waits" mark on the circle. The no-dismiss sheet is the simplest proof of invariant 7.
- **Circle inside the run screen.** Not viable: the layer covers the stack screen.

## Open questions and risks

1. With a full-screen page, should a page tap still take over in Watch? An accidental tap pauses the agent.
2. Does the owner accept the strip as "the circle", or must the band go?
3. Does Uniwind compile a hard-shadow class? If not, the ink border alone frames the circle and panels.
4. Does VoiceOver honor a modal slot inside the modal root, and in which order does it read page and strip? Device check.
5. A double tap on Open page pushes two run routes, as the Start card does today. Should `openRun` deduplicate?
6. Should Open page for another chat also switch the chat? This design does not.
7. The Debug dev gear no longer shares a corner with the circle.

## Next implementation step

Commit this design, then write `controlsOf`, `stripOf` and `stripSwapOf` with their view tests in `agent-ui-view.test.ts`, before any `.tsx` change.
