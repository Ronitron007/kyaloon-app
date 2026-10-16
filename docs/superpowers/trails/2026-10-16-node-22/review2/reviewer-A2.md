# Reviewer A2: safety and the contract after the fixes

Head: `a3efaf2`. Scope: the fix round `9099b72..a3efaf2` in `agent-ui-state.ts`, `agent-ui-reduce.ts`, `agent-ui-select.ts`, `agent-ui-frame.ts`, the barrel `agent-ui-model.ts`, `agent-ui-store.ts`, `consent-notice.ts`, `fake-native.ts` (`echoOrder`) and the Swift mode replies (`AgentBrowserController.modeReply`, `AgentBrowserModule.swift`).

Method. I read each file whole, the spec rows A, M, E, F, S and N22-R23 to N22-R40, and the node 21 client paths that the store uses (`askControl`, `halt`, `shutdown`, `stop`, `start`, `cancelStart`). The repo suite is green: 337 tests in `src/components/agent` and `src/agent/client/testing`, and `tsc --noEmit` is clean. I wrote scratch tests outside the repo in `scratchpad/n22r2/` (`model.test.ts`, `store.test.ts`, run with a config whose root is the repo). All 11 scratch tests pass, and each one asserts the behavior that a finding describes. "Confirmed by a scratch test" below means such a test.

## Status of the act-on items that F1 and F2 owned

| Item | Status | Evidence |
|---|---|---|
| 1 (A1, C1) consent write | FIXED | `consentAgreed` emits only `save_consent` (`agent-ui-reduce.ts:349-356`). Only `consentSaved(ok: true)` sets the grant and moves wait `consent` to wait `mode` (`:358-363`). The store sends `consent_saved` from `saveConsent` (`agent-ui-store.ts:102-110`). `consentStoreOf().save` throws on a null key (`consent-notice.ts:153`). Store test "a failed grant write ... sends no task_start" and model tests at `agent-ui-model.test.ts:1012`, `:1025` hold the rule. Spec rule 7 and invariant 8 now agree. |
| 2 (B1) starred choice moves | FIXED in the model | `choicesOf` keeps every starred choice in its slot (`agent-ui-state.ts:308-322`). `canChoose` is the one tap rule (`:329-331`). Surface and banner carry `pending` and `enabled`. Store test "a second tap on the first slot while I will pay waits" runs in both echo orders. The inert closing card is F3 work. |
| 3 (A2) echo read as a touch | FIXED | Swift `modeReply` reads `mode.mode` in the same `main.sync` block as the set, and replies `no_view` from that block (`AgentBrowserController.swift:73-87`, `AgentBrowserModule.swift:36-39`). `newerAction` keeps only an event against `CALL_TARGET` (`agent-ui-reduce.ts:176-180`). Model test `:563` and store test "I cannot do this during the Take over call" pass in both orders. See finding 5 for a fake that produces an order that the model reads wrongly. |
| 4 (A9) resolved needs its own reply | FIXED | An `agent` echo during a `resume` is not newer, so `judged` stays the failed reply and `askReplied` sends no answer (`agent-ui-reduce.ts:146-148`). Model test `:550`. |
| 5 (A5) stuck free hold | FIXED | `control` is one union, and `withControl` is its only writer (`agent-ui-reduce.ts:75-78`). A move out of `user` drops the hold by construction. Model test `:610`. |
| 6 (A4) abort or halt during payment | FIXED as written | `askAborted` turns a held ask into a `stopped` hold (`agent-ui-reduce.ts:101-106`). `handedBack` needs `agent === 'running'` (`:401`). `free_resume` on a stopped hold only drops the hold (`:108-112`). Store tests for the final task and the halt pass. The same loss of the page stays for a free hold and for an in-flight "I will pay": findings 2 and 3. |
| 7 (A3) payment skips review | FIXED | `TAKES_USER_HOLD.payment` is false (`agent-ui-state.ts:372-378`), so a payment ask opens in `asking`. `surfaceOf` shows the sheet over a take-over frame with `ask: null` (`agent-ui-select.ts:93`). Model test `:638`. |
| 8 (A6) Cancel loses the race | FIXED | `startSettled` maps `started` in `cancelling` or `idle` to `done cancel_late` with `open_run` (`agent-ui-reduce.ts:368-371`). Model test `:1176` covers both settle orders. |
| 9 (C2, A10) Start ignores its resume | FIXED, with a new defect | The Start pass sends `start` only with control `agent` and no call (`agent-ui-reduce.ts:326-338`). `ownerReplied` for `start` sets `not_ready` on any other judged reply (`:165-166`). Model tests `:1069`, `:1085`, store test "a Start whose resume replies no_view". The same pass takes the page from a holder: finding 1. |
| 10 (B2) no control during a held resume | FIXED in the model | `bannerOf` returns the ask of its own resume, with only the exits enabled (`agent-ui-select.ts:115-124`). Model test `:1538`. |
| 13 (A11, C10) store promises | FIXED | A wrong-tool waiter rejects and logs (`agent-ui-store.ts:181-186`). `settle` removes the abort listener. Effects start before `notify`, and `notify` catches each listener (`:64-84`). A rejected `start` or `cancelStart` settles as `unavailable` (`:112-128`). Store tests `:348`, `:360`, `:378`, `:390`. |
| 18 (B9) disposal | FIXED | `apply` disposes the store and drops the event when the agent phase is `stopped` (`agent-ui-store.ts:76`). `stop()` does not notify (`agentClient.ts:955-964`), so the dispose waits for the next event. The check runs before the reducer, so a late touch starts no hand-back (store test `:171`). |
| 21 (C3, C6, C7) rules in many places | FIXED | `TAKES_USER_HOLD` is a mapped table, `holdsUser` is the one holder rule, and `canChoose`, `canFreeTakeOver`, `canFreeResume`, `canStart`, `canCancel` serve the reducer and the views. A property ties each button to its action (`agent-ui-model.test.ts:948`). Placement leftovers in finding 6. |
| 22 (C5) build does not fail | FIXED | `perform` ends with a `never` check (`agent-ui-store.ts:148-151`). `PaymentFlag` comes from `PAYMENT_FLAGS`. The test lists come from `TaskStatus.options`, `NativeMode.options` and a weight table over `AgentPhase`. |
| 23 (C11) dead rows | FIXED | `HANDOFF_FAMILY` has no `approval` key, `familyOf` is gone, and the listing ask type excludes `exact`. `handoffFamily` keeps the `approval === undefined` branch (`agent-ui-state.ts:125`), because the contract type makes `approval` optional. That branch is forced, not dead code by choice. |
| 24 (C12) limit and target | FIXED in the model | `totalLimitOf` and `agentTargetOf` serve `startRequestOf`, `paymentFlagsOf` and the view facts (`agent-ui-view.ts:118`, `:127`, `:189`). |
| 25 (A8, C15) tests | FIXED, with gaps | "no request waits" now asserts the outcome of the chosen rule. The fake has `echoOrder`, and the store mode suites run in both orders. The generators have two chats, the Start and consent events, every status and every phase. Gaps: for the commit family the direct choice is `end`, whose outcome `cancelled` equals the ladder fallback, so a broken commit answer still passes. `touchPage` always fires at once, so no test sends a touch event after a reply. Finding 5 shows a crossing that the after-reply fake produces. |
| 26 (A7, C14) model split | PARTLY | The model is now four modules (state 443, reduce 408, select 231, frame 68 lines) behind an 84-line barrel. The test file grew from 1298 to 1680 lines and keeps three harnesses. C14 asked to split it too. |
| 11 (B3, F1 Swift part) keyboard | FIXED in code | `resume()` calls `container?.endEditing(true)` before `mode.set(.agent)`, and an XCTest checks the order. The device check is still open. |

## Findings

### 1. [warning] The Start pass takes the page from the user who holds it

**Location**: `agent-ui-reduce.ts:326-338` (`startsSent`), with `handedBack` at `:399-404` and `presentationOf` at `agent-ui-select.ts:65-75`.

**Finding**: `startsSent` opens a resume for a waiting Start whenever `control.mode !== 'agent'`. It does not check `holdsUser`. `handedBack` runs first and opens a hand-back whenever the control is `user` with no holder. So when `startsSent` sees control `user`, a holder always exists. The `user` branch of the Start pass exists only to take the page from a held ask, a free hold or a stopped hold. While that resume runs, `presentationOf` drops the frame and `bannerOf` returns null. When the reply is `agent`, `withControl` sends the held ask back to `asking`, and the Start goes out.

**Evidence**: Confirmed by scratch tests C1 and C1b (`model.test.ts`). Steps: a login ask in chat A is taken over (phase `taken_over`). The user taps Resume. While that resume runs, the user taps Start in chat B, so the Start waits with wait `mode`. Case C1: the resume replies `failed`. Case C1b: an `agent` echo and then a touch come before the `agent` reply. In both cases the same reduce emits `[{ type: 'resume' }]` owned by `{ kind: 'start' }`, with presentation `watch` and banner `null`, while the login ask is still `taken_over`. In C1 the next `agent` reply emits `start`, and the login ask is back in `asking`. The user loses the merchant page in the middle of a login, and no answer goes to the Worker for that ask. The trigger is narrow: the held ask's own resume must fail or lose to a touch while a Start waits. But the branch has no other purpose. The old code had no deferred Start, so a Start tapped during a call could not open a resume later.

**Suggestion**: In `startsSent`, keep the Starts waiting while `holdsUser(state)` is true, and open a Start resume only for control `unknown`. The hand-back that ends the hold then replies `agent`, and the Start goes out in that reduce. Add the property "no `resume` owned by a Start opens while `holdsUser` is true".

### 2. [warning] A free hold still loses the merchant page on a client halt or a final task, unlike a held ask

**Location**: `agent-ui-select.ts:72` (a free hold shows only while `liveChat` is not null), `agent-ui-state.ts:399-401` (`holdsUser`), `agentClient.ts:934` (`task()` returns null when the client is not running), `agent-ui-reduce.ts:101-106` (only an aborted held ask becomes `stopped`).

**Finding**: Item 6 fixed the loss of the page for an ask that holds user mode. The same loss stays for a free hold. On a halt, the client returns null tasks, so `liveChat` is null and the free frame goes to `hidden`. The banner is null, so no Close shows, and the native view stays in user mode. On a final task while the agent runs, `holdsUser` is false, so `handedBack` takes the page back at once.

**Evidence**: Confirmed by scratch tests. Model test F-halt: free take-over, then a `halted` snapshot gives presentation `hidden`, banner `null`, control `user` with hold `free`. Store test "a client halt during a free take-over hides the page" (both echo orders): a broken frame halts the client, and the result is presentation `hidden`, banner `null`, native `user`. Model test F-final: a final task during a free hold emits `resume` (hand-back) and gives `hidden`. The same final task with a paying ask gives a stopped frame with Close. The free hold is the common path of the A3 fix: the user takes over at checkout, the payment card opens in `asking` over the take-over frame (`TAKES_USER_HOLD.payment` is false), and the user pays on the page. A halt or an expiry then aborts the asking ask (no stopped hold, because it was not held) and hides or hands back the page that the user pays on.

**Suggestion**: Key the stopped hold on user mode, not on the aborted ask. When the agent leaves `running`, or when the chat of a free hold stops being live, turn the free hold into `{ kind: 'stopped', chatId }` with the last live chat. Then one rule covers every holder: the page stays with the user until Close.

### 3. [nit] An abort and a halt while "I will pay" runs leave a hidden page in user mode with no Close

**Location**: `agent-ui-reduce.ts:142-145` (`askReplied` ignores a reply for a removed ask), `:101-106`.

**Finding**: When the ask goes away while its take-over call runs, the ask is not held yet, so no stopped hold forms. The `user` reply then sets control `user` with no hold. With the agent halted, no hand-back runs, and the presentation is `hidden`.

**Evidence**: Confirmed by scratch test T3: payment ask, `pay` (take-over call open), `ask_aborted`, a `halted` snapshot, then the reply `user`. Result: effects `[]`, control `{ mode: 'user', hold: null }`, presentation `hidden`, banner `null`. The user asked for the page and never gets it. The window is one native round trip, so this is rare.

**Suggestion**: The fix of finding 2 covers this case if a `user` reply for a removed ask while the agent is not running also makes a stopped hold.

### 4. [nit] A login ask that opens during a free Take over call stays in `asking`, unlike row A2

**Location**: `agent-ui-reduce.ts:167-168` (`ownerReplied` for owner `free` sets hold `free` without a look at the asks), `:118-126` (`askOpened`).

**Finding**: Row A2 makes a `resolve` or `commit` ask that opens during a free hold take the hold. If the same ask opens during the free Take over call, the reply sets hold `free` and the ask stays in `asking`. The sheet then shows "Take over" over a take-over frame.

**Evidence**: Confirmed by scratch test T4: the ask opened during the call stays `asking` with hold `free` and surface `ask`. The same ask opened after the reply goes to `taken_over`. One more tap fixes it, so the impact is small. The rule depends on event order.

**Suggestion**: In the `free` take-over branch, call `takenOver` (or the A2 rule) instead of `withHold(state, { kind: 'free' })`.

### 5. [nit] The after-reply fake lets an echo cross the reply of a later call, and the model reads it as a touch

**Location**: `fake-native.ts:179-188` (`setMode` defers the echo with `setImmediate`), `agent-ui-reduce.ts:205-211` (`modeChanged`), store test "I cannot do this during the Take over call" (`agent-ui-store.test.ts:878`).

**Finding**: In order `after_reply`, both replies resolve as microtasks, and both echoes fire later. In the A2 flow, the `user` echo of `takeOver()` arrives after the hand-back already replied `agent`. With no call in flight, `modeChanged` compares the echo with control `agent`, finds a change, and runs `takenOver`. The model holds a free take-over that nobody made, until the `agent` echo of the hand-back arrives.

**Evidence**: Confirmed by scratch test "A2 trace" in `store.test.ts`. The control path in `before_reply` is `agent, user:none, agent`. In `after_reply` it is `agent, user:none, agent, user:free, agent`. The repo test asserts only the end state, so it passes over the phantom hold. If the route chat is not live at that moment, the phantom `user` also opens a second hand-back. Swift queues the echo with `main.async` before the next call's `main.sync` block, so this crossing needs the Expo event path to deliver slower than a whole later round trip. I did not prove that it cannot happen, but it is unlikely.

**Suggestion**: Flush pending echoes in the fake when the next mode call starts, so `after_reply` puts an echo after its own reply only. Assert the control trace in the A2 store test, not only the end state. Add a fake switch that sends a touch event after the reply of a running call, which is the reorder that the real system can produce.

### 6. [nit] Structure left over from the split

**Location**: `agent-ui-state.ts:221-223` (`Control`), `agent-ui-state.ts:308` (`choicesOf(_state, ...)`), `agent-ui-state.ts:329` and `agent-ui-select.ts:39-57` (the action predicates), `agent-ui-frame.ts:4-11` and `:44` (`resuming`), `agent-ui-model.ts` (barrel), `agent-ui-store.ts:33` (`isAnswerFor`).

**Finding**:
- The holder lives in two places: `control.hold` and the phase of an ask. The type allows a held ask together with a `free` or `stopped` hold. Today the reducer avoids that pair by discipline (`holdAsk` clears the hold). The verdict asked for a `user` member that names its holder, so the pair cannot exist.
- The five action predicates live in two modules: `canChoose` in the state module, the other four in the selector module, which the reducer imports.
- `choicesOf` keeps a `_state` parameter that no branch reads.
- `LayerInput.resuming` changes only `touches` in the `take_over` and `paying` frames. `presentationOf` never returns those frames while a resume runs (`agent-ui-select.ts:66-69`). So the field is dead, and the frame test at `agent-ui-model.test.ts:1391` checks rows that `layerOf` cannot produce.
- The barrel re-exports `HANDOFF_FAMILY`, `APPROVAL_FAMILY`, `WATCH_FRACTION`, `HIDDEN_PLACEMENT` and `TAKES_USER_HOLD`, and no file outside the model modules imports them. The store still exports `isAnswerFor` with no outside user. The barrel widens the public surface instead of narrowing it.

**Suggestion**: Make the holder one value, for example `hold: { kind: 'ask'; key } | { kind: 'free' } | { kind: 'stopped'; chatId } | null`, and derive `isHeld` from it. Move `canChoose` next to the other predicates. Drop `_state` and `resuming`. Trim the barrel to the names that other files import.

## What holds

I found no path that sends two answers for one ask, an answer after an abort, `approved` for `commit_method_selected`, `confirmation_seen`, or `resolved` without the resume's own `agent` reply. Every `start` effect leaves after a stored grant, with control `agent` and no call in flight. The Start pass ends a waiting Start whose open Start went away (`no_open_start`) and ends a Start whose resume failed (`not_ready`), so no Start waits forever while the agent runs. `cancel_late` covers both settle orders and emits one `open_run`. A wrong-tool waiter rejects, a listener error is logged, and the abort listener is removed on settle. The store drops every event once the agent phase is `stopped`.
