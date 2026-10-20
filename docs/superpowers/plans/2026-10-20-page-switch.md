# Plan: the chat and page switch

Spec: `docs/superpowers/specs/2026-10-20-page-switch-design.md` (the contract, PS-D1 to PS-D12). Base: branch `abhay/agent-page-switch` at `28289a3`, on PR #34, on PR #33 (control circle).

Rules for every task:

- Write the failing test first. Run it and see it fail for the right reason. Then write the code.
- Run `npm test`, `npm run typecheck` and `npm run lint:comments:ts` before each commit. All three must pass.
- One commit per task. Never use `--no-verify`. Check the branch before each commit.
- No code comments. No edit of `src/agent/contracts/` or `ios/`. HeroUI Native and theme classes only. No `style={{` in a file on the ui-guard `MIGRATED` list.
- Keep safety invariants 1 to 6 and 8 to 19, and N22-R25, N22-D9, N22-D8, N22-D5.
- A deviation from the spec goes into the reconciliation section of the spec as a PS-R row. Task 6 writes the rows. Each task lists the rows it creates.

## The data shape

```ts
export interface DockState {
  readonly panel: { readonly key: DockKey; readonly openedAt: number } | null
  readonly closedAt: number | null
  readonly tucked: DockKey | null
  readonly minimised: AskKey | null
}

export type UiAction = ExistingUiAction
  | { readonly type: 'page_tucked' }
  | { readonly type: 'page_shown'; readonly chatId: string }
  | { readonly type: 'ask_minimised'; readonly key: AskKey }
  | { readonly type: 'ask_restored'; readonly key: AskKey }

export type AgentUiEffect = ExistingEffect | { readonly type: 'back_to_chat' }
```

- The tuck key is the key of the hold with no resume in flight: `holdKeyOf(state)`. So a tucked hold stays tucked while its own automatic resume runs, and a refused resume does not show the page over the chat.
- `tuckHolds(state, key)`: the hold has that key, and its chat has a live task (`state.agent === 'running'` and a watched status, as `pageKept` reads it).
- `minimiseHolds(state, key)`: the ask exists, is in phase `asking`, and its chat has a watched status.
- `dockKept` drops a tuck or a minimise that no longer holds, then closes a panel whose key is not `dockKeyOf`.
- `presentationOf` is `hidden` while the tuck holds. `dockOf` is `none` while the tuck holds, also during a resume.
- `surfaceOf` hides a minimised ask only while it has a place: the dock shows, or the chat route shows the return bar for its live chat. Else the sheet shows it. This keeps safety invariant 7 by construction.
- `canFreeTakeOver` is off while an ask is minimised (N22-D52).
- `route_focused` on a new route clears the tuck, because a run route shows the page.

## Task 1: the switch state and the four rows

Files: `agent-ui-state.ts`, `agent-ui-select.ts`, `agent-ui-reduce.ts`, `agent-ui-model.ts`, `agent-ui-store.ts`, `AgentUiProvider.tsx`, `AgentLab.tsx`, `agent-ui-model.test.ts`, `agent-ui-store.test.ts`, `agent-ui-dock.test.ts` (shape only).

1. Tests first, in a new describe block "PS: the page switch state":
   - `page_tucked` in a free hold, a held login and paying: `tucked` is the dock key, the panel closes, the native mode stays user, no mode effect, no answer. On the run route the effect is `back_to_chat`. On the chat route there is no effect.
   - `page_tucked` in Watch, with no hold, and in a stopped hold whose task ended, gives back the same state.
   - A tucked hold: `presentationOf` is hidden, `dockOf` is none, the frame is not modal.
   - `page_shown` clears the tuck and emits `open_run` from the chat route, and does nothing for a chat with no live task.
   - `route_focused` on a run route clears the tuck.
   - `ask_minimised` on the surface ask: `minimised` set, the sheet hides, no answer. From the chat route it emits `open_run` for the ask chat. On a tucked hold it clears the tuck and emits nothing. It does nothing for an ask that is not on the surface, and for an ask whose chat has no live task.
   - `ask_restored` clears `minimised` for its key only.
   - `dockKept`: the tuck goes when the hold ends, when the hold changes to another ask, and when the task ends. It stays while the automatic resume of the tucked login runs, and after a refused resume. The minimise goes when the ask is answered or aborted, when it leaves `asking`, and when its task ends.
   - A minimised ask turns off the free take-over and the Watch target.
   - Properties over `arbScript` with four new commands: no switch event emits an answer or a mode effect, removes an ask, changes an ask phase, or changes the control. After every event, a tuck and a minimise each hold. A tucked hold never shows a frame.
   - Store: `back_to_chat` calls `deps.backToChat`, and `page_shown` calls `deps.openRun`. The chore hand-back of a tucked login returns the page after the settle, and a refused automatic resume keeps the page tucked.
2. Code: the state, the rows, `dockKept`, the selectors above, the `back_to_chat` runner and the `backToChat` dependency. The provider passes `backToChat`. The lab maps `openRun` to `route_focused` and `backToChat` to `route_blurred`, each in a microtask.
3. Check: `FC_SEED=1..5 npx vitest run src/components/agent/agent-ui-model.test.ts`, then the three gates.
4. Commit: `feat(agent-ui): the model tucks the page and minimises an ask`.

PS-R rows: the tuck survives its own resume, the tuck needs a live task, `back_to_chat` only from a run route, `route_focused` clears the tuck, a minimise needs a place and falls back to the sheet, `open_run` only when the page would not show, a minimised ask blocks the free take-over.

## Task 2: the return bar

Files: `agent-ui-select.ts`, `agent-ui-dock.ts`, `agent-ui-copy.ts`, `agent-ui-trace.ts`, `PageReturnBar.tsx`, `ChatScreen.tsx`, `AgentLab.tsx`, `agent-ui-model.test.ts`, `agent-ui-dock.test.ts`, `agent-ui-copy.test.ts`, `src/ui-guard.test.ts`.

1. Tests first:
   - `returnOf` gives `wait`: `minimised` (with the ask key) over `asking` over `held` (a tucked hold) over `agent`. It is null on the run route, after the end, and while the dock shows.
   - `returnViewOf`: the line for each wait (`STATUS_COPY`, "You hold the page.", "The agent needs you."), the marks, one button "Show the page", and a second button "Answer" only for a minimised ask.
   - The bar swap: a new bar slot or a change of its wait keeps every bar button off at 299 ms and on at 300 ms.
   - Property: every open ask in front of the queue is visible as the sheet, as the dock label or as the return bar (safety invariant 7). A tucked hold on the chat route always has the bar.
   - Copy: `PAGE_SWITCH_COPY` holds the six strings of the spec, and each sentence has one source.
   - Source: the bar dispatches `page_shown` and `ask_restored`, takes no `onOpen`, and keys its row by its slot.
2. Code: `ReturnTarget.wait`, `returnViewOf(target, swap, now)`, `returnSwapOf`, `returnWakeIn`, `PAGE_SWITCH_COPY`. `PageReturnBar` keeps the frame, shows the mark and the lines, and renders the buttons. `ChatScreen` and the lab drop `onOpen`.
3. Check: the three gates.
4. Commit: `feat(agent-ui): the return bar leads back to a held page and a minimised ask`.

PS-R rows: the bar becomes a frame with buttons, the bar slot is inert after it appears, `RETURN_COPY.needs_you` moves to `PAGE_SWITCH_COPY.needs_you`, `needsYou` becomes `wait`.

## Task 3: the dock

Files: `agent-ui-select.ts`, `agent-ui-dock.ts`, `AgentDock.tsx`, `agent-ui-trace.ts`, `agent-ui-dock.test.ts`, `agent-ui-model.test.ts`.

1. Tests first:
   - The panel has "Back to chat" in Watch, a free hold, a held ask and paying. In a hold it sends `page_tucked`. A stopped hold of an ended task has no Back to chat.
   - A minimised ask: the mark is "?", the label shows the ask title and "Show the question", and no answer button. The paying label stays the paying label.
   - The panel holds "Show the question" while an ask is minimised.
   - "I will pay" never shows in the dock, also with a minimised payment review.
   - A new restore label slot is off at 299 ms and on at 300 ms.
   - `uiActionOf` maps `restore` to `ask_restored` and `tuck` to `page_tucked`.
   - The C6 dock property covers the new buttons.
2. Code: `Dock.waiting`, `Dock.canTuck`, the `restore` and `tuck` dock actions, the label and panel rules, the mark.
3. Check: the three gates.
4. Commit: `feat(agent-ui): the dock carries Back to chat and a minimised ask`.

PS-R rows: the minimised ask wins the label except while paying, the panel holds Show the question.

## Task 4: the ask sheet

Files: `agent-ui-select.ts`, `agent-ui-view.ts`, `AgentAskSurface.tsx`, `agent-ui-view.test.ts`, `src/ui-guard.test.ts`.

1. Tests first:
   - `askCardOf` offers "See the page" when the surface ask can minimise, and not for an ask with no place.
   - A sheet that reopens on the card it last showed is off at 299 ms and on at 300 ms.
   - Source: the sheet button sends `ask_minimised` with the card key, sits above the scroll body, and is off while the card is not live.
2. Code: `Surface.canMinimise`, `AskCardView.minimise`, the reopen rule in `sheetOf`, the button.
3. Check: the three gates.
4. Commit: `feat(agent-ui): the ask sheet can show the page`.

PS-R rows: the reopen rule, the place of the button.

## Task 5: the lab

Files: `AgentLab.tsx`, `src/ui-guard.test.ts`.

1. Tests first: source checks that the lab store maps `openRun` to `route_focused` and `backToChat` to `route_blurred`, and that the lab panel renders the bar with no `onOpen`.
2. Code: only what task 1 and task 2 did not already cover.
3. Check: the three gates.
4. Commit: `test(agent-lab): pin the lab routing of the page switch`.

## Task 6: the spec amendments

Files: `docs/superpowers/specs/2026-10-16-node-22-hitl-ui-design.md`, `docs/superpowers/specs/2026-10-18-control-circle-design.md`, `docs/superpowers/specs/2026-10-20-page-switch-design.md`.

1. Amend safety invariant 7, N22-D34 and N22-R35 with the text of the spec. Mark CC-D9 done.
2. Fill the reconciliation section with the PS-R rows, the test counts and the device checks.
3. Commit: `docs(page-switch): amend the node 22 rows and record the build`.

## Task 7: the review

1. One independent Opus review subagent at high effort on `28289a3..HEAD`.
2. Fix every real finding with a test first. Record each as a PS-R row.
3. Commit each fix on its own.

## Device checks after the build

- Chat to page and back in Watch.
- In a login hold: Back to chat, then the bar, then the page. Also a login that clears while the page is tucked.
- While paying: Back to chat, then the bar. The UPI fallback in the label.
- A minimised payment review: See the page, the "?" circle, Show the question, then Back to chat and Answer from the bar.
- A task in another chat: the bar and the sheet "Open chat".
