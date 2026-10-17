# Owner fix3-views: items 9 to 14 of the verdict

Worktree: `/Users/abhaygodara/Documents/Projects/kyaloon-app/.worktrees/abhay/node-22-fix3-views`, branch `abhay/node-22-fix3-views`, cut from `03bd06f`. Read `.audit/review3/fix-brief-common.md` first.

You own: `src/components/agent/agent-ui-view.ts`, `agent-ui-trace.ts`, `AgentAskSurface.tsx`, `AgentBrowserLayer.tsx`, `RunScreen.tsx`, `StartCard.tsx`, `AgentUiProvider.tsx`, `src/components/chat/ChatScreen.tsx`, `src/agent/lab/AgentLab.tsx`, `src/agent/client/testing/control-seeds.ts`, `lab-worker.ts`, `scripts/agent-lab/worker.mjs`, `src/ui-guard.test.ts`, and the tests `agent-ui-view.test.ts`, `agent-ui-layer.test.ts`, `agent-ui-trace.test.ts`, `lab-worker.test.ts`. The model owner owns `agent-ui-state.ts`, `agent-ui-reduce.ts`, `agent-ui-select.ts`, `agent-ui-frame.ts`, `agent-ui-model.ts`, `agent-ui-store.ts`, `agent-ui-copy.ts` and their tests. Do not edit those. If a fix needs a selector change, write the pure rule in `agent-ui-view.ts` instead.

The node test setup cannot render a component. So every rule that a test must check lives in a pure function in `agent-ui-view.ts`, and the component only calls it. Two source guards in `agent-ui-layer.test.ts` match source text, so read them before you edit the layer or the run screen.

## Item 9: a tall card scrolls, and the buttons stay on screen (B3-1)

`AgentAskSurface.tsx` lines 88 to 161. Read the HeroUI guide `node_modules/heroui-native/src/components/bottom-sheet/bottom-sheet.md` lines 83 to 108 for scrollable content. Put the card body (title, lines, rows, facts, agent text, the elsewhere block) in a `BottomSheetScrollView`. Keep the choice buttons in a fixed footer below the scroll view, inside the sheet. Cap the sheet height so the footer stays above the home strip and below the top inset. Keep the sheet with no dismiss path, keyed cards, and the inert swap. Pure rule to test: a function in `agent-ui-view.ts` that splits a surface into the body rows and the footer buttons, so a test can assert that the buttons are the footer for the longest payment seed. Add lab seeds in `control-seeds.ts` at the contract maximum: a payment with 10 lines, 120-character titles, 60-character packs and 80-character sellers, every optional field set, and both flags; and a listing with 300 characters of evidence and a 200-character observed title. Add the lab commands `pay tall` and `listing tall` in `scripts/agent-lab/worker.mjs` and `lab-worker.ts`, with a test in `lab-worker.test.ts`. The lead runs the device check on an iPhone SE simulator.

## Item 10: the inert time lives in the pure state (C3-4)

`agent-ui-view.ts` lines 329 to 353 and `AgentAskSurface.tsx` lines 143 to 161. Replace the boolean `inert` with `settleAt: number | null` (a time in ms). `sheetOf(sheet, surface, now)` sets `settleAt = now + SWAP_INERT_MS` on a swap. `sheetLive(sheet, now)` is true when `open` and (`settleAt === null` or `now >= settleAt`). The component passes `Date.now()`, and an effect schedules one render at `settleAt`. Tests with a fixed `now`: live at 300 ms, not live at 299 ms, a second swap moves `settleAt`, a close clears it. Proof: the mutation that drops the timer effect must now fail a test of the pure rule (a card with `settleAt` in the past is live, and the component renders by `sheetLive`). Say in the report which test fails for which mutation.

## Item 11: the banner gets the inert rule (B3-2)

`AgentBrowserLayer.tsx` lines 60 to 71 and `agent-ui-view.ts`. When the banner changes from the free banner to an ask banner, or from one ask key to another, keep its ask buttons inert for `SWAP_INERT_MS`. Reuse the pure rule of item 10 with a key for the banner (`free` or the ask key). Tests: the swap from free to a login ask gives inert buttons at `now`, live at `now + 300`. Probe to copy: reviewer B3's first test in `/private/tmp/claude-501/-Users-abhaygodara-Documents-Projects-RealDose/1f9b3e9d-5c7a-4ac0-9a96-66f9ac2e1fed/scratchpad/B3/b3.test.ts`.

## Item 12: a drag on the Watch area is not a take-over (B3-3, C3-7)

`RunScreen.tsx` line 68 and `AgentLab.tsx` line 125. Replace the `Pressable` spacer with a `GestureDetector` from `react-native-gesture-handler` (already a dependency, 3.2) and `Gesture.Tap().maxDistance(10)` that sends `free_take_over` on end. Keep the `collapsable={false}` and the layout. Keep the disabled state: no gesture when `canTakeOver` is false. Delete the run screen regex guard in `agent-ui-layer.test.ts` (line 80) and keep the layer guard (line 76). Add a guard that the layer imports no gesture handler and no `Pressable`.

## Item 13: close the product sheet for an ask sheet (B3-5)

`ChatScreen.tsx` lines 141 to 144: close the product sheet also when `surfaceOf(state).kind !== 'none'`. Use a selector through `useAgentUiSelector`. Add a pure test if a rule function exists, else say so.

## Item 14: a touch trace for the sheet (A3-4, B3-6)

`agent-ui-trace.ts`. Behind `typeof __DEV__ !== 'undefined' && __DEV__` only: a handler for `onTouchStart` on the sheet content container that logs `agent_ui.sheet_touch` with the card key, `live` and `Date.now()`, and a function that logs `agent_ui.sheet_state` (`open`, `live`, key) on each change. In Release both return `{}` or no handler. Tests in `agent-ui-trace.test.ts` with a mocked `Date.now`, like the existing ones. The Release bundle grep is the lead's job: do not add a string that is not behind the guard.
