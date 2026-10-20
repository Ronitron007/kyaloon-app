# Run screen map (explorer, 2026-10-18, worktree node-22-call-hold at 73bd43e)

The "bottom sheet" in the owner's screenshot is not a sheet. It is the lower 45 percent of `RunScreen` itself. The web view sits above it and shows only the top 55 percent of the page. The gear is the Expo dev-client button, not app UI. A way back to the browser exists, but only as a secondary "Watch" button inside the Start card in the transcript.

## A. The run screen tree

Mount order (`app/_layout.tsx:31-34`): `ChatAgentUi` → `AgentUiProvider` renders, in order: `<Stack>` (chat `/` or run `/task/[id]`), then `<ChatBrowserLayer>` above the Stack, then `<AskSurfaceHost>` last and on top (`AgentUiProvider.tsx:20-27, 33-45`). The HeroUI `BottomSheet.Portal` draws in the portal host of `HeroUINativeProvider`, above everything.

On screen in the screenshot (route `/task/[id]`, presentation `watch`), bottom to top:
- Run screen `RunScreen.tsx:60-97`, full screen, from `runViewOf(state, chatId)` (`agent-ui-select.ts:203`).
  - invisible tap spacer `WatchTarget` (`RunScreen.tsx:50-58`), height `watchHeight` = 55% of (H − top inset), from `STATUS_RULES[status].watch`, `watchTapOf`.
  - header "The agent works in the store." `RunStatus` (`:35-48`) from `STATUS_COPY[status]`.
  - subtitle "Working in the store" `nowLine` from `RUN_COPY.working`, or the `status_line` / `summary_line` of an ask (`agent-ui-select.ts:197-201`).
  - step lines (✓ or "Not done.") `StepFeed` (`:13-33`) in a ScrollView, from `slice.feed` (`FeedLine`, `agent-ui-state.ts:204`).
  - "Back to chat" and "Take over": footer row (`:86-95`), `backToChat`, `free_take_over`, disabled when `!canTakeOver`.
- Web view clip `AgentBrowserLayer.tsx:129-132`, `{0, top, W, watchHeight}`, from `frameOf(presentationOf(state))`.

Every surface the view model can produce:
1. Run screen (route only): status, now line, feed, Back to chat, Take over, plus `freeNotice` "The browser is not ready. Try again."
2. Take-over banner, ask kind (`TakeoverBanner`, `AgentBrowserLayer.tsx:55-107`, from `bannerOf` at `agent-ui-select.ts:129`): card title, `BANNER_LINES[family]`, notice, one button per `choicesOf`: resolve = Resume / I cannot do this / End task. Commit = Resume / End task. Paying = I paid / I did not pay / Give control back. During a hand-back it shows "The page goes back to the agent."
3. Take-over banner, free kind: "You are in control. The agent waits." with "Resume agent". Stopped state: `BANNER_COPY.stopped` with "Close".
4. Hand-back line and "Keep control" inside the ask banner (`:79-83, 97-101`): `HAND_BACK_COPY` ("The agent continues in N s." or "You keep control…"). "Keep control" only in `watching` and `countdown` (`agent-ui-copy.ts:95-103`).
5. Payment banner (phase `paying`): "You are in control. Pay on the page." plus `TAP_PAY` and `UPI_FALLBACK`.
6. Ask sheet (`AgentAskSurface.tsx:173-213`, from `surfaceOf` at `agent-ui-select.ts:97`), card built by `askCardOf` (`agent-ui-view.ts:377`): Listing (Use this listing / Find another listing / End task), Approve (Approve / Decline / End task), Resolve and commit (handoff copy, Take over / I cannot do this / End task), Payment review (lines, fees, pinned total and flags, I will pay / Do not buy, recovered: I paid / I did not pay / I will pay). Optional "The agent says:" reason and "Another chat needs you." + "Open chat".
7. Consent overlay, full screen `absolute inset-0`, Not now / I agree (`AgentAskSurface.tsx:244-272`).
8. Start card in the transcript (`StartCard.tsx`): open = facts + Start / Cancel. Closed = one line + "Watch" when `canWatch`.

Sizes: sheet max height H − top − 12, content max = that − 24 (`sheetBoundsOf`, `agent-ui-view.ts:450`). Sheet overlay `isCloseOnPress={false}`, no dismiss path. Banner estimate 160 pt, then measured height (`AgentBrowserLayer.tsx:18, 116`).

## B. Native web view placement

`AgentBrowserView` is an ordinary native component React positions (`requireNativeView`, `modules/agent-browser/index.ts:17`). The Swift `ExpoView` hands itself to `AgentBrowserController.attach(to:)` (`ios/AgentBrowserView.swift:6-10`, `AgentBrowserController.swift:82-89`). One view for the whole app (N22-D3), inside an absolute root and a clip view (`agent-ui-layer.ts:29-42`).

`frameOf` (`agent-ui-frame.ts:23-49`):
- hidden: opacity 0, full-height clip, no touches, no accessibility.
- watch: clip cut to `watchHeight`, page full height `{0,0,W,H−top}`. The web view does not shrink, the clip crops it. The lower 45% is RunScreen under the layer.
- take_over / paying: clip full screen with `bg-background`, page starts at `top + bannerHeight` (the banner shrinks the web view, the only frame that changes the view size, N22-D32).
- ask sheet: covers the web view as a portal, never resizes it.

`traceSheetState` (`agent-ui-trace.ts:47-50`, Debug only, called at `AgentAskSurface.tsx:193`). `agentUiCovers` (`agent-ui-view.ts:533-535`) = `presentation !== hidden || surface !== none`, used by `ChatScreen.tsx:138-141` only to close `ProductSheet`. `lockOf` (`ChatScreen.tsx:136-137`) wraps `composerLockOf` (`agent-ui-select.ts:208`), sets the composer placeholder and turns the composer off.

## C. Navigation

- In: after a successful Start the reducer emits `open_run` (`agent-ui-reduce.ts:424`), the store calls `openRun` → `router.push('/task/[id]')` (`agent-routes.ts:3-5`, `agent-ui-store.ts:190`). Only manual way in: the closed Start card "Watch" (`StartCard.tsx:21-27`).
- "Browser open" state = `state.route`. `RunScreen` `useFocusEffect` sends `route_focused` / `route_blurred` (`RunScreen.tsx:66-71`, `agent-ui-reduce.ts:322-325`). `presentationOf` shows `watch` only while `route === chatId` and the status is watched (`agent-ui-select.ts:80`). A held ask or a user hold forces `take_over` on any route (`:76-79`).
- "Back to chat" = `router.back()` (`agent-routes.ts:7-10`); route blurs, `route` null, frame hidden, the agent keeps working out of sight.
- Why no way back: `ChatScreen` reads only `lock` and `agentCovers`, no pill/banner/header control. The single re-entry is the Start card "Watch", which scrolls away, renders only for `activeChatId`, and `canWatch` is true only for `running`, `needs_user`, `at_payment`, `user_paying` (`STATUS_RULES`, `agent-ui-state.ts:430-441`). `liveChat(state)` (`agent-ui-state.ts:415`) finds the chat whose task the user can watch, not exported through the barrel `agent-ui-model.ts`. `ChatHeader` and `HistoryDrawer` know nothing of the task.

## D. The floating gear

expo-dev-client FAB: `node_modules/expo-dev-menu/ios/FAB/DevMenuFABView.swift:108`, own `DevMenuFABWindow` above every screen, Debug only, turned off by the dev menu preference (`setShowFloatingActionButton`). The app's own gear (`SettingsIcon`) is only in `HistoryDrawer.tsx:74`.

## E. Tests and spec rows a redesign touches

Tests:
- `src/ui-guard.test.ts`: `MIGRATED` list fixes the count of `style={{` per file (RunScreen, AgentBrowserLayer, AgentAskSurface must have 0). Ask sheet source checks: `accessible={false}` on `BottomSheet.Content` (W2), `Keyboard.dismiss` when the sheet opens (N1), pinned blocks after the scroll and `flashScrollIndicators` (W1). A regex fixes `watchTapOf(Gesture.Tap(), canTakeOver, () => dispatch({ type: 'free_take_over' }))` in RunScreen (N6).
- `agent-ui-layer.test.ts`: root and clip stay native, root never takes touches. Hidden and watch take no touch and no VoiceOver. A take-over is modal. The layer has no gesture, no `Pressable`, no `WatchTarget` (`:74-82`). Banner keys and traces fixed by regex (`:88-95`).
- `agent-ui-view.test.ts`: banner text (payment `:290`, login `:296`, hand-back `:305`, free `:331`), sheet and banner swap timing `:450-642`, `sheetBoundsOf` `:787`, `agentUiCovers` `:800-809`, watch tap rules `:841-847`.
- `agent-ui-model.test.ts`: `frameOf`, `watchHeight`, `runViewOf`, `composerLockOf`, `canWatch` (`:2003-2008`).
- `agent-ui-trace.test.ts:69-70`: the `sheet_state` log.
- `agent-ui-copy.test.ts`: every string non-empty, `UPI_FALLBACK` exact, each lock has a line.

Spec rows (`docs/superpowers/specs/2026-10-16-node-22-hitl-ui-design.md`):
- N22-D3 one `AgentBrowserView` for the whole app, no teleport, no TrueSheet.
- N22-D11 run route `app/task/[id].tsx`, id = chat ID.
- N22-D12 / D51 composer off while the task is live, placeholder names the reason.
- N22-D13 node-only vitest on `.ts` files, new UI files join `MIGRATED`.
- N22-D25 the sheet shows "Another chat needs you." + "Open chat".
- N22-D32 the view changes size only in the user frame. Only the clip changes in Watch.
- N22-D33 the layer renders after the `Stack`, never unmounts, never `display:none`, never changes `zIndex`.
- N22-D34 one ask at a time, the sheet has no dismiss path.
- N22-D35 consent is an overlay, not a route.
- N22-D52 the free Take over needs an empty ask surface.
- N22-R25 the payment review sheet shows over a take-over frame.
- N22-R34 Watch takes no touch and no accessibility. A take-over starts only from a user action.
- N22-R45 the banner sits inside the layer root, outside the clip, because a take-over is modal.
- N22-R54 the Watch tap target lives inside the stack screen, not in the layer, because the iOS 26 back swipe starts anywhere on the screen.
- N22-R56 / R73 a swapped card or banner stays inert for 300 ms.
- N22-R72 the card body scrolls, the footer buttons stay fixed.

## F. Rules a redesign must keep

1. Invariant 11: the UI reads no page content, only the device-only booleans from `readChore`.
2. Invariant 14 and N22-D45: only native, fixed-copy controls answer. The model `reason` is secondary text only.
3. Invariant 7 and N22-D34: an open ask stays visible until a button answers it. A collapse into a circle must not hide or dismiss an ask. A dismiss must never answer.
4. Payment: the review card is the only check of the total before Pay (N22-R25). The UPI fallback shows on every payment take-over (N22-D9). No `confirmation_seen` (N22-D8), no `approved` for `commit_method_selected` (N22-D5).
5. Touch: Watch takes no page touch (invariant 15). Touches are off while a resume runs (invariant 18). Any take-over control in Watch must live inside the stack screen (N22-R54). The control must not change `zIndex` or unmount the view (N22-D33).
6. VoiceOver: the take-over root is `accessibilityViewIsModal`, so every take-over control stays inside that root (N22-R45). Sheet content stays `accessible={false}` (W2). A card that is not live is `accessibilityElementsHidden`. "Done" label on ✓. The Watch spacer is not an accessibility element, so there is one "Take over" button.
7. Repo rules: HeroUI and theme classes only, no hex colors, no `style={{`. No code comments. No edits to `src/agent/contracts/` or `ios/` (the module `modules/agent-browser/ios/` is allowed).

For a return-to-browser button: a chat-screen control can open the browser with `openRun(chatId)` and a new exported selector built on `liveChat` or `STATUS_RULES[...].watch`.
