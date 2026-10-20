# Reviewer B3: the views, the layer, the lab and the signed-in path on the final code

Code head: `5b740a0` on `abhay/node-22-hitl-ui`. Two commits landed during this review, `dfcb7f3` and `03bd06f`. They change CI, the comment-lint tests and the trail docs. They change no view code. I read `5322b8e...HEAD` for the view files and `f7f84b7..f0aaf15` for the G changes.

Proof legend:

- **Probe**: a scratch test outside the repo, `<scratchpad>/B3/b3.test.ts`. I ran it from the worktree with `npx vitest run --config <scratchpad>/B3/vitest.config.mts`. Both probes pass, and each probe asserts the defect.
- **Trace**: a line trace through the repo code or the installed library code.
- **Bundle**: `grep -a -c -F` on the iOS Release `.hbc` that another round-3 reviewer exported to `<scratchpad>/export` at 23:00. The bundle holds the G string "The page goes back to the agent.", so it is a build of the G code. I did not run Metro.
- **Estimate**: arithmetic on layout sizes from the class names. I did not measure it on a device.

Gates: `npm run typecheck` exits 0. `npx vitest run` passes 77 files and 2350 tests. `node scripts/comment-lint/cli.mts ts --all` reports no comment.

## Round-2 view items

| Item | Status | Evidence |
|---|---|---|
| 3 (B2-1, the Watch target) | PARTLY | The code part is done. The layer has no `Pressable` and sends no `free_take_over` (`AgentBrowserLayer.tsx:77-107`). The run screen spacer is the target, inside the stack screen (`RunScreen.tsx:68`). The lab has the same target under its top panel (`AgentLab.tsx:121-126`, `:280`). Trace: on iOS 26 the content pop gesture calls `cancelTouchesInParent` when it starts (`react-native-screens/ios/RNSScreenStack.mm:843-855`, `:776-784`). That call resets the Fabric surface touch handler (`ios/utils/RCTSurfaceTouchHandler+RNSUtility.mm:5-10`), so a swipe gives the spacer no `onPress`. The verdict also asks for the device check of the swipe. Runs 4, 5 and 6 mark it INCONCLUSIVE. The lab cannot give it, because the lab mounts its layer inside its own stack screen. |
| 4 (B2-2, the hand-back banner) | FIXED | `bannerOf` sets `handingBack` for the ask of the running resume (`agent-ui-select.ts:121-130`). `bannerTextOf` then shows the title and one fixed line with no notice (`agent-ui-view.ts:280-288`). A test covers a login and a payment (`agent-ui-view.test.ts:291-317`). |
| 5 (B2-5, the second tap) | FIXED for the sheet | `sheetOf` makes a card inert when it replaces the card of another ask in the open sheet (`agent-ui-view.ts:339-345`). A timer makes it live after 300 ms (`AgentAskSurface.tsx:148-153`). The card has the ask key as its React key (`:159`). Tests cover the swap, a new surface of the same ask, a stale settle and the close. The banner has the same defect class (finding 2). |
| 10 (B2-4, the lab callback) | FIXED | `openLabChat` is a `useCallback` on the stable `write` (`AgentLab.tsx:144-148`, `:272`). |
| 11 (the first-tap trace) | FIXED | Each sheet and banner ask button logs `onPressIn` and `onPress` with `Date.now()` (`agent-ui-trace.ts:13-22`, `AgentAskSurface.tsx:126`, `AgentBrowserLayer.tsx:67`). The store logs `agent_ui.choice` with `accepted` (`agent-ui-store.ts:82`). The sheet passes the gorhom `onAnimate` and `onChange` (`AgentAskSurface.tsx:13`, `:158`). HeroUI calls its own press animation and then the given `onPressIn` (`pressable-feedback/pressable-feedback.tsx:85-93`). It also wraps `onAnimate` (`helpers/internal/components/bottom-sheet-content.tsx:203-218`). So the trace does not change the touch path. Bundle: 0 hits for each of the five trace strings. Finding 6 names a blind spot. |

## Findings

### 1. [warning] A tall ask card pushes its answer buttons below the screen, and the sheet cannot scroll or close

**Location**: `src/components/agent/AgentAskSurface.tsx:88-133`, `:155-161`.

**Finding**: The ask sheet uses gorhom dynamic sizing with no snap points and no scroll view. When the content is taller than the container, gorhom puts the sheet top at the container top (`@gorhom/bottom-sheet/src/hooks/useAnimatedDetents.ts:79-86`). The rest of the content goes past the bottom edge. `BottomSheetView` does not scroll. `enableOverDrag={false}` and `enablePanDownToClose={false}` stop each pan. `onOpenChange` ignores a close, and the overlay takes each touch. The answer buttons are the last children of the card, so they leave the screen first. The user then cannot answer, cannot close the sheet and cannot use the app. Only the ask deadline ends this state.

**Evidence** (Trace and Estimate):

- The contract allows up to 10 payment lines. Each line has a title of up to 120 characters, a pack of up to 60 and a seller of up to 80 (`src/agent/contracts/agent-contracts.ts:3153-3172`). The listing input allows 300 characters of evidence and an observed title of 200 characters (`:3109-3114`).
- HeroUI gives the content 20 pt of padding and `pb-safe-offset-3`, which is the home strip plus 12 pt (`heroui-native/src/styles/components/bottom-sheet.css:11-14`, `components/bottom-sheet/bottom-sheet.styles.ts:41-43`). The card adds `px-5`, `pt-2` and `pb-8`. A `md` button is 48 pt high (`styles/components/button.css:50-55`).
- Estimate for a payment card with 4 cart lines, fees, discount, coupon, address, slot and 2 flags: about 865 pt on an iPhone SE. The screen is 667 pt high, so "I will pay" and "Do not buy" are both off the screen. On an iPhone 16 (852 pt), a card with 6 lines hides both buttons.
- A multi-line cart is a real case. The agent works in the merchant session of the user, and the approval `unexpected_cart_line` exists for a line that the user did not ask for.
- Estimate for a listing card at the contract maximum: about 1070 pt. That is above the height of each iPhone.
- The lab seeds are short (`src/agent/client/testing/control-seeds.ts:33-68`). Each device run used an iPhone 17 or an iPhone 17e. No run could show this.

**Suggestion**: Follow the HeroUI guide for scrollable content (`heroui-native/src/components/bottom-sheet/bottom-sheet.md:83-108`). Put the card body in `BottomSheetScrollView`, keep the choice buttons in a fixed footer, and set a fixed sheet height below the top inset. Add a lab seed at the contract maximum, and run it once on an iPhone SE simulator.

### 2. [nit] The banner turns "Resume agent" into the Resume of a login ask in place, so one tap can answer an ask that the user did not read

**Location**: `src/components/agent/AgentBrowserLayer.tsx:60-71`, `agent-ui-reduce.ts:119-127`, `:205-209`, `agent-ui-state.ts:98-103`, `:329`.

**Finding**: During a free hold, the banner shows one button, "Resume agent". When a `resolve` or `commit` ask opens, the ask takes the hold (rows A2 and M11). The banner then shows the ask buttons "Resume", "I cannot do this" and "End task". "Resume" is in the slot of "Resume agent". The banner has no inert time, because round-2 item 5 changed only the sheet. So a tap that the user aims at "Resume agent" answers the login ask `resolved` after the resume. The ask title appears only with the swap, so the user did not read the ask before the tap.

**Evidence** (Probe, first test): Watch, free Take over, reply `user`. Slot 0 is "Resume agent", which sends `free_resume`. A login ask opens. Slot 0 is now "Resume", enabled, with the title "Log in to the store", and the surface is `none`. One `choose resume` gives a `resume` effect. The reply `agent` gives the answer `{ tool: 'request_handoff', outcome: 'resolved', user_ms: 0 }`.

**Suggestion**: Use the sheet rule in the banner too. Keep the ask buttons of the banner inert for `SWAP_INERT_MS` after the banner changes from `free` to `ask`, or from one ask key to another.

### 3. [nit] A drag on the Watch area still starts a take-over

**Location**: `src/components/agent/RunScreen.tsx:68`, `src/agent/lab/AgentLab.tsx:125`.

**Finding**: B2-1 named two inputs that start a take-over by accident: the back swipe and a vertical drag. The fix covers the back swipe only. A `Pressable` keeps the press while the finger stays in its rectangle, and it calls `onPress` at release. Movement stops only the long-press timer. So a vertical drag on the Watch page, for example an attempt to scroll it, sends `free_take_over`. The agent pauses, and the full-screen page opens.

**Evidence** (Trace): `react-native/Libraries/Pressability/Pressability.js:501-515` cancels only the long-press timer on movement. `:743-757` calls `onPress` at `RESPONDER_RELEASE` from a press-in state. The spacer has no `onLongPress`, so a slow drag also gives a press.

**Suggestion**: Use a tap that fails on movement, for example a Gesture Handler `Gesture.Tap()` with a small `maxDistance`. If a drag must stay a take-over, write that rule in the spec.

### 4. [nit] The Watch page does not move with the stack transition

**Location**: `src/components/agent/RunScreen.tsx:54-59`, `agent-ui-select.ts:79`.

**Finding**: The page is in the layer, outside the stack, and it follows `state.route`. The route changes only at the focus and blur events. During a back swipe, the run screen and the chat slide, but the opaque page stays at the top 55 % of the screen. The native stack pops the route only at `onDismissed`, after the gesture ends. So the page covers the chat header for the full swipe. On a push, the run screen focuses at mount, so the page shows over the chat before the run screen slides in. The page takes no touch in Watch, so the effect is visual only.

**Evidence** (Trace): `expo-router/build/react-navigation/native-stack/views/NativeStackView.native.js:429-432` pops at `onDismissed`. `:393-401` sends `transitionStart` with `closing: true` when the swipe starts. `expo-router/build/react-navigation/core/useFocusEvents.js:106-140` sends blur and focus only after the state changes.

**Suggestion**: Hide the page on `transitionStart` with `closing: true`, and show it again on `gestureCancel`. Or accept the effect and record it in the spec.

### 5. [nit] The product sheet close rule reads only the page, not the ask sheet

**Location**: `src/components/chat/ChatScreen.tsx:96-98`, `:141-144`, `:334`.

**Finding**: `ChatScreen` closes the product sheet only when `presentationOf` is not `hidden`. On the chat screen, an ask sheet opens while the presentation stays `hidden`. Each HeroUI sheet renders in its own `FullWindowOverlay` from one JS portal host. The host renders the portals in the order of registration (`heroui-native/src/primitives/portal/portal.tsx:40-52`, `:76`). Each overlay adds its container to the window when it mounts, so a later overlay is above an earlier one (`react-native-screens/ios/RNSFullWindowOverlay.mm:142-161`). On a cold start, `ChatScreen` mounts before the store exists, so the ask sheet is on top. A `ChatScreen` that mounts after the store exists registers its product sheet last. One path is a deep link to `/task/<id>` with no history, then "Back to chat", which replaces `/` (`agent-routes.ts:7-10`). Then the product sheet is on top. Its backdrop covers the ask sheet and takes its taps until the user closes the product sheet.

**Evidence** (Probe, second test): with a running task and no route, a listing ask gives `presentationOf` `hidden` and `surfaceOf` `ask`. So the effect at `ChatScreen.tsx:141-144` keeps the product sheet open. The overlay order is a trace. I did not run it.

**Suggestion**: Close the product sheet also when `surfaceOf(state).kind` is not `none`.

### 6. [nit] The trace cannot see a tap on an inert or disabled card, and round 3 adds such a window

**Location**: `src/components/agent/AgentAskSurface.tsx:92`, `:125-130`, `:148-153`, `agent-ui-trace.ts:13-22`.

**Finding**: The trace logs only through the `onPressIn` and `onPress` of a button. A disabled button gets no press-in. An inert card has `pointerEvents="none"`, so its buttons get no touch. A tap in each of these states leaves no log line. That log is the same as the log for "no touch reached the app". The 300 ms swap window of item 5 is a new state of this kind. A tap in it does nothing by design, and the device log then looks the same as the open first-tap defect.

**Suggestion**: In a Debug build, log `onTouchStart` on the sheet content container (`contentContainerProps`) with the card key, `live` and the time. The log then separates "a touch reached the sheet" from "a touch reached a live button".

## The hunt: checked, no finding

- **Root layout order**: `ChatProvider` holds `ChatAgentUi`. `ChatAgentUi` renders the `Stack`, then `ChatBrowserLayer`, then the ask surface host (`app/_layout.tsx:29-35`, `AgentUiProvider.tsx:20-27`). So the layer is above the stack, and the consent overlay is above the layer. `RootLayout` renders again only on a theme change, so the memoized `AgentUiForChat` keeps the same `children`.
- **HeroUI portal**: the portal host is a child of `HeroUINativeProvider`, outside `AuthProvider`, `ChatProvider` and the agent UI context (`heroui-native/src/providers/hero-ui-native/provider.tsx:64-71`). The portal subtree calls no app hook. `AskCard` gets `dispatch` and `onOpenChat` as props. `pressHandlers` and `sheetMotion` are plain functions, not hooks. The HeroUI contexts of the subtree are above the host, or `BottomSheet.Portal` gives them again (`components/bottom-sheet/bottom-sheet.tsx:114-144`, `primitives/bottom-sheet/bottom-sheet.tsx:115-123`). Nothing throws.
- **Run route**: `useFocusEffect` sends `route_focused` and `route_blurred`. A new store gives a new `dispatch`, so the effect runs again and focuses the new store. The navigator sends blur before focus (`useFocusEvents.js:131-139`), so two run screens of one chat cannot leave `route` null. A deep link with no history replaces `/`. A bad `id` redirects. With no store, the screen shows the no-agent line and no spacer.
- **The spacer and the back gesture**: see item 3. A disabled `Pressable` does not take the responder, so the touch goes to the parent.
- **Start card**: `StartCard` is memoized on primitive props. Its selector is a `useCallback` with `sameData`. With no store or a halted agent, a decoded result gives the closed card (`agent-ui-view.ts:150-154`). A live tool use gets `tool_use_id` from `renderEventToToolUseContent` (`src/lib/chat/reduce-entry.ts:90-93`), and the history decoder adds the result.
- **Composer lock**: two primitive selectors (`ChatScreen.tsx:139-141`). After a halt, `task()` returns null (`agentClient.ts:934`), so the lock clears.
- **Sign-out and account switch**: `bind()` sets the old agent to `stopped` before its first await (`agentClient.ts:955-958`), so the `AgentUiForChat` cleanup disposes the old store. The layer returns null for a user mismatch (`dataStore.ts:38-40`). The ask host unmounts the sheet and removes its portal. If a take-over leaves native mode `user`, the mount read of the next store sees `user`, and the hand-back sends a resume.
- **Render load**: `useAgentUiSelector` keeps the last equal value, and each selector is a module function or a `useCallback`. The layer renders on each store change, but Fabric diffs equal styles to no native update.
- **Lab Release leak**: `app/(dev)/agent-lab.tsx:6-10` requires the lab only under `__DEV__`. Metro inlines `__DEV__` and folds the branch in a Release build (`metro-transform-worker/src/index.js:177-208`). Bundle: 0 hits for "Kyaloon agent lab", "[agent-lab]", "agent-lab-user", "Node 22 UI" and "Route: run screen". No app file imports `control-seeds`, `lab-worker`, `lab-driver` or `lab-auth`. `scripts/agent-lab/worker.mjs` is a Node script outside the bundle.
- **Debug trace in Release**: each trace is behind `typeof __DEV__ !== 'undefined' && __DEV__`. Bundle: 0 hits for `agent_ui.press_in`, `agent_ui.press`, `agent_ui.sheet_animate`, `agent_ui.sheet_change` and `agent_ui.choice`.
- **Outside this range**: `app/(dev)/browser-lab.tsx` imports the node 12 browser lab at the top of the file, so that code ships in Release (Bundle: 1 hit for `labViewStore`). The screen redirects in Release, and node 22 adds nothing to it.
