# Reviewer E4: the views, the layer, the lab, CI and the tests after the round-3 fixes

Code head: `7a052f2` on `abhay/node-22-hitl-ui`. I read the views owner commits `ff6b748..5068d86` (merge `b4a0335`), `dfcb7f3`, `343d155`, the spec rows N22-R72 to N22-R77, and the whole files of the views, the layer, the run screen, the chat screen, the lab and the tests. I did not edit a repo file.

Proof legend:

- **Probe**: a scratch test in `<scratchpad>/E4/probe/e4.test.ts`. I ran it from the worktree with `npx vitest run --config <scratchpad>/E4/probe/vitest.config.mts`. All 4 probes pass, and each probe asserts the behavior that the finding names.
- **Mutation**: a change in a scratch copy of the repo (`<scratchpad>/E4/repo`, `git archive` of HEAD with the repo `node_modules`). The runner `<scratchpad>/E4/mutate.mjs` applies one change, runs `vitest` on `src/components/agent`, `src/ui-guard.test.ts`, `lab-worker.test.ts` and `src/lib/chat`, runs `tsc --noEmit`, and restores the file. Results: `<scratchpad>/E4/mut-final.log`.
- **Trace**: a line trace through the repo code or the installed library code.
- **Estimate**: arithmetic on layout sizes. I did not measure it on a device.
- **CI**: the job log of run 38990393822 (`app-tests` on PR #27 at `7a052f2`), read with `gh api`.

Gates: the baseline suite in the scratch copy passes 351 tests in the agent subset. A full scratch run passes 2374 of 2378 tests. The 4 failures are the `pre-commit hook` tests, because the scratch copy has no `.husky` folder. CI at `7a052f2` passes 77 files and 2396 tests. `FC_SEED` over 60 random seeds of `agent-ui-model.test.ts`: 60 green (`<scratchpad>/E4/seeds.log`).

## Round-3 act-on items 9 to 16

| Item | Status | Evidence |
|---|---|---|
| 9 (B3-1, the tall card) | PARTLY | The body is in a react-native `ScrollView` and the choices are in a fixed footer (`AgentAskSurface.tsx:128-140`). The bounds cap the sheet below the top inset (`agent-ui-view.ts:425-428`, `AgentAskSurface.tsx:180-181`). The tall seeds sit at the contract maximum, and a test pins them. Run 7 shows both tall cards on the iPhone 17e with the footer on the screen (screenshots 14, 17, 18). Open: no iPhone SE run, and run 7 shows no short sheet card after the layout change. The footer goes under a keyboard (N1). The payment flags and the total sit below the fold (W1). VoiceOver cannot reach the card (W2). The full component revert `s_no_scroll` passes the suite (W3). |
| 10 (C3-4, the settle time) | PARTLY | `settleAt` lives in the pure `SheetState`, and tests check 299 ms and 300 ms with a fixed `now`. Pure mutations fail: `v_live_strict` 6 tests, `v_wake_minus1` 2, `v_second_swap_keeps_first` 1, `v_close_keeps_settle` 1, `v_inert_200` 6. But `s_timer_noop` and `s_card_always_live` pass the suite and the typecheck. So the C3-4 defect class stays for the component: a card that never turns live, or a card with no inert time, passes CI (W3). |
| 11 (B3-2, the banner swap) | FIXED in the rule | `bannerSwapOf` and `bannerViewOf` keep the buttons off for 300 ms (`agent-ui-view.ts:444-463`). Probe P2 runs the B3-2 trace through the real reducer: Resume is off at 5 ms and 304 ms after the swap and on at 305 ms. Screenshot 16 shows the swap. Gaps: `l_banner_always_live` passes the suite (W3), and a press that starts before an ask-to-ask swap still lands (N2). |
| 12 (B3-3, the Watch tap) | FIXED in code | `WatchTarget` uses `Gesture.Tap().maxDistance(10)` with `runOnJS(true)` (`RunScreen.tsx:49-69`). The lab uses the same target with the same rect (`AgentLab.tsx:121-125`). Run 7 shows a drag with no take-over and a tap with a take-over, in the lab. The run screen regex guard is gone. Open: the iOS 26 back swipe on the run route is still INCONCLUSIVE. `r_tap_no_maxdist` passes the suite, and the layer guard misses a `WatchTarget` in the layer (N5). |
| 13 (B3-5, the product sheet) | FIXED | `agentUiCovers` reads the page and the surface (`agent-ui-view.ts:465-467`), and `ChatScreen` closes the product sheet on it (`ChatScreen.tsx:138-141`). The three pure mutations fail. The wiring mutation `c_covers_never` passes (W3). |
| 14 (A3-4 and B3-6, the trace) | PARTLY | `sheetTouch` and `traceSheetState` log in Debug only (`agent-ui-trace.ts:32-44`). Run 7 has both lines (`run7-trace.txt`). The lead's Release export has 0 hits for both strings (`<scratchpad>/gates2.log:38-39`). Round 3 also adds an inert window to the banner, and the banner has no touch trace (N3). |
| 15 (docs) | PARTLY | Rows N22-R72 to N22-R77 match the code, and `CLAUDE.md` lists `listing tall` and `pay tall`. The commit-message table has the four corrections. The accepted list says "Three component-only mutations survive the suite". My run finds 16 (W3). |
| 16 (CI) | FIXED | `app-tests.yml` has `pull_request:` with no filter and `timeout-minutes: 20`. It ran on PR #27 (4 min 48 s) and on the stacked PR #29 (5 min 9 s). In CI, the slowest comment-lint test took 3.9 s against the 30 s cap, and the node 21 property took 43.9 s against 120 s. The governance gap is N8. |

## Findings

### W1. [warning] The payment flags and the total sit at the end of the scroll body, below the fold, while "I will pay" stays in view

**Location**: `src/components/agent/AgentAskSurface.tsx:42-65` (`ReviewRows`), `:128-140`, `src/components/agent/agent-ui-view.ts:360-372`.

**Finding**: `ReviewRows` renders the cart lines first. The fee rows, the total, the address, the slot and the flags come after the lines. R72 puts the whole body in a scroll view and keeps the buttons in view. So for a cart with several lines, the first view shows "Ready to pay.", some lines and "I will pay". It shows no total and no flag. iOS shows a scroll indicator only during a scroll, so nothing tells the user that the body continues. The flags are the only cap warnings at payment (N22-D41): "The total is above your limit", "A unit price is above", "The quantity is not". The listing card has the same order: the seller and the agent evidence come last (`ListingRows`, then `agent_says`).

**Evidence** (Device screenshot and Estimate):

- Screenshot `17-pay-tall-top.png` is the first view of `pay tall`. The seed raises all four flags. The screen shows lines 1 to 3 and "I will pay". It shows no total and no flag. Screenshot 18, after a scroll, reaches line 6.
- Screenshot `14-listing-tall.png` shows "Use this listing" and no seller line and no evidence.
- Estimate for an iPhone SE: the body has about 419 pt with two buttons. A heading of about 82 pt, two cart lines of about 78 pt each and about 114 pt of fact rows fill it. So a flagged two-line cart can hide its flags on an SE.

**Suggestion**: Put the flags and the total above the lines, or between the body and the footer. Or call `flashScrollIndicators` when a card mounts. Run `pay flagged` once on the smallest simulator.

### W2. [warning] VoiceOver cannot reach the card body or the footer buttons

**Location**: `src/components/agent/AgentAskSurface.tsx:173-186`. This is not new in round 3. Round 3 keeps it, and the brief asks for it.

**Finding**: gorhom gives its content wrapper `accessible={true}`, `accessibilityRole="adjustable"` and the label "Bottom Sheet" by default. On iOS an accessible view is one accessibility element, and VoiceOver does not read its subviews. So a VoiceOver user hears "Bottom Sheet, adjustable" and cannot reach the title, the lines, the flags or a choice button. The user cannot answer an ask with VoiceOver.

**Evidence** (Trace):

- `@gorhom/bottom-sheet/src/components/bottomSheet/constants.ts:29-31` sets `DEFAULT_ACCESSIBLE = true` and the label. `BottomSheet.tsx:165` uses the default. `BottomSheet.tsx:1827-1831` passes it to `BottomSheetContent`, and `BottomSheetContent.tsx:239-246` puts it on the view that holds the children.
- HeroUI does not override it. `heroui-native/src/helpers/internal/components/bottom-sheet-content.tsx:280` spreads the caller props, and `AskSheet` passes no `accessible`.
- `react-native/React/Fabric/Mounting/ComponentViews/View/RCTViewComponentView.mm:466-468` maps `accessible` to `isAccessibilityElement`.
- The trail marks the VoiceOver device check INCONCLUSIVE.

**Suggestion**: Pass `accessible={false}` on `BottomSheet.Content`. HeroUI forwards it to gorhom. Then run one VoiceOver pass on a listing card and a payment card.

### W3. [warning] Every round-3 view fix can be reverted in its component with a green suite, and the accepted list records three such mutations, not sixteen

**Location**: `AgentAskSurface.tsx`, `AgentBrowserLayer.tsx`, `RunScreen.tsx`, `ChatScreen.tsx`, spec "Accepted after round 3".

**Finding**: The pure rules have strong tests. The components that use them have none, because the node test setup cannot render. The spec accepts this gap and counts three surviving mutations. The real gap covers the full revert of R72, the inert rule of R73 and R74 in the app, the Watch tap of R75 and the R76 wiring. The C3-4 defect class ("a card that never turns live passes the suite") still holds, because the timer and the `now` that the component passes have no test.

**Evidence** (Mutation): 39 mutations. Pure rules: 21 mutations, 19 fail at least one test. `v_sheet_wake_open_ignored` is equivalent. `v_footer_enabled_only` survives (N7). Components: all 16 mutations survive `vitest`, and 15 also pass `tsc`. The one typecheck failure (`r_target_pressable`) comes from the style prop of my edit, not from a guard.

| Survivor | What it reverts |
|---|---|
| `s_no_scroll` | the body is a plain `View` again (the B3-1 defect) |
| `s_no_maxheight`, `s_no_maxdyn` | the sheet bounds |
| `s_card_always_live` | `sheetCardOf(sheet, MAX)`: no inert time in the app |
| `s_timer_noop` | the wake timer does nothing |
| `s_no_card_key` | no React key per ask (the scroll offset and a press carry over) |
| `s_pointer_events_always` | an inert card takes touches |
| `s_content_pan_on` | the content pan is on again |
| `l_banner_always_live` | `bannerViewOf(..., NO_BANNER, now)`: no banner inert time |
| `l_banner_timer_noop` | the banner wake timer does nothing |
| `l_watch_target_in_layer` | a `WatchTarget` in the layer (the B2-1 defect) |
| `r_tap_no_maxdist`, `r_tap_no_enabled`, `r_tap_ignores_success`, `r_target_pressable` | the B3-3 fix |
| `c_covers_never` | `ChatScreen` never closes the product sheet |

**Suggestion**: Move the state of `AskSheet` and `TakeoverBanner` into one pure reducer that also returns the props of the sheet (`isOpen`, the card, `maxDynamicContentSize`, the content style) and the timer delay, and test that reducer. Or add a renderer for node tests. At least correct the count in the accepted list, so the device run knows what it must cover.

### N1. [nit] With a keyboard up, the footer of every ask card opens under the keyboard

**Location**: `src/components/agent/agent-ui-view.ts:425-428`, `AgentAskSurface.tsx:171-181`.

**Finding**: `sheetBoundsOf` has no keyboard term. gorhom moves a sheet for the keyboard only when a `BottomSheetTextInput` inside the sheet has the focus. Otherwise it keeps the keyboard event in a cache and never applies it. The open path snaps to `detents[index]` with no keyboard offset. So the sheet opens at the screen bottom, and the keyboard covers the bottom of the sheet, where the footer is. This holds for a short card too. I see two real paths. First, the user types in the composer of chat B while the agent of chat A asks. The composer of B has no lock. Second, the user types in the store page during a free hold, and a listing, approve or payment ask opens.

**Evidence** (Trace and Estimate): `@gorhom/bottom-sheet/src/hooks/useAnimatedKeyboard.ts:66` caches a shown keyboard with no `target`. Only `BottomSheetTextInput.tsx:36` sets a target. `BottomSheet.tsx:1123` snaps to the detent. Probe P3 (arithmetic): on an SE the footer spans 463 to 623 pt, and a 260 pt keyboard starts at 407 pt. The user can escape: a tap on the card body blurs a react-native input (`ScrollView.js:1481`), and the web keyboard has a Done key. Nothing tells the user this.

**Suggestion**: Dismiss the keyboard when the surface changes to an ask (`KeyboardController.dismiss()` for the composer, and a blur for the page). Or add the keyboard height to the bounds.

### N2. [nit] The banner keys its buttons by choice, so a press that starts before an ask-to-ask swap answers the new ask

**Location**: `src/components/agent/AgentBrowserLayer.tsx:78-80`.

**Finding**: The sheet remounts its card per ask (`key={card.key}`). The banner keeps one `Button` per choice key across a swap. A login ask and an OTP ask have the same choice keys. React Native `Pressability` replaces its config on each render (`Pressability.js:398-400`) and calls the new `onPress` at release with no `disabled` check (`Pressability.js:743-757`). So a finger that is down on "Resume" of ask A when ask B replaces A calls `choose resume` for B at release, inside the inert window.

**Evidence** (Probe P4 and Trace): an abort of a held login ask and a new OTP ask in one batch move the banner from `toolu_login` to `toolu_otp`, and both have the choices `resume`, `cannot`, `end`. A free-to-ask swap is safe, because the free button and the button list are different elements.

**Suggestion**: Key the button row by `view.key`, for example `<View key={view.key} ...>`.

### N3. [nit] The banner inert window has no trace, so a tap on it looks like a lost touch

**Location**: `src/components/agent/AgentBrowserLayer.tsx:64-84`, `agent-ui-trace.ts:32-44`.

**Finding**: R74 adds a 300 ms window in which the banner buttons are disabled. A disabled button gets no press-in, so `pressHandlers` logs nothing. R77 traces touches only on the sheet container. The free banner button ("Resume agent" or "Close") has no press trace at all (`AgentBrowserLayer.tsx:74`). So the B3-6 blind spot moved to the banner.

**Suggestion**: Put `sheetTouch(view.key, live)` (or a banner twin) on the banner `Surface`, and wrap the free button in `pressHandlers`.

### N4. [nit] A card that opens during the close animation of the previous card is live at once

**Location**: `src/components/agent/agent-ui-view.ts:384-402`.

**Finding**: `sheetOf` treats a sheet as closed as soon as the surface leaves the ask. The gorhom close takes about 840 ms (run 7 trace: `sheet_animate 0 to -1` at ...347803, `sheet_change -1` at ...348642). If ask B arrives in that time, the sheet slides back up with B, and B is live at once. B's footer sits where A's footer was. This is the second-tap case of B2-5 with a close in between.

**Evidence** (Probe P1): A answered at T + 10, B opens at T + 60, B's card is live with all three buttons on and no wake time.

**Suggestion**: Keep `settleAt` when a new ask opens within the close time, or treat a sheet as closed only after `onChange(-1)`.

### N5. [nit] The layer guard does not see a Watch target that comes in through `WatchTarget`

**Location**: `src/components/agent/agent-ui-layer.test.ts:73-80`.

**Finding**: R75 says the layer guard forbids a gesture import. The guard matches `react-native-gesture-handler`, `GestureDetector`, `Gesture.` and `Pressable` in the layer source. An import of `WatchTarget` from `./RunScreen` matches none of them.

**Evidence** (Mutation): `l_watch_target_in_layer` adds the import and renders `<WatchTarget>` over the page in the layer. All tests pass.

**Suggestion**: Also forbid `WatchTarget` in the layer, or assert on the import list of the layer file.

### N6. [nit] A press longer than 500 ms on the Watch area no longer takes over

**Location**: `src/components/agent/RunScreen.tsx:53-63`.

**Finding**: A Gesture Handler tap fails after its default maximum duration of 0.5 s (`react-native-gesture-handler/apple/Handlers/RNTapHandler.m:52`, `:62`). The old `Pressable` treated a slow press as a press. R75 does not record this change. The "Take over" button still works, so the effect is small.

**Suggestion**: Set `.maxDuration(...)` to a larger value, or record the 500 ms rule in R75.

### N7. [nit] No test checks that the footer shows a choice that the model disables

**Location**: `src/components/agent/agent-ui-view.ts:371`.

**Evidence** (Mutation): `v_footer_enabled_only` drops each choice that is not in `enabled` from the footer. All tests pass. With this change, the buttons vanish during a mode call instead of turning grey, and the footer height jumps.

**Suggestion**: Add one `askCardOf` case with a pending mode call and assert every footer label with its `disabled` flag.

### N8. [nit] Neither CI job gates a merge

**Location**: `.github/workflows/app-tests.yml`, `.github/workflows/agent-contracts.yml:11-15`.

**Finding**: `gh api repos/Ronitron007/kyaloon-app/branches/main/protection` returns 404, and `rulesets` returns `[]`. So a red `app-tests` run does not block a merge into `main`. The contracts job runs only for a PR into `main`, so a stacked PR such as #29 gets no C4 mirror check until its parent PR. Each test in CI passes with a wide margin, and 60 random property seeds pass, so I found no flaky test.

**Suggestion**: Make `tests` and `contracts` required checks on `main`, if the plan of the repo allows it. Else record in the spec that CI is advisory.

## Checked, no finding

- **The pan path**: `enableContentPanningGesture={false}` makes gorhom render a plain `Animated.View` (`BottomSheetContent.tsx:236-238`). So the scroll view gets every vertical pan. The handle pan cannot move a one-detent sheet with no over-drag and no pan-down close.
- **The bounds on an SE with no keyboard**: content 611 pt, about 363 pt of body with three buttons. The handle is 24 pt (`bottomSheetHandle/styles.ts`: padding 10 and an indicator of 4), so `content = sheet - 24` agrees with gorhom's detent sum.
- **The scroll offset**: a new ask remounts the card, so the offset resets. The same ask keeps its offset.
- **The pure settle state**: no card or banner stays inert for good. A timer that fires early recomputes a smaller wake and schedules again. A render-phase `setKept` cannot loop, because the same surface returns the same state. A second swap moves `settleAt`.
- **The Watch tap**: the tap fails after 10 pt, so a back swipe or a drag gives no take-over. A new `canTakeOver` gives a new gesture object, and `GestureDetector` updates the handler after the commit. The lab target keeps its old rect. The app root has a `GestureHandlerRootView` (`app/_layout.tsx:24`).
- **Release and hooks**: every new trace sits behind the `__DEV__` guard, and the lead's export has 0 hits. No hook runs inside the portal. `onTouchStart` does not change the hit test.
- **The comment-lint caps**: all five describe blocks that spawn a process or parse Swift have the 30 s cap. `ts-comments.test.ts` has none and takes 21 ms.
