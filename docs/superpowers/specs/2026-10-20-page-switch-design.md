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

Tests that changed meaning, in the open:

- The dock shape tests carry `tucked` and `minimised`.
- The `returnOf` tests read `wait` in place of `needsYou`. The return bar view test reads the buttons.
- The held login, paying and "one panel slot" tests list Back to chat last. The paying floor test checks the payment buttons at every spot, and names the one place where Back to chat can leave the box (PS-R13).
- The bar source checks read `page_shown` and `ask_restored` in place of `onOpen`.
- `arbScript` has four more commands: `page_tucked`, `page_shown`, `ask_minimised` and `ask_restored`. `USER_ACTIONS` names them. The switch properties also start from a free hold, a held login and paying.

Test count: 2622 tests in 83 files before, 2655 tests in 83 files after task 4.
