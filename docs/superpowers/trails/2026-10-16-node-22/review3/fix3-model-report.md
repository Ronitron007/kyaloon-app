# Owner fix3-model: report

Branch `abhay/node-22-fix3-model` from `03bd06f`, not pushed.

## Commits

- `cbc278d` test(agent-ui): give the C6 property a 30 s timeout
- `dcef236` test(agent-ui): add a property for the cap of a waiting Start
- `68b9e72` test(agent-ui): cover a Start that waits during a free or a stopped hold
- `324c513` fix(agent-ui): keep one holder of the page, and end a stopped hold only on Close
- `631fc01` fix(agent-ui): keep the page on a late user reply when the chat of the ask is not watched
- `ab4420a` refactor(agent-ui): keep the Start request only in the phase that sends it
- `355e224` refactor(agent-ui): make the model names and types say what the code does
- `676f037` fix(agent-ui): send each start at once, and skip a Start that is no longer waiting for the Worker

## Items

Item 3 tests are in `agent-ui-store.test.ts`, the rest in `agent-ui-model.test.ts`.

| # | Status | Tests | Failing first, then the planted mutation |
|---|---|---|---|
| 1 | Fixed | T6, T5, C3 probe, a choice-guard test, a take-over-reply test, properties P1 and R53 | Old code: T6 got `resolve taken_over`, the guard test `[take_over]`, the reply test `paying`, T5 `[resume, answer]`. R53 failed on 12 of 12 seeds, P1 on 8 of 12. The C3 probe passed (it pins the kept rule). `withHold(rest, null)` for every user mode: T5 and R53 fail. Each other rule reverted alone fails its own test. |
| 2 | Fixed | "a user reply for an aborted I will pay keeps the page with Close..." | Late order: `[resume]`, hold `null`, `hidden`. Old rule planted: fails. |
| 3 | Fixed | "two Starts... call start() at once", "the store reads the phase..." | Old store: `start chat-b` came after `cancel chat-b`. Await every start: test 1 fails. No phase check: test 2 fails. |
| 4 | Added | "a waiting Start sends the cap of the latest snapshot..." | Revert of `ae938cb`: fails on 10 of 10 seeds. Shrunk: sent 200 paise, expected 100. |
| 5 | Added | "a Start tapped during a free hold..." and "...stopped hold..." | `start_holds_ask_only`: both fail, `tapped` got `[resume]`. |
| 6 | Done | C6 property | A planted 1 ms cap timed out. |
| 7 | Done | Typecheck | `phase.request` on a waiting phase: TS2339. |
| 8 | Done | Typecheck and the suite | `=== 'unknown'`: no input tells the forms apart. `BANNER_COPY`: a missing key gives TS2339, `free: 1` gives TS2322. |

## Decisions the verdict did not make

1. Row A2 checks `modeCall === null` only. "No ask is held" follows from "a hold that no ask owns", and P1 checks it.
2. `answered` ends only a free hold. A held ask ends with its removal. Under P1 this equals the brief.
3. A stopped hold can still move to an ask (row A2, a take-over reply). R53 counts that as kept, and allows a native mode out of `user` and the known M3 gap.
4. A start no longer blocks the batch, so the phase check is defense in depth. Its test sends the Cancel from inside `start()`.
5. The old test "an abort removes the ask..." now uses a watched chat (item 2).
6. Item 7 folds `withoutClosedStarts` into `startsSent`, so the dead `null` branch is gone. `startTapped` uses only `canStart`.
7. `agent-ui-view.test.ts` (views owner) imports `openAskOf`. The barrel keeps `askOrAnswerOf as openAskOf` for it.

## Open

- The views owner switches `agent-ui-view.test.ts` to `askOrAnswerOf`. Then the lead drops the alias.
- The spec rows A2, A10, M5, N22-R52 and N22-R53 need the new rules (lead, item 15).

## Gates

Typecheck exit 0. Subset 603 pass. Seed 265: 278 pass. Seed 3: 278 pass. Comment lint: no output. `npm test`: 2363 pass, 77 files.
