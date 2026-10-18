# Plan: the control circle, the control panel and the return bar

Spec: `docs/superpowers/specs/2026-10-18-control-circle-design.md` (the contract). Owner direction: `docs/superpowers/specs/2026-10-18-control-circle-direction.md`. Branch `abhay/node-22-control-circle`, stacked on PR #31 (`73bd43e`).

Rules for every task:

- Write the failing test first. Run it and see it fail for the right reason. Then write the code.
- Run `npm test`, `npm run typecheck` and `npm run lint:comments:ts` before each commit. All three must pass.
- One commit per task. Never use `--no-verify`.
- No code comments. No edit of `src/agent/contracts/` or `ios/`. HeroUI Native and theme classes only. No `style={{` in a file on the ui-guard `MIGRATED` list.
- A deviation from the spec goes into the "Implementation reconciliation" section of the spec, in the same commit as the code.

## Task a: the page rect and the frame

Files: `agent-ui-frame.ts`, `agent-ui-layer.ts`, `agent-ui-model.ts`, `AgentBrowserLayer.tsx`, `RunScreen.tsx`, `AgentLab.tsx`, and their tests.

1. Tests first:
   - `agent-ui-layer.test.ts`: `layerProps(frame, page, panelOpen)` with full-window clips. The page style is the same in every presentation and every placement. A take-over clip is hidden from VoiceOver while the panel is open, and reachable while it is closed.
   - `agent-ui-model.test.ts`: the `frameOf` cases without `bannerHeight` and without `view`. Every clip starts at `y = 0` and has the full window height. Delete the `watchHeight` test.
2. Code:
   - `frameOf(presentation, screen, hidden?)` returns `{ opacity, full, clip }`. Every clip is `{0, 0, W, H}`, or `{W, 0, W, H}` for the offscreen placement.
   - `pageRectOf(screen, insets)` returns `{0, top, W, H - top - bottom}`.
   - `layerProps(frame, page, panelOpen)`. Export `rectStyle`. Delete `bannerSlotStyle`, `watchHeight` and `WATCH_FRACTION`.
   - The layer passes `pageRectOf` and drops the banner height state. The banner stays until task e.
   - `RunScreen` and `AgentLab` stop using `watchHeight`. The Watch target fills the run screen. The lab keeps its old top panel height as a local constant for the node 21 path.
3. Check: `npx vitest run src/components/agent src/ui-guard.test.ts`, then the three gates.
4. Commit: `feat(agent-ui): give the page one rect in every presentation`.

## Task b: the dock state and the dock selectors

Files: `agent-ui-state.ts`, `agent-ui-select.ts`, `agent-ui-reduce.ts`, `agent-ui-model.ts`, `agent-ui-view.ts`, `agent-ui-trace.ts`, `agent-ui-model.test.ts`.

1. Tests first, in a new describe block "CC: the dock state":
   - `dock_toggled` opens the panel on `dockKeyOf(state)` at `at`, and a second `dock_toggled` closes it. With `dockKeyOf` null it returns the same state object.
   - `dock_closed` closes the panel and emits nothing.
   - `watch_tapped` with the panel open only closes it: no effect, and the state differs only in `dock`. With the panel closed it acts as `free_take_over`.
   - A free take-over and its resume close a panel that was open, and the panel stays closed after the resume.
   - `watchTargetOf`: `shown` follows the status, `enabled` is `canFreeTakeOver || panelOpenOf`.
   - `returnOf`: a task in another chat (`elsewhere`), an ask over a running task (`needsYou`, the ask chat wins), null on the run route, null after the end, null while the dock shows.
   - `dockOf` on the chat route while a held ask resumes: the dock shows, with End task enabled.
   - Properties over `arbScript`, with three new commands (`dock_toggled`, `dock_closed`, `watch_tapped`): an open panel always has the current `dockKeyOf`, and no dock row emits an effect except `watch_tapped` when it falls through to `free_take_over`.
2. Code:
   - `HeldChoice` and `DockState` in `agent-ui-state.ts`. `AgentUiState.dock`. The three actions in `UiAction`.
   - `BannerKey` and `bannerKeyOf` move to `agent-ui-select.ts`, unchanged. `DockKey`, `dockKeyOf`, `panelOpenOf`, `Dock`, `dockOf`, `watchTargetOf`, `ReturnTarget` and `returnOf` join them.
   - `reduceAgentUi`: the three rows and the `dockKept` pass, outermost.
3. Check: the model test on 5 seeds (`FC_SEED=1..5 npx vitest run src/components/agent/agent-ui-model.test.ts`), then the three gates.
4. Commit: `feat(agent-ui): the model owns the dock panel`.

## Task c and d: the pure dock module and its copy

Files: `agent-ui-dock.ts` (new), `agent-ui-dock.test.ts` (new), `agent-ui-copy.ts`, `agent-ui-copy.test.ts`, `agent-ui-view.ts`, `agent-ui-view.test.ts`, `agent-ui-model.test.ts`.

1. Tests first:
   - Geometry: `circleAt` stays out of the 20 pt edge strips, the head band, the foot band and the keyboard, for 390 by 844, 375 by 667 and 430 by 932, with and without a keyboard. A fast-check property over the geometry and the spot.
   - `spotOf` snaps to the nearer edge after the 0.1 s projection, and keeps `at` inside 0 to 1.
   - `dockPanOf` runs on JS with `minDistance(10)`. `dockTapOf` runs on JS with `maxDistance(10)`, and toggles only at the end of a tap that succeeds.
   - `slotSwapOf`: a new label slot is off at 299 ms and on at 300 ms, also when it appears after none. The same key keeps the same object.
   - `dockViewOf`: each row of the label table. The paying label holds `UPI_FALLBACK` with the panel open or closed. The panel buttons are off for 300 ms after `openedAt`. The three marks.
   - `dockLayoutOf`: no scrim in Watch for any input. The label and an open panel never overlap.
   - Properties over `arbScript` in the model test: no dock button answers an `asking` ask or carries `pay`, every dock button shown on acts, every dock button shown off does nothing, and `dockLayoutOf` gives no scrim outside a take-over.
   - Copy: the new strings are not empty, and the paying label is pinned.
   - The banner swap tests become slot tests. `bannerSwapOf`, `bannerWakeIn`, `NO_BANNER` and `handBackLineOf` have no caller after task e, so they go in task e.
2. Code: `agent-ui-dock.ts` with `DOCK`, `DEFAULT_SPOT`, the types of the spec, `bandOf`, `circleAt`, `spotOf`, `labelSlotOf`, `slotSwapOf`, `dockViewOf`, `dockWakeIn`, `dockLayoutOf`, `uiActionOf`, `returnViewOf`, `dockPanOf` and `dockTapOf`. `DOCK_COPY`, `DOCK_MARK_COPY` and `RETURN_COPY` in `agent-ui-copy.ts`.
3. Check: the dock test, the model test on 5 seeds, then the three gates.
4. Commit: `feat(agent-ui): the pure dock geometry, view and gestures`.

## Task e: the dock on screen, and the bare run screen

Files: `AgentDock.tsx` (new), `AgentBrowserLayer.tsx`, `RunScreen.tsx`, `agent-ui-trace.ts`, `agent-ui-view.ts`, `agent-ui-layer.test.ts`, `agent-ui-trace.test.ts`, `agent-ui-view.test.ts`, `src/ui-guard.test.ts`.

1. Tests first:
   - `ui-guard`: `MIGRATED` adds `AgentDock.tsx` at 0 styles. The N6 regex reads `watchTapOf(Gesture.Tap(), enabled, () => dispatch({ type: 'watch_tapped' }))`.
   - `agent-ui-layer.test.ts`: `<AgentDock` renders after the clip inside the root. The layer still has no gesture, no `Pressable` and no `WatchTarget`. The banner source checks move to `AgentDock.tsx`: the label row and the panel are keyed by their slot, the scrim renders only under `layout.scrim`, and the dock buttons carry the press trace.
   - `agent-ui-trace.test.ts`: `dock_touch` and the `dock` press trace.
2. Code:
   - `AgentDock.tsx`: the static host, the scrim, the label, the circle in a `GestureDetector` with `Gesture.Exclusive(pan, tap)`, Reanimated shared values for the drag, and the panel. Focus moves to the panel title when the panel opens. `onAccessibilityEscape` sends `dock_closed`.
   - `AgentBrowserLayer.tsx`: the banner goes. `<AgentDock onBack={onBack} />` is the last child of the root. The layer takes `onBack`.
   - `RunScreen.tsx`: a full-screen `WatchTarget` while `watchTargetOf(...).shown`, else the end view.
   - Delete `bannerSwapOf`, `bannerWakeIn`, `NO_BANNER`, `handBackLineOf` and `bannerTouch`.
3. Check: the three gates.
4. Commit: `feat(agent-ui): the control circle and the control panel`.

## Task f: the return bar and the Start card

Files: `PageReturnBar.tsx` (new), `ChatScreen.tsx`, `StartCard.tsx`, `agent-ui-copy.ts`, `src/ui-guard.test.ts`.

1. Tests first: `MIGRATED` adds `PageReturnBar.tsx` at 0 styles. A source check: `<PageReturnBar` renders inside `KeyboardStickyView`, before `<ChatComposer`. `START_CARD_COPY` has no `watch` key, and the closed Start card uses `RETURN_COPY.open`.
2. Code: the bar, its place in the chat screen, and the Start card label.
3. Check: the three gates.
4. Commit: `feat(agent-ui): the return bar above the chat composer`.

## Task g: the lab

Files: `src/agent/lab/AgentLab.tsx`.

1. The layer gets `onBack`, which sends `route_blurred` for the lab chat. The lab Watch target fills the lab while the page shows in Watch, and the lab controls stay reachable when the page is hidden.
2. Check: the three gates.
3. Commit: `fix(agent-lab): map Back to chat to route_blurred`.

## Task h: the spec rows and the reconciliation

Files: `docs/superpowers/specs/2026-10-16-node-22-hitl-ui-design.md`, `docs/superpowers/specs/2026-10-17-hand-back-design.md`, `docs/superpowers/specs/2026-10-18-control-circle-design.md`.

1. The node 22 rows of the amendment table, the new rows N22-D57 to N22-D61, the frame table and the invariant 13 test.
2. The hand-back section "The banner".
3. The "Implementation reconciliation" section of the control-circle spec, with each deviation and the test counts.
4. Commit: `docs(control-circle): amend the node 22 rows and record the reconciliation`.

## Device checks (the lead)

The drag, a back swipe beside the circle, VoiceOver with the panel open, the largest Dynamic Type, the Blinkit cart bar in the new page rect, the keyboard of a page field under the circle.
