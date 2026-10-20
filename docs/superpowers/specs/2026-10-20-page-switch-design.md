# Page switch: chat and page at any time (design, 2026-10-20)

Base: branch `abhay/agent-page-switch`, on PR #34 (`abhay/blinkit-list-tap-buys`), on PR #33 (control circle).

## Owner direction

The owner wrote on 2026-10-20 (verbatim):

```text
there should be an option in the chat window to access the agent browser window
where the task is going on and user should be able to go back to chat and the
browser window where the shopping is happening seemlessly
```

## Problem

Today the switch works only in part:

| Where the user is | What the user can do today |
|---|---|
| Chat, the agent works | The return bar above the composer opens the page (CC-D7). |
| Page, the agent works (Watch) | Circle, then panel, then "Back to chat". |
| Page, the user holds it (free hold, held ask, paying) | No way back to chat. `presentationOf` shows the take-over frame on every route (N22-R35). The panel has no "Back to chat" (CC-D2). |
| Chat, an ask waits | The ask sheet covers the chat and the return bar. The sheet has no dismiss path (N22-D34). |

On 2026-10-19 the owner reached the payment review sheet. Nobody answered it, and the task closed about 77 minutes later. Afterwards no control led back to the page.

## Decisions

| ID | Decision |
|---|---|
| PS-D1 | While a task is live (its status is not final), the user can switch between the chat and the page at any time. This holds in every state: the agent works, an ask waits, the user holds the page, the user pays. |
| PS-D2 | The panel has "Back to chat" in every presentation: Watch, free hold, held ask and paying. |
| PS-D3 | In a hold, "Back to chat" tucks the page. The page hides, and the chat shows. The native mode stays user, so the agent keeps waiting. The hold and its ask stay open. New UI action `page_tucked`. New state `tucked: DockKey | null`. |
| PS-D4 | `presentationOf` returns `hidden` while `tucked` equals the current dock key. `dockKept` clears `tucked` when the dock key changes (the hold ends, a resume starts, the ask changes). |
| PS-D5 | The return bar shows whenever a live task exists and the page is hidden. That includes a tucked hold and a waiting ask. Lines: the agent works = `STATUS_COPY[status]`; a tucked hold = "You hold the page."; an ask waits = "The agent needs you.". A tap sends `page_shown`, which clears `tucked`, and opens the run route. |
| PS-D6 | The ask sheet gets a secondary button "See the page". It minimises the ask: the sheet hides and the page shows. New UI actions `ask_minimised` and `ask_restored`, and new state `minimised: AskKey | null`. A minimise never answers and never removes the ask. |
| PS-D7 | A minimised ask shows in the dock: the circle shows "?", and the label shows the ask title and the button "Show the question". That button sends `ask_restored`, and the sheet shows again. |
| PS-D8 | In chat, a minimised ask shows in the return bar: "The agent needs you." with two buttons, "Show the page" (`page_shown`) and "Answer" (`ask_restored`). |
| PS-D9 | "I will pay" stays on the payment review sheet only (N22-R25). The dock and the return bar never carry an answer of an ask that waits on its sheet. |
| PS-D10 | The hand-back rules do not change. The chore watch keeps running while the page is tucked. If the user finished the login before "Back to chat", the page returns to the agent after the settle. If the login wall is still there, nothing returns. |
| PS-D11 | A new slot, a swap of the bar buttons, a minimise and a restore keep their buttons off for 300 ms, like every other swap (N22-R56, N22-R73, CC-R16). |
| PS-D12 | A final task shows no return bar, as today. A minimised or tucked state of a task that ends is cleared by `dockKept`. |

## Invariants this design changes

- Safety invariant 7 changes to: "A dismissal, a minimise or a tuck never answers and never rejects. An open ask stays visible until a button answers it: as the sheet, as the dock label on the page, or as the return bar in chat."
- N22-D34 changes to: "The ask surface shows one ask at a time, in arrival order. The sheet has no dismiss path. 'See the page' minimises it into the dock and the return bar, and it never answers."
- N22-R35 gains: "A tucked hold shows no frame on the chat route. The return bar leads back."
- CC-D9 (the sheet minimise as a follow-up) is done by PS-D6 to PS-D8.

Invariants 1 to 6 and 8 to 19 do not change. Invariant 11 holds: the page switch reads no page content. Invariant 18 holds: a tuck changes no native mode.

## State and events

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
```

| Event | Guard | Result |
|---|---|---|
| `page_tucked` | a hold or a held ask shows, the dock key is not null | `tucked: dockKeyOf(state)`, panel closed, effect `back_to_chat` |
| `page_shown` | a live task in `chatId` | `tucked: null`, effect `open_run` for `chatId` |
| `ask_minimised` | the ask is open and in phase `asking` | `minimised: key`, effect `open_run` for the chat of the ask |
| `ask_restored` | `minimised === key` | `minimised: null` |

`dockKept` drops `tucked` when it differs from the current dock key, and drops `minimised` when that ask is gone or not in phase `asking`.

## Test plan

| Test | Defect it catches |
|---|---|
| property: `page_tucked`, `page_shown`, `ask_minimised` and `ask_restored` emit no `answer` and remove no ask | a switch that answers or drops an ask |
| a tucked hold gives `presentationOf` = hidden on the chat route, and the native mode stays user | a tuck that hands the page back to the agent |
| the panel has "Back to chat" in Watch, a free hold, a held ask and paying | a presentation with no way back to chat |
| the return bar shows for a tucked hold, a waiting ask and a minimised ask, with the right line | a live task with no way back to the page |
| a minimised ask shows "?" on the circle and "Show the question" in the label, and no answer button | an answer outside the sheet |
| "I will pay" never shows outside the payment review sheet | invariant N22-R25 broken by the minimise |
| `dockKept` clears `tucked` and `minimised` when the hold ends, the ask goes or the task ends | a stale tuck that hides the next hold |
| the chore hand-back still returns the page after a cleared login while the page is tucked | a tuck that blocks the automatic return |
| the bar and the label buttons are off at 299 ms and on at 300 ms after a swap | a double tap that lands on the next button |

## Copy

| Key | Text |
|---|---|
| `PAGE_SWITCH_COPY.back` | Back to chat |
| `PAGE_SWITCH_COPY.held` | You hold the page. |
| `PAGE_SWITCH_COPY.needs_you` | The agent needs you. |
| `PAGE_SWITCH_COPY.answer` | Answer |
| `PAGE_SWITCH_COPY.see_page` | See the page |
| `PAGE_SWITCH_COPY.show_question` | Show the question |

Reuse `RETURN_COPY.open` ("Show the page") and `STATUS_COPY`.

## Implementation reconciliation

Built on 2026-10-20 on `abhay/agent-page-switch`, from the plan `docs/superpowers/plans/2026-10-20-page-switch.md`. Each row is a deviation from the shape above, or a detail that the shape leaves out. No row changes safety invariants 1 to 6 or 8 to 19, or the payment rules N22-R25, N22-D9, N22-D8 and N22-D5. No Swift change.

| ID | Change | Why |
|---|---|---|
| PS-R1 | The tuck key is the key of the hold with no resume in flight (`holdKeyOf`). A tucked hold stays tucked while its own resume runs, and after a refused resume. PS-D4 listed "a resume starts" as a reason to clear the tuck. The dock of a tucked hold stays hidden during that resume too, and the return bar says "You hold the page.". | The automatic hand-back runs while the page is tucked (PS-D10). A refused automatic resume (a touch or a keyboard at the native quiet check) showed the login page over the chat. The tuck still ends when the resume succeeds, because the hold ends. |
| PS-R2 | A tuck needs a live task: the agent runs and the hold chat has a watched status, the rule of `pageKept`. `dockKept` drops a tuck whose task ended, also when the hold key stays the same (a free hold that turns stopped). The panel of a stopped hold whose task ended has no Back to chat, only Close. | With no live task the return bar does not show (PS-D12). A tucked page would have no way back, and the native mode would stay user. |
| PS-R3 | `page_tucked` sends `back_to_chat` only from a run route. On the chat route (a hold that started from the sheet in chat) the tuck only hides the frame. `page_shown` sends `open_run` only from the chat route. | Else the effect pops the chat route itself, or pushes a second run route. |
| PS-R4 | A run route that comes into focus clears the tuck (`route_focused` with a new route). The run route that sent Back to chat keeps the tuck until its blur. | The Start card "Show the page" opens a run route with no `page_shown`. A tucked hold on a run route showed a blank screen with no dock. |
| PS-R5 | The model hides a minimised ask only while it has a place: the dock shows, or the route is chat, where the return bar carries it. Else the sheet shows it (`surfaceOf`). `canMinimise` offers See the page only when a place exists after the minimise: the ask chat has a watched status, and the page shows or the route is chat. `dockKept` also drops a minimise whose task ended (PS-D12). | Safety invariant 7 by construction. A property over random sequences checks that the ask in front of the queue is on the sheet, in the dock or in the return bar after every event. |
| PS-R6 | `ask_minimised` takes only the ask on the sheet, not any asking ask. It clears a tuck, so a minimise over a tucked hold shows the held page with no navigation. It sends `open_run` for the ask chat only when the page would not show. | One ask at a time (N22-D34). The page of a hold is the place of the ask. |
| PS-R7 | A minimised ask turns off the free take-over and the Watch target (`canFreeTakeOver`), as candidate A said. N22-D52 now says so. | N22-D52 needs an empty ask surface, and a minimised ask still waits. |
| PS-R8 | `ReturnTarget.needsYou` becomes `wait`: `agent`, `held`, `asking`, or `minimised` with its ask key. The order is minimised, asking, held, agent. A held ask that is not tucked shows no bar, because its dock shows. | One field per fact. The bar needs the key of the ask for Answer. |
| PS-R9 | The return bar is a frame with the mark, the lines and a row of buttons, in place of one full-width button. The bar takes no `onOpen`. Its buttons send `page_shown` and `ask_restored` to the model, and the store runs `open_run`. The lab store maps `openRun` to `route_focused` and `backToChat` to `route_blurred`, each in a microtask. | Two buttons need two targets (PS-D8). The model owns the tuck that `page_shown` clears. |
| PS-R10 | The bar buttons are off for 300 ms also when the bar appears after none, as the dock label (CC-R3). The bar slot is the chat, the wait kind and the key of a minimised ask. | One inert rule with no exception (PS-D11). |
| PS-R11 | `RETURN_COPY.needs_you` moves to `PAGE_SWITCH_COPY.needs_you`. `RUN_COPY.back` and `PAGE_SWITCH_COPY.back` share one constant. Show the page is secondary and Answer is primary. | One source per sentence (CC-R19). |
| PS-R12 | The minimised ask wins the dock label over every label but the paying label, which keeps "Pay on the page." and the UPI fallback. The panel holds Show the question first, then the other buttons. | N22-D9. Paying and a minimised ask cannot meet: a minimise needs the ask on the sheet, and paying hides the sheet. So the paying rule only guards. |
| PS-R13 | Back to chat comes last in each hold panel, after Keep control. The paying panel floor is now 320 pt. On 375 by 667 with a 336 pt keyboard the full span is 287 pt, so Back to chat can leave the box there. The three payment buttons and the UPI fallback still fit at every tested spot. | The footer keeps one shape across the hand-back steps (CC-R15). The 336 pt keyboard on a 667 pt phone needs a device check. |
| PS-R14 | A sheet that reopens on the card it last showed stays off for 300 ms (`sheetOf`), also long after the close. N22-R73 now says so. | It covers Show the question, Answer, and a payment review that comes back after Give control back. |
| PS-R15 | See the page is a small outline button above the card body, at the right, not in the footer. | It never answers, so it stays away from the answer buttons and from End task. |
| PS-R16 | Plan task 5 (the lab) folded into tasks 1 and 2: the lab store routing came with the `backToChat` dependency, and its source checks came with the bar change. | No separate lab change was left. |
| PS-R17 | The ask queue follows the hold as it is with no tuck (`queueHeld`). A held ask or a payment keeps every other ask off the sheet, also while the page is tucked. The bar then names the tucked hold ("You hold the page."), and the new ask waits in the queue, as it waited behind the frame. `returnOf` reads `asking` only when the sheet shows the ask. | Review F1: a tuck let an ask that waited behind a held login or a payment onto the sheet in chat, with End task live in the middle of a payment (N22-D34). |
| PS-R18 | A minimise holds only while no held ask keeps the queue. PS-R12 stands: with PS-R17 and this rule, paying and a minimised ask cannot meet. | Review F2 and F3: a minimise made while a held login resumed outlived a refused resume. The minimised ask took the dock label from the login, and Show the question did nothing. |
| PS-R19 | A tucked hold counts as a place for a minimised ask, so the sheet stays down between Back to chat and the blur of the run route. The visibility property checks the bar of that state after the blur. | Review F4: the sheet slid up over the closing run screen and down again. |
| PS-R20 | `DockState.shownAt`: a `page_shown` within 300 ms of one that opened the run route opens nothing. A later tap opens the route again. | Review F5: a double tap on Show the page could push two run routes before the first came into focus. A time window, not a flag, so a lost navigation cannot hide the page for good. |
| PS-R21 | A new property: while an ask is held or paying and no resume runs, no other ask is on the sheet, tucked or not. The visibility property takes "queued" from the asks, not from the tucked presentation. | Review F6: the old visibility property passed F1. |
| PS-R22 | `returnSwapOf` and `returnWakeIn` are gone. The bar calls `swapOf` and `wakeIn`. Accepted, no change: VoiceOver reads See the page before the card title, because the button sits above the body (PS-R15). | Review F7. The reading order needs a device check. |
| PS-R23 | The return bar puts its buttons in a second row under the line when it has two buttons (a minimised ask: Show the page and Answer). With one button the bar keeps one row. | Lab run 1, 2026-10-20: in one row, the two buttons took the width, and "The agent needs you." showed one letter per line. A guard test checks the layout and fails on the old code. |

Tests that changed meaning, in the open:

- The dock shape tests carry `tucked` and `minimised`.
- The `returnOf` tests read `wait` in place of `needsYou`. The return bar view test reads the buttons.
- The held login, paying and "one panel slot" tests list Back to chat last. The paying floor test checks the payment buttons at every spot, and names the one place where Back to chat can leave the box (PS-R13).
- The bar source checks read `page_shown` and `ask_restored` in place of `onOpen`.
- The `page_shown` test reads the effects of a running chat, because `page_shown` now stores `shownAt` (PS-R20).
- `arbScript` has four more commands: `page_tucked`, `page_shown`, `ask_minimised` and `ask_restored`. `USER_ACTIONS` names them. The switch properties also start from a free hold, a held login and paying.

Test count: 2622 tests in 83 files before, 2660 tests in 83 files at the head.

An independent Opus review at high effort ran on `28289a3..451a803`. It found no blocker, three major findings (F1 to F3), two minor findings (F4, F5), one test gap (F6) and one nit (F7). PS-R17 to PS-R22 fix all of them. Each fix has a test that failed before it. The reviewer probes P1 to P4 behave as the rows say after the fixes. The iOS bundle builds with `npx expo export --platform ios`.

Lab run 1 ran on the iPhone 17e simulator on 2026-10-20, with the lab Worker and `task https://example.com/`. The screenshots are in `docs/superpowers/trails/2026-10-20-page-switch/lab/`.

- Check 1 passed. Back to chat in the Watch panel, the bar "The agent works in the store.", then Show the page. The free hold also passed: Back to chat, "You hold the page.", Show the page.
- Check 2 passed in part. A held login: Back to chat, the bar "You hold the page.", Show the page, then Resume sent `resolved`. A login that clears while tucked did not run, because the lab has no login page signal.
- Check 4 ran with a login ask, not a payment review. See the page, the "?" circle with Show the question, Back to chat, then Answer in the bar. It found the bar fault of PS-R23. The fix passed the same steps. The panel shows Take over turned off, as PS-R7 says.
- Checks 3 and 5, and check 4 with a payment review, did not run. The lab Worker has no payment command, and the lab has one chat.

Correction to run 1: the lab Worker has a payment command. `pay` issues `stop_at_payment` since commit `9a6cf50`. Run 1 did not use it. The lab had one chat.

Lab run 2 ran on 2026-10-20 on branch `abhay/page-switch-lab-checks`, with the lab Worker, `task https://duckduckgo.com/` and `pay`. The screenshots are 15 to 31 in the same folder.

- The lab change: the node 22 panel has a Chat button. "Chat: other chat" makes a second lab chat active (`LAB_OTHER_CHAT_ID`). The return bar and the ask sheet then read the task as in another chat. Open chat makes the task chat active again, as `switchConversation` does in the app.
- The UPI fallback needs no Worker variant. `StopAtPaymentInput` has no payment method field, and the app adds `UPI_FALLBACK` to every paying label (`agent-ui-dock.ts`, `agent-ui-view.ts`).
- The run moved from the shared iPhone 17e to a new iPhone 17e simulator (iOS 27.0) with a copy of the same app build. On the shared device, two presses came that this run did not send: "I will pay" at 12:30:26 and "I paid" at 12:31:01. All presses on the new device match the taps of this run.
- Check 3 passed on the 17e. The paying panel keeps the UPI fallback and lists Back to chat last (20, 21). Back to chat tucks the page, and the bar says "You hold the page." with Show the page (22). Show the page opens the page again with the same paying label (23).
- Check 3 on a small phone passed in part. On an iPhone SE (3rd generation), 375 by 667, the paying label and the paying panel fit with no keyboard. The panel body scrolls, and I paid, I did not pay, Give control back and Back to chat show (30, 31). The page keyboard did not show: the simulator control connects a hardware keyboard, so iOS shows no software keyboard.
- Check 4 passed with a payment review on the 17e. See the page (15), the "?" circle with the label "Ready to pay." and Show the question (16), the panel with Show the question, Take over turned off and Back to chat (17), the bar "The agent needs you." with Show the page and Answer (18), then Answer shows the review sheet again (19). The sheet buttons turned on 318 ms after Answer opened the sheet, and 305 ms after Show the question opened it.
- Check 5 passed on the 17e with "Chat: other chat". The bar adds "The task is in another chat." for a tucked paying hold (24), in Watch (25) and for a minimised ask (28). A login ask shows "Another chat needs you." and Open chat on the sheet (26). See the page minimises it (27). After Answer, Open chat makes the task chat active, and the sheet drops the other-chat line and Open chat (29).

Device checks that stay open (numbers from the list below): 2 (a login that clears while tucked), 3 (the paying panel with the page keyboard up on a small phone, PS-R13) and 6.

Device checks that stay open:

1. Chat to page and back in Watch: the return bar, Show the page, then Back to chat in the panel.
2. In a login hold: Back to chat, the bar line "You hold the page.", Show the page. Then a login that clears while the page is tucked: the page goes back to the agent after the settle, and the bar returns to the agent status.
3. While paying: Back to chat, the bar, Show the page. The paying label keeps the UPI fallback. The paying panel with the page keyboard up on a small phone (PS-R13).
4. A minimised payment review: See the page, the "?" circle, the label "Ready to pay." with Show the question. Then Back to chat, and Answer in the bar. The review sheet buttons stay off for 300 ms after each restore.
5. From another chat: the bar line "The task is in another chat.", See the page on an ask of another chat, and the sheet "Open chat".
6. VoiceOver: the bar buttons, the order of See the page and the card title, and no modal root over the chat while the page is tucked.
