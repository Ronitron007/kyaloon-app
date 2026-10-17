# Reviewer A3: safety and the contract in the fix round G

Head: `5b740a0`. Range: `f7f84b7..f0aaf15` (the 13 G commits and the parent commit `ae938cb`). Files: `agent-ui-state.ts`, `agent-ui-reduce.ts`, `agent-ui-select.ts`, `agent-ui-frame.ts`, `agent-ui-store.ts`, `agent-ui-trace.ts`, `fake-native.ts`, and the view lines that carry the sheet rule and the traces.

Method. I read each model file and the store whole, and the full range diff. I read the node 21 paths that the store uses (`askPort`, `askControl`, `endTask`, `halt`, `shutdown`, `start`, `cancelStart`) and `validateControlResult`. The repo suite is green: 360 tests in `src/components/agent` and `src/agent/client/testing`, and `tsc --noEmit` exits 0. All repo properties also pass at 10 times their run count (3000 runs each).

Scratch tests are in `scratchpad/A3/` (outside the repo, run with a config whose root is the repo):

- `props.test.ts` is the repo model test with absolute imports, plus my group "A3 round 3 scratch".
- `batch.test.ts` is a store test with a fake agent and a fake native.
- `r2/` holds the round-2 scratch tests of reviewer A2. They asserted the round-2 defects. All 9 defect tests now fail on assertions, so each defect is gone. The one test that still passes asserts the correct `before_reply` trace.

"Confirmed" below means a scratch test that asserts the described behavior and passes on the final code.

## Status of the round-2 act-on items

| Item | Status | Evidence |
|---|---|---|
| 1 (A2-1) Start takes a held page | FIXED | `startsSent` returns while `holdsUser(state)` is true (`agent-ui-reduce.ts:337`). `handedBack` runs first and opens a hand-back for control `user` with no holder, so the Start resume opens only from control `unknown`. The property at `agent-ui-model.test.ts:988` and the tests "a Start tapped while the user holds a login page waits" and "Start in user mode: the Start waits" hold the rule. Round-2 scratch tests C1 and C1b now fail on assertions. One gap that predates G is in "Below the bar". |
| 2 (A2-2, A2-3) free hold loses the page | FIXED as specified | `pageKept` turns a free hold into `{ kind: 'stopped', chatId }` when the agent leaves `running` or the chat of the hold is not watched (`agent-ui-reduce.ts:409-414`). It runs before `handedBack` (`:424`). A `user` reply for a removed ask while the agent does not run makes a stopped hold (`:147-150`). `holdsUser` is "a held ask or any hold" (`agent-ui-state.ts:404-406`), and `presentationOf` shows a take-over frame for any hold (`agent-ui-select.ts:77-78`). My property P2 (2000 and 20000 runs) holds: a free hold always names a watched chat while the agent runs. Round-2 scratch tests F-halt, F-final and T3 now fail on assertions. The rule "the page stays with the user until Close" still has two narrow exits: findings 1 and 2. |
| 3 (B2-1) Watch pad takes the back swipe | FIXED in code | The layer has no `Pressable` and no `watchPadOf` (`AgentBrowserLayer.tsx`). The run screen spacer is the take-over target (`RunScreen.tsx:68`), and the lab has the same target (`AgentLab.tsx:125`). Two source guards in `agent-ui-layer.test.ts`. The swipe needs the device check. |
| 4 (B2-2) hand-back banner | FIXED | `bannerOf` passes `handingBack: true` only for the ask of the running resume (`agent-ui-select.ts:130`). `bannerTextOf` shows one line and no notice. Tests at `agent-ui-model.test.ts:1691`, `:1701` and `agent-ui-view.test.ts:291`. |
| 5 (B2-5) second tap answers the next ask | FIXED | `sheetOf` (`agent-ui-view.ts:339`) makes a card inert when it replaces a card of another ask in an open sheet. The card has the ask key as its React key (`AgentAskSurface.tsx`). I checked idempotence by reading: `sheetOf(sheetOf(s, x), x)` returns the same object for every branch, so the render-phase `setKept` cannot loop. The time source is `setTimeout` in an effect keyed on the settling ask key, so a new swap clears the old timer. A sheet that opens from closed is live at once, by design (N22-R56). |
| 6 (A2-4) login ask during the free Take over call | FIXED | The free take-over reply calls `takenOver(state, owner.chatId)` (`agent-ui-reduce.ts:173`). Test at `agent-ui-model.test.ts:703`. Round-2 scratch test T4 now fails on assertions. |
| 7 (A2-5) echo crosses a later reply | FIXED | The fake sends every pending event at the start of the next mode call (`fake-native.ts:197-204`, `:218`). `touchAfterReply` sends a touch after the reply and the echo of the next call that sets a mode (`:226-229`). The A2 store test asserts the control trace `['unknown', 'user:none', 'agent']` in both orders. The round-2 "A2 trace" scratch test for `after_reply` now fails on assertions. See "What holds" for the re-entrant event that the flush makes. |
| 8 (A2-6, B2-3) structure | FIXED | `choicesOf(ask)` has no state. `canChoose` is in `agent-ui-select.ts:39` with the other predicates. `LayerInput`, `layerOf` and `resuming` are gone. `LayerFrame` has one `full` flag. The old frame test is a property now (`agent-ui-model.test.ts:1545`). Every name in the barrel has an importer outside the model modules. The "Consider" item (one holder value) is not done. Finding 2 shows a cost of that. |
| 9 (B2-6, item 23) narrow handoff input | FIXED | `HandoffAskInput` makes kind `approval` carry `approval` (`agent-ui-state.ts:123-131`). `HANDOFF_COPY.approval` and both fallbacks are gone. The new `declined` auto-answer for an approval with no approval is unreachable, because `checkHandoffInput` (`agent-contracts.ts:3123`) fails that input at the client boundary. |
| 10 (B2-4) lab `openLabChat` | FIXED | `useCallback` on `write` (`AgentLab.tsx`), and `write` is itself a `useCallback` with no deps. |
| 11 first-tap instrumentation | FIXED as instrumentation | The store logs `agent_ui.choice` with `key`, `choice`, `accepted` and `at` behind `__DEV__` (`agent-ui-store.ts:82`). `at` is the same value that the reducer gets. `pressHandlers` and `sheetMotion` log behind `__DEV__` (`agent-ui-trace.ts`). HeroUI forwards `onChange` and wraps `onAnimate` without a change of behavior, so the Debug build does not change the sheet. My property P7 (20000 runs) shows that `accepted` is exact: a `choose` changes the state only when it emits an effect. In Release, the five new log calls are gone. The pre-existing error logs of the store still run in Release and carry only error and tool names. The device run is open. See finding 4. |

## Findings

### 1. [nit] A late `user` reply for an aborted "I will pay" hands the page back when the abort came from a final task

**Location**: `agent-ui-reduce.ts:147-150` (`askReplied`, the late rule), compared with `pageKept` at `:409-414`.

**Finding**: The late rule makes a stopped hold only when `state.agent !== 'running'`. But the client aborts an ask in two cases only: a halt or stop (`shutdown`, `agentClient.ts:255`), and a final task (`endTask`, `agentClient.ts:396`). In the final-task case the agent still runs, so the late rule does not apply. The `user` reply then leaves control `user` with no holder, and `handedBack` takes the page at once. If the same reply comes one tick earlier, the ask is held when the abort comes, and `askAborted` keeps the page with Close. So the result depends on which frame wins a race of one native round trip. `pageKept` uses "agent running and chat watched", which covers both cases. The late rule uses only the first half.

**Evidence**: Confirmed by scratch test T1 (`props.test.ts`). Late order: payment ask, `pay` (take-over call open), `ask_aborted`, a snapshot with the task `expired` while the agent runs, then the reply `user`. Result: effects `[{ type: 'resume', seq: 2 }]`, owner `handback`, presentation `hidden`, banner `null`. Early order: the same events, but the reply comes before the abort. Result: effects `[]`, presentation `take_over`, banner `free` with `stopped: true`. In `setTask` the abort and the final snapshot run in one synchronous block (`agentClient.ts:400-406`), so the reply can only come before both or after both. Impact is small: the task is final, the user did not touch the page yet, and the page goes to an idle agent.

**Suggestion**: Use the predicate of `pageKept` for the chat of the owner. To keep the A2 flow ("I cannot do this" during the call hands back), mark the open take-over call as aborted in `askAborted` when its owner is the aborted ask. Then make a stopped hold on a `user` reply for an aborted owner only.

### 2. [nit] Two holders can exist at once, and an answer then ends a stopped hold without Close

**Location**: `agent-ui-reduce.ts:125` (`askOpened`, row A2), `:155-156` (`askReplied`, take-over branch), `:90-92` (`holdAsk`), `:94-100` (`answered`).

**Finding**: The holder still lives in two places: the phase of each ask and `control.hold`. `holdAsk` clears `control.hold`, but no rule checks that another ask is already held. So two asks can be held at once. Then an abort of one held ask adds a stopped hold next to the other held ask. Also, `answered` clears every hold when control is `user`. So an answer to any ask ends a stopped hold, and N22-R53 says a stopped hold ends only on Close.

**Evidence**: Confirmed by scratch tests.
- P1 (property, fails on seed `-360813089` after 1265 runs): "no state holds a held ask and a user hold at once".
- T6 (deterministic): a free hold, a payment ask in `asking`, `pay` opens the take-over call, a login ask opens during the call and takes the free hold by row A2, and then the `pay` reply `user` holds the payment ask. Result: `[['payment', 'paying'], ['resolve', 'taken_over']]`. An abort of the payment ask then gives a held login ask plus a stopped hold. "I cannot do this" on the login then emits `['resume', 'answer']`, so the stopped page goes back with no Close.
- T5 (deterministic): a stopped hold on chat A after its task expired, an address ask from chat B opens in `asking` over the stopped frame, and Approve emits `['resume', 'answer']` with a hand-back. The page goes back with no Close.

The views degrade well in T6, because `presentationOf` shows the first held ask and the other ask shows after the answer. Both triggers need a narrow race or two live tasks at once.

**Suggestion**: Do the "Consider" item of round 2: one holder value, `hold: { kind: 'ask'; key } | { kind: 'free'; chatId } | { kind: 'stopped'; chatId } | null`. Then row A2 and the take-over reply cannot make a second holder. Let `answered` end only a hold that the answered ask owns, or a `free` hold, and keep a `stopped` hold until Close.

### 3. [nit] Two waiting Starts go out in one serial batch, so the second `start()` waits up to 30 s, and a Cancel in that window does not stop it

**Location**: `agent-ui-store.ts:157-165` (`runBatch` awaits each effect), `:142-143` (`perform` awaits `deps.agent.start`), `agent-ui-reduce.ts:342-347` (`startsSent` emits all Starts in one batch).

**Finding**: `startsSent` emits one `start` effect for each waiting Start. `runBatch` runs them in order and awaits each `start()` to its outcome, which can take up to `START_TIMEOUT_MS` (30 s, `agentClient.ts:41`). So the request of the second Start is fixed at batch time, but its `task_start` leaves only after the first Start settles. The parent commit `ae938cb` recomputes the request "at send time" in the model, but for the second Start the wire send can come 30 s later. Also, the user can tap Cancel on the second card in that window. The model accepts it (`starting` is cancellable), `cancelStart` runs in its own batch, the card shows `cancelled`, and then the queued `start()` still runs. G makes waiting Starts more likely, because Starts now wait for the whole hold (N22-R52). The batching itself predates G.

**Evidence**: Confirmed by scratch test `batch.test.ts`. Two chats with open Starts, control `unknown`. Both taps wait for one resume. The resume replies `agent`. The calls are `['start chat-a']` only. Then Cancel on chat B: the card is `closed` with outcome `cancelled`, and the phase is `done cancelled`. Then the first Start settles. Final calls: `['start chat-a', 'cancel chat-b', 'open_run chat-a', 'start chat-b']`. With the real client, `start()` checks only the task snapshot (`agentClient.ts:879-882`), so it sends a `task_start` after the `cancelled` tool result. Safety then rests on the Worker refusing it. If the Worker grants it, `startSettled` ignores `started` for a `done` phase (`agent-ui-reduce.ts:379`), so the UI shows "cancelled" for a task that runs.

**Suggestion**: Run each `start` effect in its own batch (do not await it in `runBatch`), or make the store check the current phase of the key just before it calls `start()` and skip a key that is no longer `starting` with wait `worker`.

### 4. [nit] The first-tap trace cannot tell a disabled button from a lost touch

**Location**: `agent-ui-trace.ts:13-22`, `AgentAskSurface.tsx:126`, `AgentBrowserLayer.tsx:67`.

**Finding**: `onPressIn` and `onPress` fire only on an enabled button. The card is disabled while the sheet is not `open` or while it is inert for 300 ms. HeroUI also hides a dismissed sheet with `pointerEvents: 'none'` and `opacity: 0` until an effect after `isOpen` turns true or `onAnimate` reaches an index of 0 or more (`node_modules/heroui-native/lib/module/helpers/internal/components/bottom-sheet-content.js`, `isDismissed` and `styles.dismissedContainer`). A dead first tap in each of these states gives the same log: nothing. So the device run cannot tell "the button was off" from "the sheet ate the touch".

**Evidence**: Code trace. The repo test "without __DEV__ ... nothing logs" and the Debug tests only cover an enabled button. No log carries `disabled`, `live`, `open` or `inert`.

**Suggestion**: In Debug, log the sheet state (`open`, `inert`, card key) on each change of `kept`, and log `disabled` with each button render, or wrap the card in a Debug-only `onTouchStart` that logs. The `isDismissed` gate is a lead for the defect, not a confirmed cause.

## Below the bar

- **A failed mount read releases a held ask, and a waiting Start then opens its resume in the same reduce.** My property P3 ("a resume that opens while the user holds the page follows a user tap") fails at 20000 runs. Trace: a held login ask, a `read` call from `view_mounted`, a waiting Start, and the read replies `no_view`. Row M3 sets control `unknown` (`agent-ui-reduce.ts:166-167`). `withControl` sends the login back to `asking`, and `startsSent` then opens a Start resume. The repo property at `:988` passes because it checks `holdsUser` after the reduce. The trigger needs `view_mounted` during a hold, and the layer sends it once per store and data store (`AgentBrowserLayer.tsx:87`). The rule predates G.
- The random generator sends `mode_changed user` while the page is hidden. In the app, no frame in agent mode takes touches, so such a touch cannot happen. A hidden page in user mode with no Close after a halt then appears in the generator only.

## What holds

- I found no path that sends two answers for one ask, an answer after an abort, `approved` for `commit_method_selected`, `confirmation_seen`, or `resolved` without the reply of its own resume. The repo properties for these pass at 3000 runs.
- Path from `AgentUiPort.answer` to the result frame on the final code. An aborted signal rejects at once, and the client returns `ABORTED`. A duplicate `ask_opened` adds a waiter, and one answer settles every waiter. An auto-answer settles in the same `apply`. A `before: 'none'` answer that ends a hold goes out after the hand-back reply (`[resume, answer]`, N22-D29). An abort in that window rejects the waiter, and the later `settle` finds no waiter, so no answer goes out after the abort. The 15 s backstop in `modeReplyOf` bounds the wait. A `resolved` answer leaves only from the reply of its own resume, and the client then observes the page.
- Every `start` effect carries exactly `startRequestOf` of the current task (my property P4, 20000 runs), leaves with control `agent` and no call, and follows a stored grant. A waiting Start whose open Start changes its `tool_use_id` ends with `no_open_start` and sends nothing (scratch T3). Two Starts that wait under control `unknown` share one resume and go out with their current requests (scratch T2). The `request === null` branch in `startsSent` (`:344`) is dead, because `withoutClosedStarts` already ends those Starts. It does no harm.
- The flush in the fake sends the old echo inside the next native call, so the store gets a re-entrant `apply` before the outer `notify`. The old echo equals the control mode that the previous reply taught, so `modeChanged` drops it, and the outer `apply` only notifies one more time. The real module never sends an event inside a call. I found no store test that passes only because of this re-entry.
