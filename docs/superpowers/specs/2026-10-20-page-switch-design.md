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

Empty at the start. The build records each accepted deviation here as PS-R1 onward.
