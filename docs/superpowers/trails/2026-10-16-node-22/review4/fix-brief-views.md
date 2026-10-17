# Owner fix4-views: the E4 findings W1, W2, N1 to N7

Worktree: `/Users/abhaygodara/Documents/Projects/kyaloon-app/.worktrees/abhay/node-22-fix4-views`, branch `abhay/node-22-fix4-views`, cut from `7a052f2`. Read `.audit/review4/fix-brief-common.md` first, then `.audit/review4/reviewer-E4.md` whole. The round-3 views report `.audit/review3/fix3-views-report.md` says how the current views came to be.

You own: `src/components/agent/agent-ui-view.ts`, `agent-ui-trace.ts`, `AgentAskSurface.tsx`, `AgentBrowserLayer.tsx`, `RunScreen.tsx`, `src/agent/lab/AgentLab.tsx`, and the tests `agent-ui-view.test.ts`, `agent-ui-layer.test.ts`, `agent-ui-trace.test.ts`, `src/ui-guard.test.ts`. Do not edit the model files (`agent-ui-state.ts`, `agent-ui-reduce.ts`, `agent-ui-select.ts`, `agent-ui-store.ts`, `agent-ui-copy.ts`, `agent-ui-model.ts`) or their tests. If an item needs a copy string, add it to `agent-ui-view.ts` and say so in the report. The node test setup cannot render a component, so every rule a test must check lives in a pure function in `agent-ui-view.ts`.

## W1: the total and the flags stay in view on the payment card

`askCardOf` in `agent-ui-view.ts` splits a surface into `body` blocks and `footer` buttons. Add a third part, `pinned`, that sits between the scroll body and the footer and never scrolls. For a payment card, `pinned` holds the total row and every flag. The body keeps the heading, the lines, the fees, the address and the slot. For a listing card, keep the body as it is. In `AgentAskSurface.tsx` render `pinned` in a fixed `View` above the footer, inside the same column as the footer. Call `flashScrollIndicators()` on the scroll view when a card mounts, so a long body shows that it scrolls. Tests: `askCardOf` of the flagged and the tall payment seeds puts the total and all four flags in `pinned` and none in `body`; a listing card has an empty `pinned`. Planted proof: `pinned: []` fails those tests.

## W2: VoiceOver reaches the card

Pass `accessible={false}` on `BottomSheet.Content` in `AgentAskSurface.tsx`. HeroUI forwards it to gorhom. Add a source guard test in `agent-ui-view.test.ts` or `ui-guard.test.ts` that the ask sheet content has `accessible={false}`.

## N1: the keyboard does not cover the footer

When the sheet opens (`sheet.open` turns true), call `Keyboard.dismiss()` from `react-native` in an effect of `AskSheet`. This closes a React Native keyboard, for example the chat composer of another chat. Say in the report that a web page keyboard inside the agent page is not covered, because `Keyboard.dismiss()` does not reach a WKWebView field.

## N2: the banner button row remounts on an ask swap

In `AgentBrowserLayer.tsx`, key the ask button row by `view.key` (`<View key={view.key} ...>`), so a press that started on the old ask cannot land on the new one. Add a source guard test.

## N3: the banner gets the touch trace

In `agent-ui-trace.ts`, give the banner the same Debug touch handler as the sheet (`sheetTouch` with a `where` argument, or a twin `bannerTouch`), put it on the banner `Surface`, and wrap the free button in `pressHandlers('banner', ...)` with a key for the free banner. Tests with a mocked `Date.now`, like the existing ones. In Release, both return nothing.

## N4: a card that opens during the close animation is inert

Add `closedAt: number | null` to `SheetState`. `sheetOf` sets it when the sheet closes. When a new ask opens within `REOPEN_INERT_MS` (1000 ms) of `closedAt`, the card gets `settleAt = now + SWAP_INERT_MS`. Tests with a fixed `now`: a card that opens 60 ms after the close is not live at 60 ms and live at 360 ms. A card that opens 1500 ms after the close is live at once. Planted proof: drop the `closedAt` rule, the first test fails.

## N5: the layer guard sees `WatchTarget`

Add `WatchTarget` to the forbidden list of the layer guard in `agent-ui-layer.test.ts`. Planted proof: an import of `WatchTarget` in the layer fails the guard.

## N6: a long press on the Watch area is still a tap

Set `.maxDuration(60_000)` on the Watch tap in `RunScreen.tsx`, so a slow press still takes over, as the old `Pressable` did. The distance rule stays at 10 pt.

## N7: the footer keeps a disabled choice

Add one `askCardOf` test with a pending mode call. Assert every footer label with its `disabled` flag. Planted proof: a footer that drops a disabled choice fails it.

## Report

Write `.audit/review4/fix4-views-report.md` in your worktree (do not commit it). One row per item with the test name, the planted proof and the mutation. Gates as in the common brief. Say which items the device must still check (the lead runs the device).
