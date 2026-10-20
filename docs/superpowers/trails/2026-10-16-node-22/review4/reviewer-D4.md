# Reviewer D4: the model, the store and the safety rules after the round-3 fixes

Code head: `7a052f2` on `abhay/node-22-hitl-ui`. The later commit `b1c1f51` changes only the spec. I read the model owner commits `cbc278d..676f037` (merge `186e417`), the lead commits `7759dc7` and `372717d`, and the whole files `agent-ui-{state,reduce,select,frame,model,store}.ts`. I read the new tests in `agent-ui-model.test.ts` and `agent-ui-store.test.ts`, the spec rows N22-R63 to N22-R71, the decision log, and the node 21 paths that the store uses (`start`, `cancelStart`, `shutdown`, `endTask`, `setTask`, the pending-start re-send). `fake-native.ts` has no change in the range. I did not edit a repo file.

Proof legend:

- **Scratch test**: a test in `<scratchpad>/D4/repo/src/components/agent/d4-model.test.ts`. That file is a copy of `agent-ui-model.test.ts`. My blocks are at the end. Their sources are `<scratchpad>/D4/d4-*.ts`. `<scratchpad>/D4/repo` is an rsync of the repo `src`, the golden files and the configs, with the repo `node_modules` linked. `diff -rq` shows that its `src` equals the repo `src`.
- **Mutation**: `<scratchpad>/D4/mut/mutate.py <name>` changes one or more lines in the scratch copy. `<scratchpad>/D4/mut/run.sh <name> <pattern> <n>` runs the file once per seed (`FC_SEED` = 7919 x 1..n), counts the failures per test, and restores the copy. "x/10" means that the test failed on x of 10 seeds. "Repo suite" means `src/components/agent` and `src/agent/client/testing` without my files: 392 tests.
- **Trace**: a line trace through the repo code.

`<scratchpad>` is `/private/tmp/claude-501/-Users-abhaygodara-Documents-Projects-RealDose/1f9b3e9d-5c7a-4ac0-9a96-66f9ac2e1fed/scratchpad`.

Gates: the repo suite passes 392 tests in the worktree, and `tsc --noEmit` prints nothing. Every repo property passes at 3000 runs on 3 seeds (33 tests, 9000 runs each).

## Round-3 act-on items 1 to 8

| Item | Status | Evidence |
|---|---|---|
| 1 (A3-2, C3-16: one holder, stopped hold ends only on Close) | PARTLY | One holder holds. P1 at 3000 runs passes 10 of 10 seeds. My targeted P1 (start from a free hold, a stopped hold or a held ask, each with a second ask) passes 5 of 5 seeds at 3000 runs. The rule "a stopped hold ends only on Close" does not hold: a stopped hold moves to a new ask, and a later answer hands the page back (finding 1). R53 hides this and also hides any drop to `unknown` (finding 2). P1 does not reach the A3-2 trigger (finding 3). |
| 2 (A3-1, late `user` reply) | FIXED | `agent-ui-reduce.ts:149` uses the test of `pageKept`. Scratch tests D4-T3 (halt, payment) and D4-T4 (final task `failed`, login take-over) pass in both orders with a stopped hold and no effect. The owner test covers the final task for "I will pay". Mutation `lateOld` fails the owner test and D4-T4 on 10 of 10 seeds. In the client, `halt` and `setTask` abort the ask and send the snapshot in one synchronous block (`agentClient.ts:259-276`, `:400-408`), so a reply cannot come between them. |
| 3 (A3-3, Start batch) | FIXED | `runBatch` does not await a `start` (`agent-ui-store.ts:168-173`), and `perform` reads the phase first (`:142-146`). The A3 scratch `batch.test.ts` now fails on its assertion: both `start()` calls go out at once and no `start` follows the Cancel. Mutation `storeAwaitStart` fails the first store test and `storeNoPhase` fails the second (2 of 2 seeds each). See "Checks with no finding" for the overlap and skip questions. |
| 4 (C3-5, cap property) | FIXED | Mutation `capStale` emulates the revert of `ae938cb` on the final code: a module map keeps the request of the tap and `startsSent` sends it. The new cap property fails on 10 of 10 seeds, the example test on 10 of 10. The old A1/C2/D10 property fails on 0 of 10, as C3-5 said. The generator always makes the stale cap differ (`lowered` is below `min(high, 500000)`). |
| 5 (C3-6, Start during a free or stopped hold) | FIXED | Both tests exist (`agent-ui-model.test.ts:1395`, `:1412`). Mutation `startHoldsAskOnly` (`holdsUser` in `startsSent` becomes "a held ask") fails both on 10 of 10 seeds. The cap property fails 10 of 10 and the start property 6 of 10. |
| 6 (C3-3, C6 timeout) | FIXED | `agent-ui-model.test.ts:1190` closes the C6 property with `30_000`. |
| 7 (C3-11, Start phases) | FIXED | `StartPhase` has `wait: 'consent' \| 'mode'` with `chatId` and `toolUseId`, and `wait: 'worker'` with `request` (`agent-ui-state.ts:226-231`). No reader of `.request` on a waiting phase exists (grep), and the type stops one. Every `start` effect takes its request from `openStartRequest` at send time (`agent-ui-reduce.ts:331-341`). The `worker` request has no reader (finding 4). |
| 8 (C3-12, C3-10, C3-13, C3-14) | FIXED | `=== 'unknown'` at `agent-ui-reduce.ts:336`. `WATCH_FRACTION`, `HIDDEN_PLACEMENT`, `PAYMENT_FLAGS`, `HANDOFF_FAMILY` and `APPROVAL_FAMILY` have no `export`. `BANNER_COPY` is `as const satisfies Record<string, string>` (`agent-ui-copy.ts:82-89`). `openAskOf` has no hit in `src` after `372717d`. |

## Findings

### 1. [warning] A stopped hold moves to a new ask, and an answer to that ask then hands the page back with no Close

**Location**: `agent-ui-reduce.ts:126` (row A2), `:158` (the take-over reply), `:95-101` (`answered`), `agent-ui-select.ts:40-42` (`canChoose`). Spec row N22-R65 and row A2 (`spec:1181`).

**Finding**: Row A2 moves a `stopped` hold to a new `resolve` or `commit` ask. `canChoose` also lets the user take over another ask while a stopped hold exists, because `anotherHeld` looks only at asks. In both cases `holdAsk` sets the hold to `null`. The stopped hold is gone, and the page now belongs to the new ask. A `before: 'none'` answer to that ask ("I cannot do this", "End", "I paid", "I did not pay") removes it. No holder is left, so `handedBack` opens a hand-back resume. The page goes to the agent, and the user never tapped Close. The intent says "A stopped hold ends only on Close". N22-R65 says "so a stopped hold ends only on Close". The decision log accepts "a stopped hold may move to a new ask" but does not record this end path.

**Evidence**: Scratch tests, both pass on the final code.

- D4-T1: a free hold on chat A, then the task of chat A goes to `expired` (stopped hold A). A login ask of chat B opens: control `{ mode: 'user', hold: null }`, the ask is `taken_over`, the banner is the login banner. "I cannot do this" emits `['resume', 'answer']` with owner `handback`.
- D4-T2: the same stopped hold A. A payment ask of chat B opens in `asking`, and its sheet shows over the stopped page. "I will pay" emits `take_over`, the reply `user` makes it `paying` and drops the hold. "I paid" emits `['resume', 'answer']` with owner `handback`.
- D4-R53s (a property that keeps the stopped state across a move to an ask) fails on 10 of 10 seeds. The shrunk trace is D4-T1: a held login of chat B aborts to a stopped hold, a login of chat A takes it by row A2, and `cannot` hands back.
- No repo test pins row A2 for a stopped hold. Mutation `stoppedNoMove` (row A2 moves only a `free` hold) passes the repo suite (392 tests).

The trigger needs two chats: one task ended while the user held the page, and another task asks for a login or a payment. That is narrow in the alpha.

**Suggestion**: Pick one rule and write it in N22-R65. Either (a) row A2 and the take-over reply move only a `free` hold, and a choice that needs a mode call is off while a `stopped` hold exists, so the user taps Close first. Or (b) keep the move, and when the moved ask ends with a `before: 'none'` answer, put the stopped hold back. Or (c) accept the end path and record it. For (a), D4-T1 and D4-T2 become the regression tests.

### 2. [warning] R53 counts any exit from `user` as kept, so a stopped page that drops to `unknown` passes the whole suite

**Location**: `agent-ui-model.test.ts:1120-1126`, spec row N22-R65 ("a stopped hold ends only by `free_resume` or a native mode out of `user` (R53)").

**Finding**: R53 accepts a step when `modeOf(after) !== 'user'`. The spec text says "a native mode out of user". But `unknown` is not a native mode, and R53 does not check the event. So any code path that sets control `unknown` during a stopped hold passes R53. Control `unknown` hides the page (`presentationOf` gives `hidden`), and a waiting Start then opens its own resume and takes the page. R53 also counts a move to a held ask as kept, which hides finding 1.

**Evidence**:

- Mutation `stoppedUnknownListing`: in `askOpened`, a `listing` ask that opens during a stopped hold sets `withControl(appended, { mode: 'unknown' })`. The repo suite passes on 6 of 6 seeds (392 tests each). R53 passes on 10 of 10 seeds. Only my scratch properties D4-R53s and D4-R53u fail (10 of 10).
- The same class exists in the shipped code: D4-R53u fails on the final code. Its shrunk trace is a stopped hold, `view_mounted`, and a read reply `no_view`. Row M3 sets `unknown` (`agent-ui-reduce.ts:168`), and the page leaves the user. This is the accepted "A3 below the bar" gap. R53 passes it silently, so the test does not mark the gap.
- The planted proof of the owner (`answeredAll`, the old `answered` rule) still fails R53 on 10 of 10 seeds. So R53 does catch the hand-back class, but not the `unknown` class.

**Suggestion**: Accept `modeOf(after) !== 'user'` only when the event is a `mode_replied` with a native mode `agent` (after `newerAction`) or a `mode_changed` `agent`. Name the M3 `no_view` read as the one listed exemption, with its spec row. Fix the N22-R65 text to say what R53 accepts.

### 3. [nit] P1 does not reach the A3-2 trigger that it names

**Location**: `agent-ui-model.test.ts:1113-1118`.

**Finding**: P1 runs from the empty start state of `traceOf`. The A3-2 trigger (T6) needs a free hold, an open payment ask, "I will pay", and a `resolve` ask that opens during the call. The random script almost never builds that prefix. So P1 cannot fail when only the two guards on the T6 path go away. P1 catches the full revert of `324c513` through another path: a choice that needs a mode call while another ask is held.

**Evidence**: Mutations, P1 at 300 runs unless stated.

| Mutation | P1 | Other failing repo tests |
|---|---|---|
| `rev324` (full revert of `324c513`) | 7/10 | T5, T6, the reply test, the choice test, R53 (10/10 each) |
| `a2NoCall` (row A2 without the call check) | 0/10 | T6 only |
| `replyNoGuard` (take-over reply without `anotherHeld`) | 0/10 | the reply test only |
| `chooseNoGuard` (`canChoose` without `anotherHeld`) | 0/10 | the choice test only |
| `pairA2Reply` (both T6 guards removed, two held asks reachable) | 0/10, also 0/10 at 3000 runs | T6 and the reply test |
| `pairChooseReply` | 7/10, 10/10 at 3000 runs | the choice test, the reply test |

My targeted D4-P1T (P1 from a free hold with an open payment ask) fails `pairA2Reply` on 3 of 10 seeds and passes the final code. The example tests pin each guard, so the suite catches every row above. The gap is the property, not the suite.

**Suggestion**: Run P1 also from a few seeded start states (a free hold with a payment ask, a stopped hold, a held login with a second ask). `traceFrom` and `startsFor` in `d4-p1t.ts` and `d4-p1t2.ts` do this.

### 4. [nit] The restated frame property skips every step with a native event in flight, not only the stale-touch window of N22-R71

**Location**: `agent-ui-model.test.ts:1753-1759` (`7759dc7`).

**Finding**: The new property checks a full frame only when `pending === 0`. The glitch of N22-R71 needs a smaller exemption: from the reply of a resume that judged a stored `user` event, up to the next native event. A defect that keeps a full frame after the native went to agent, until the agent event arrives, now passes the property. This is the class of defect that the frame property exists to catch. The old property caught it.

**Evidence**: 20 seeds each. "Narrow" is my D4-NARROWFRAME (`d4-frame2.ts`): it skips only from the reply of a resume whose call carries a stored `user` event, up to the next `mode_changed`.

| Mutation | New property | Old property | Narrow | Repo suite |
|---|---|---|---|---|
| none (final code) | 0/20 | 1/20 (the R71 glitch) | 0/20 | green |
| `dropReply` (`learnedMode` ignores the reply of a resume) | 0/20 | 17/20 | 9/20 | 11 other repo tests fail |
| `freeResumeKeeps` (the agent reply of Resume agent keeps the free hold until the event) | 0/20 | 12/20 | 9/20 | 2 other repo tests fail |
| `freeResumeKeeps2` (the same, only with no Start in the state) | 0/20 | 4/20 | 3/20 | passes on 5 of 6 seeds |
| `R8` (the resuming check removed from `presentationOf`) | 20/20 | 20/20 | 20/20 | 4 other repo tests fail |

So the planted R8 defect still fails the new property, as `7759dc7` says. The exemption is also cheap to narrow: over 300 baseline scripts, only 2 of 1408 full-frame steps have a pending event.

**Suggestion**: Use the narrow exemption. When PR #29 (the mode generation counter) lands, the model can tell an old touch from a new one. Then go back to "a full frame means native user" at every step.

### 5. [nit] The `worker` phase stores a request that no code reads

**Location**: `agent-ui-state.ts:229`, `agent-ui-store.ts:143-144`.

**Finding**: Item 7 moved the request into the `worker` phase. The store check reads only `kind` and `wait`, and sends `effect.request`. No other code reads `phase.request`. This is the shape that C3-11 named for the waiting phases: stored data that no path uses, which a later reader can trust by mistake.

**Suggestion**: Make the store check `phase.request === effect.request`. Then the field has a use, and the check also stops a stale `start` effect of the same key. Or drop the field.

## Checks with no finding

- **Two `start()` calls for one key.** The model emits a second `start` for a key only after the key leaves `worker`. Only `start_settled` and `cancel_tapped` move it. A Cancel that the client completes settles the pending start with `cancelled` before it returns (`agentClient.ts:927`). So `start_settled` ends the phase first, and `cancel_settled` then finds `done`. A re-tap needs `cancel_settled` to leave the key `idle` while `start()` waits. That needs a ledger record with `settled` set, which I did not reach. If it happens, the client merges both calls on one `request_id` (`:888-903`). This overlap is older than round 3.
- **Can the phase check skip a start that should go out?** No. D4-ORDER2 (3000 runs, 5 seeds) shows that only `answer` effects come before a `start` in a batch. `settle` is synchronous. Its waiter resolves in a microtask, and no microtask changes a `worker` phase. So the check sees the phase of the reduce. The store test for the check sends a Cancel from inside `start()`. No real path does that. The check is defense in depth, as the owner says.
- **Effects after a `start`.** None. D4-ORDER (3000 runs, 5 seeds) shows two facts. A `start` is always last in its batch. A `start` never shares a batch with a mode effect. `startsSent` returns early when a mode call is open, and it appends the starts at the end.
- **Readers of a waiting request.** None (item 7). `consentAgreed` builds the request only to read `chatId` and `toolUseId`.
- **Abort of a held ask while another hold exists.** Not reachable. P1 holds, so a held ask never coexists with a hold or a second held ask. D4-P1T2 tries this from a held login with a second ask and passes.
- **An answer during the take-over call of another ask.** D4-T5: a free hold, "I will pay", then "Use this listing" during the call. The answer ends the free hold (the round-3 product call), and the hand-back waits for the call. A `failed` reply then hands back. A `user` reply holds the payment ask. One holder in both cases.

## Below the bar

- **The pending-start re-send keeps the old cap.** On a link `ready`, the node 21 client re-sends `pending.text`, the frame of the first send (`agentClient.ts:799-802`). If a snapshot lowers the cap while the start waits for the Worker, the re-send carries the old cap. The model clamps at its own send only. This is node 21 code, and the Worker must check the cap anyway.
- **`startsSent` can send in control `user`.** With `=== 'unknown'` (`agent-ui-reduce.ts:336`), control `user` with no holder falls through to the send branch. Today `handedBack` always runs first and opens a resume in that state, so the branch is not reached. The start property catches a change of the pass order. The rule lives in the order of two functions.
- **N22-R71 window and Resume.** In the glitch window the login banner shows Resume as on while the native is in agent mode. A tap sends `resolved` after its own resume reply `agent`, so the contract holds. The user did not hold the page in that window. PR #29 removes the window.

## Safety end to end on the final code

| Rule | Evidence |
|---|---|
| No two answers for one ask, no answer after an abort | The repo property passes at 9000 runs. D4-ANS (targeted starts, 3000 runs, 5 seeds) passes. The store `settle` deletes the waiters of the key, and `onAbort` removes the waiter before the model sees `ask_aborted`. |
| No `approved` for `commit_method_selected` | `APPROVAL_FAMILY.commit_method_selected` is `commit`, and `FamilyOutcomes['commit']` has no `approved` (type). The property passes at 9000 runs. |
| No `confirmation_seen` | `FamilyOutcomes['payment']` excludes it (type). No node 22 source names it. |
| `resolved` only after the reply `agent` of its own resume | `AnswerRule<'resolved'>` forces `resume_required`. `askReplied` answers only on `modeIs(judged, 'agent')`. The property passes at 9000 runs. |
| No `start()` before a stored grant | `startTapped` needs `granted`, and `consent_saved ok` follows `deps.consent.save`. The property passes at 9000 runs. |
| Caps clamped at send time | `startsSent` builds each request with `openStartRequest` at send time. Item 4 evidence above. |
| One holder of the page | P1 passes at 30000 runs, D4-P1T2 at 15000 targeted runs. |
| A stopped hold ends only on Close | Does not hold. Findings 1 and 2. |
