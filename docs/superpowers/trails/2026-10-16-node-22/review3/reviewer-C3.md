# Reviewer C3: tests, CI and maintainability of the final code

Head 5b740a0. Code range under review: f7f84b7..f0aaf15 (fix G and ae938cb). Angle: CI coverage, test truth, flaky tests, types and structure, and the spec rows N22-R52 to N22-R62.

Method. I ran the full suite five times, read every G test, and ran 21 mutations in a scratch copy of `src/`, `app/`, `scripts/` and `modules/` (outside the repo). I added a coverage probe that counts how often the property generator reaches the G risk states. I also measured how often each property catches a revert, over 10 to 20 random seeds. Scratch files: `/private/tmp/claude-501/-Users-abhaygodara-Documents-Projects-RealDose/1f9b3e9d-5c7a-4ac0-9a96-66f9ac2e1fed/scratchpad/C3/` (`mutate.mjs`, `mut.log`, `seedrate.log`, `coverage.json`, `probe-free-answer.json`, `probe-hold-ends.json`, `worker-probe.json`, `run*.json`). The typecheck passes at the head.

Labels: [test] means a scratch test or a mutation run confirms the finding. [trace] means a precise code trace confirms it.

## 1. CI coverage

### C3-1 (warning). No node 22 test runs in CI

Location: `.github/workflows/agent-contracts.yml:59`, `.github/workflows/agent-contracts.yml:11-15`.

Finding. The only CI step that runs vitest is `npm test --prefix app -- src/agent`. Vitest matches the filter as a substring of the file path. `src/components/agent/...` does not contain `src/agent`. So no test under `src/components/agent`, `src/lib/chat` or `src/ui-guard.test.ts` runs in CI.

Evidence [test]. The CI log of run 38926015321 (job `contracts`, PR #27) shows `vitest run src/agent`, 33 files and 1703 tests. The local full suite has 77 files and 2350 tests. CI never runs 44 files and 647 tests. These include:

- all 8 files in `src/components/agent` (265 tests: the model, the store, the view, the layer, the trace, the copy, consent-notice and same-data),
- `src/ui-guard.test.ts` (20 tests, the HeroUI-only guard for the node 22 views),
- `src/lib/chat/history-decode.test.ts` (11 tests, the decoded Start result),
- the 4 comment-lint files (53 tests).

Node 22 changes 13 test files. CI runs only 3 of them: `kit.test.ts`, `lab-worker.test.ts` and `agentBrowser.test.ts`. A change that breaks the model, the store or the views merges green. The job also runs only for a PR against `main`, and it fails before the tests when the secret `AGENT_CONTRACTS_SOURCE_TOKEN` is missing.

Suggestion. Do not widen the contracts job, because it depends on the kyaloonAI checkout and its secret. Add a separate workflow with no path filter and no branch filter on `pull_request`:

```yaml
name: app-tests
on:
  pull_request:
  push:
    branches: [main]
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - run: npm run typecheck
      - run: npm test
      - run: node scripts/comment-lint/cli.mts ts --all
      - run: node scripts/comment-lint/cli.mts swift --all
```

The contracts job already proves that `npm ci` and vitest 5.0.3 work on `ubuntu-latest` with Node 22. The lockfile has the Linux bindings (`@rolldown/binding-linux-x64-gnu`, `lightningcss-linux-x64-gnu`, `@tailwindcss/oxide-linux-x64-gnu`). Fix C3-2 first, or this job is flaky from its first day. The last two steps close a second gap: the comment rule runs only in a local hook, and a worktree without `npm install` has no hook.

### C3-2 (warning). The full suite is not safe on a CI runner as is: the Swift parse tests and the comment-lint CLI tests use the default 5 s timeout

Location: `scripts/comment-lint/swift-comments.test.ts:36`, `scripts/comment-lint/strip.test.ts:98`, `scripts/comment-lint/cli.test.ts` (every `it`), `scripts/comment-lint/swift-comments.mts:20-35`, `vitest.config.mts` (no `testTimeout`).

Finding. These tests set no timeout. They spawn worker threads, `node` processes and `git` processes. Their time grows fast with CPU contention. In my runs they used up to 89% of the 5 s budget at low load on a 10-core Mac, and they failed in every run under load. The repo is private, so a standard `ubuntu-latest` runner has 2 vCPUs. That runner already needs 95 s for the `src/agent` subset alone. With the 37 to 54 s node 21 property tests in the same run, it has less headroom than my Mac.

Evidence [test]. Section 3 has the run table. The worst case at low load: in the quiet full run, `swiftComments > gives the same result on each parse` took 4456 ms of 5000 ms. The same test alone took 1084 ms.

Root cause of the Swift timeouts [test]. Each `swiftComments` call starts a new worker thread. The worker loads the 3.4 MB Swift grammar wasm. In one process, the first parse takes 65 to 89 ms. Every later parse takes about 1 s:

| Node flags | parse 1 | parse 2 | parse 3 |
|---|---|---|---|
| default | 67 ms | 1113 ms | 965 ms |
| `--liftoff-only` | 101 ms | 66 ms | 62 ms |
| `--no-liftoff` | 1115 ms | 1054 ms | 1302 ms |

So every parse after the first pays a V8 TurboFan compile of the grammar, about 1 s of CPU time. Under contention this cost grows past 5 s. The test with three parses pays it twice. An empty worker starts in 21 to 45 ms inside vitest, so the worker itself is not the cost.

Root cause of the CLI timeouts [test]. One `node scripts/comment-lint/cli.mts ts` run takes 0.4 s on an idle machine, because it loads `typescript`. Each CLI test spawns about 8 `git` processes and 1 or 2 CLI runs. The pre-commit tests run both CLIs, and the Swift CLI also starts workers. The tests took 1.6 to 2.6 s each in the quiet full run, and 7.3 to 13.6 s under heavy load.

Suggestion. Give the comment-lint files a timeout of 30 s (`describe(..., { timeout: 30_000 })` or `vi.setConfig({ testTimeout: 30_000 })` at the top of each file). Keep 5 s for the unit tests. Optionally, reuse one parser worker per process, or compile the grammar once, to remove the 1 s cost. Commit 4ed28e1 chose one worker per file, so check why before you change it.

### C3-3 (nit). Two more tests have a thin timeout margin in CI

- `src/agent/client/agentClient.property.test.ts:22` (node 21, already in CI). It took 37 s in the quiet run and 54 s under moderate load. It hit its 120 s timeout in the four-worker run under extreme load.
- `src/components/agent/agent-ui-model.test.ts:1035`, the C6 property "every button that a view shows as on acts". It took 514 ms in the quiet run and up to 3021 ms under load, against the default 5 s. It is the slowest node 22 test. If C3-1 puts it in CI, give it an explicit timeout.

## 2. Test truth in the G round

Mutation results [test]. Each row is one change in the scratch copy. The suite is `src/components/agent` plus `kit.test.ts` (326 tests, all green before the change).

| Mutation | What it reverts or breaks | Failing tests |
|---|---|---|
| `start_holds` | drop `holdsUser` from `startsSent` (A2-1) | 6, also the A2-1 property |
| `start_holds_ask_only` | wait only for a held ask, not for a free or stopped hold | **0** |
| `start_stored` | send the request stored at the tap (revert ae938cb) | 1, the example test only |
| `start_resume_user` | `!== 'agent'` to `=== 'unknown'` in `startsSent` | 0 (the same behavior) |
| `no_page_kept` | remove the `pageKept` step (A2-2) | 7 |
| `page_kept_agent_only` | stop a free hold only when the agent stops | 3 |
| `page_kept_watch_only` | stop a free hold only when the chat is not watched | **0** |
| `no_late` | no stopped hold for a late `user` reply (A2-3) | 1 |
| `free_reply_old` | free Take over reply sets a free hold directly (A2-4) | 1 |
| `holds_old` | the old `holdsUser` (a free hold counts only with a live chat) | **0** |
| `answered_keeps_hold` | an answer keeps a free or stopped hold | **0** |
| `touch_no_live` | a touch with no live chat makes a free hold | 11 |
| `no_resuming_frame`, `no_resuming_hold` | `presentationOf` keeps the user frame during a resume | 5 and 3, also the new property |
| `no_inert`, `no_inert_all`, `sheet_never_settles` | the pure sheet rules (B2-5) | 1, 2, 1 |
| AskSheet timer removed | the 300 ms settle never fires | **0** (285 tests and the typecheck) |
| `handing_back_off` | `handingBack` always false (B2-2) | 2 |
| `no_flush` | the fake does not flush pending echoes (A2-5) | 2 |
| `decline_missing_approval_approved` | a different answer for an approval with no approval (B2-6) | 1 |

The new example tests assert observable results: effects, the presentation, the banner, the control trace, the native ops and the sent settings. Each of them fails on its own mutation. The first new kit test fails when the flush goes away. The trace tests assert the exact log calls with a mocked `Date.now`, and they fail if a Release build gets a handler. The gaps follow.

### C3-4 (warning). No test covers the 300 ms inert rule with a clock. A card that never turns live passes the suite

Location: `src/components/agent/AgentAskSurface.tsx:149-153`, `src/components/agent/agent-ui-view.ts:329-353`, `src/components/agent/agent-ui-view.test.ts:417-460`.

Finding. The view tests call `sheetSettled` by hand. No test reads `SWAP_INERT_MS`, and no test runs the `setTimeout` in `AskSheet`. No test file imports `AgentAskSurface.tsx`, except `ui-guard.test.ts` as raw text.

Evidence [test]. I replaced the timer callback with `() => undefined`. All 285 tests in `src/components/agent` and `src/ui-guard.test.ts` pass, and the typecheck passes. In that build every swapped card stays inert. The sheet has no dismiss path, so the user cannot answer that ask until it aborts. The same holds for a wrong delay, a missing cleanup, or a timer keyed to the wrong ask.

Suggestion. Move the time into the pure state, for example `SheetState.liveAt: number | null` and `sheetLive(sheet, now)`. Then the component only schedules a render at `liveAt`, and a node test checks 299 ms and 300 ms with a fixed `now`. Today the node-only test setup cannot render the component, so the timer must leave the component to get a test.

### C3-5 (warning). The cap property misses a revert of ae938cb in 20 of 20 runs. Invariant 10 rests on one example test

Location: `src/components/agent/agent-ui-model.test.ts:1016`, `src/components/agent/agent-ui-reduce.ts:342-347`.

Finding. The property "every start effect ... carries a total limit within the task cap" needs a script that taps the 5000 INR Start, then gets a snapshot of the same Start with the 1150 INR cap, then gets the resume reply. The generator almost never builds that order.

Evidence [test]. With `start_stored` applied, the property failed in 0 of 20 runs with random seeds. It fails on the two seeds that ae938cb names (3 and 455730518). It passes on seed 265, the seed of the merge gate. The coverage probe over 1000 scripts (seed 11) finds one script that sends a cap other than the stored one. The decision log says the defect "made about 2 in 10 test runs fail". That rate does not hold for the final code. The only reliable guard is the example test at `agent-ui-model.test.ts` "a Start that waits while a later snapshot lowers the cap".

Suggestion. Add a dedicated property: a random Start, a random cap-lowering snapshot at a random point before the reply, then the reply. Or pin seeds 3 and 455730518 as fixed-seed runs of the existing property.

### C3-6 (warning). The A2-1 guard has no test for a free or stopped hold

Location: `src/components/agent/agent-ui-reduce.ts:337`, `src/components/agent/agent-ui-model.test.ts:988`.

Finding. The round-2 item asked that a Start wait while `holdsUser` is true. `holdsUser` is "a held ask or any hold". Every test of the rule uses a held login ask.

Evidence [test]. `start_holds_ask_only` changes the guard to `state.asks.some(isHeld)`. Then a Start can open its resume during a free or stopped hold and take the page. All 326 tests pass. The A2-1 property cannot see it: over 1000 generated scripts, only 1 reaches "a Start waits during a free or stopped hold". The property catches the full revert (`start_holds`) in 9 of 10 runs, because held-ask cases are more common (11 in 1000).

Suggestion. Add one model test with a free hold and one with a stopped hold, each with a Start in wait `mode`. Or bias the generator: after `free_take_over`, emit `start_tapped` and `consent_saved` with a higher weight.

### C3-7 (nit). The two B2-1 source guards prove little

Location: `src/components/agent/agent-ui-layer.test.ts:76`, `src/components/agent/agent-ui-layer.test.ts:80`.

Finding. The guards match source text. They pass on real regressions and fail on a harmless edit.

Evidence [test]. I applied each regex to edited copies of the two files:

| Edit | Guard result |
|---|---|
| `onPress={takeOver} style={spacer}` (props reordered, same behavior) | FAIL |
| `takeOver` sends `free_resume` | PASS |
| `spacer` height 0 | PASS |
| `{false ? <Pressable` (the target never renders) | PASS |
| a full-clip `Pressable` in the layer that calls a helper | PASS |

The real hazard of B2-1 is any touch target in the layer above the navigator. The action string is not the hazard. The commit message says so, and the device check is the real gate.

Suggestion. Delete the run screen regex, or test a pure `watchTargetOf(view)` that the run screen and the lab both use (see C3-13).

### C3-8 (nit). The `holdsUser` change of bab6bd5 has no test, because the generator keeps every chat known

Location: `src/components/agent/agent-ui-state.ts:404-406`, `src/components/agent/agent-ui-model.test.ts:817-818`.

Evidence [test]. `holds_old` restores the old definition. All tests pass. The old and new definitions differ only when a free hold exists and `liveChat` is null. The `chats` command always sets `chatIds: CHATS`, and `route` picks only from `CHATS`, so `knownChats` never loses a chat. The probe finds 0 such states in 1000 scripts. In the same way, `page_kept_watch_only` survives, because every halt snapshot in the tests also sets the task to null. The real client returns null for every task after a halt (`agentClient.ts:934`), so that half is defense in depth. Say so in the spec, or test it.

### C3-9 (nit). A2-4 has one example test and no generated case

Evidence [test]. The probe finds 0 scripts in 1000 where a free Take over reply hands the hold to an ask. `free_reply_old` fails only the example test. This is enough for a nit. It shows that the generator does not reach the reorders that G fixed.

## 3. Flaky tests

No node 22 test failed or timed out in any of my five full runs (393 tests in `src/components/agent`, `src/ui-guard.test.ts`, the two history tests, `kit` and `lab-worker`, in each run). Every failure was a timeout in a pre-existing test.

Other processes loaded the machine during runs 1 to 4 (Xcode git, a simulator, other reviewers). The load averages below are the 1-minute values at the start and the end of each run.

| Run | Load | Failed | Failing tests |
|---|---|---|---|
| 1, `npx vitest run` | 6.8 to 13 | 3 | strip "keeps Swift multi-line string content", swift-comments "same result on each parse", swift-comments "cannot fully parse" |
| 2, `npx vitest run` | 13 to 18 | 2 | swift-comments "same result on each parse", "cannot fully parse" |
| 3, `npx vitest run` | 18 to 31 | 5 | strip Swift case, and 4 of 6 swift-comments tests |
| 4, `--maxWorkers=4` | 31 to 300 | 15 | 10 comment-lint CLI tests (7.3 to 13.6 s), strip Swift case, 3 swift-comments tests, agentClient.property "exactly 100 issue commands" (120 s) |
| 5, `npx vitest run`, quiet | 5 to 7 | 0 | none, but swift-comments "same result" took 4456 ms and strip Swift took 3462 ms |

Causes:

1. The Swift tests: the per-parse worker and the 1 s TurboFan compile of the grammar (C3-2). This is the first test to fail as the load grows.
2. The comment-lint CLI tests: process start-up and the `typescript` load in each CLI run (C3-2). They failed only in run 4, with `--maxWorkers=4` and an extreme load. The worker count does not explain it. The load does.
3. agentClient.property: a CPU-bound property with a 120 s limit. It failed only under extreme load (C3-3).
4. No property failed on a weak seed. The opposite risk applies: C3-5 and C3-6 show properties that are too weak, not flaky.

## 4. Types and structure

No finding for casts: the node 22 production code has no `as` cast and no non-null assertion. No finding for copy: every user string in the node 22 views comes from `agent-ui-copy.ts` or `consent-notice.ts`.

### C3-10 (nit). Dead exports, and a barrel that serves tests

Location: `src/components/agent/agent-ui-frame.ts:3,7`, `src/components/agent/agent-ui-select.ts:217`, `src/components/agent/agent-ui-state.ts:38,50`, `src/components/agent/agent-ui-model.ts`.

- `WATCH_FRACTION`, `HIDDEN_PLACEMENT`, `PAYMENT_FLAGS`, `HANDOFF_FAMILY` and `APPROVAL_FAMILY` keep `export`, but no other file uses them. cf88242 removed them from the barrel only.
- 14 of the 56 barrel names have no production user: `startKey`, `ANSWER_TABLE`, `openAskOf`, `MAX_USER_MS`, `FEED_LIMIT`, `choicesOf`, `answerOf`, `startRequestOf`, `FamilyOutcomes`, `AnswerRule`, `Rule`, `AgentUiEvent`, `canChoose`, `HiddenPlacement`.
- The model test also imports `holdsUser` from `./agent-ui-state` past the barrel. So the barrel is neither the full test API nor the production API. Pick one rule.

### C3-11 (nit). A waiting Start stores a request that is never sent

Location: `src/components/agent/agent-ui-state.ts:228`, `src/components/agent/agent-ui-reduce.ts:320-347`.

After ae938cb, the reducer reads the `request` of phase `starting` with wait `consent` or `mode` only for its `chatId` and `toolUseId`. Its `settings` can be stale. A later reader can send `phase.request` again and bring back the cap defect. The model test at `agent-ui-model.test.ts` "a Start tapped while the user holds a login page waits" asserts this stale field (`request: B_REQUEST`). Also, the `request === null ? []` branch at `agent-ui-reduce.ts:344` is dead, because `withoutClosedStarts` already closed every such Start. If it ever runs, it leaves the Start in wait `mode` with no failure. Suggestion: type the waiting phases as `{ wait: 'consent' | 'mode'; chatId; toolUseId }` and keep `request` only for wait `worker`.

### C3-12 (nit). The code and N22-R52 state the Start resume rule in two ways

Location: `src/components/agent/agent-ui-reduce.ts:338`. The code opens a Start resume when `control.mode !== 'agent'`. N22-R52 and the 6d89736 message say "only from control `unknown`". The `start_resume_user` mutation shows that both agree on every tested trace, because `handedBack` runs first. Write `=== 'unknown'` so the code says what the spec says.

### C3-13 (nit). Rules that live in two places

- The decoded Start outcome: `agent-ui-select.ts:183` maps `contract_mismatch` to `gone` inline. `agent-ui-view.ts:144-148` (`DECODED_OUTCOME`) maps it again for the unavailable card.
- The Watch take-over target: `RunScreen.tsx:62,68` renders it only when `STATUS_RULES[status].watch` (a copy of `watchedStatus`). `AgentLab.tsx:121-125` (`LabWatchTarget`) always renders it and uses only `canTakeOver`. The source guard covers only the run screen.
- `BANNER_COPY` has a hand-written type that lists its six keys again (`agent-ui-copy.ts:82`). `as const satisfies Record<string, string>` removes the second list.

### C3-14 (nit). Names that lie

- `openAskOf` returns an ask or an answer to send at once (`agent-ui-state.ts:162`). Callers test `'tool' in ask`. A name such as `askOrAnswerOf`, or a tagged result, says what it does.
- `Banner.handingBack` is true only for the resume of a held ask. A free Close or a hand-back resume shows no banner. The name suggests every hand-back.

### C3-15 (nit). Commit messages that do not match their diffs

- 391f1ac `fix(agent-client)`: the diff changes only the test fake and tests. The type is `test`.
- 9e7311b `fix(agent-ui)`: the message says no reachable input used the old branches. So it is a refactor, and it also adds a new behavior (a `declined` answer at once) for an input that the client boundary rejects.
- ae938cb: the message credits the property and names two seeds. It does not mention the new example test, which is the only reliable guard (C3-5).
- 6d89736: "A Start resume opens only from control `unknown`". The code says `!== 'agent'` (C3-12).

8ce8f1f says "No behavior change". The diff confirms that.

## 5. The spec rows N22-R52 to N22-R62

### C3-16 (warning). N22-R53 says "the page stays with the user until Close". An answer during a free or stopped hold hands the page back with no Close

Location: `src/components/agent/agent-ui-reduce.ts:94-100` (`answered`), spec line 1790 (N22-R53), spec line 1189 (row A10).

Finding. `answered` calls `withHold(rest, null)` whenever the mode is `user`. This drops a free or a stopped hold. Then `handedBack` opens a hand-back resume in the same reduce. A listing or approve ask, or a payment ask in `asking`, can open during a free hold (`TAKES_USER_HOLD` is false for them). An answer to it takes the page from the user. Row A10 does not mention the hold. N22-R53 says one rule holds.

Evidence [test]. The probe `probe-free-answer.json`: Watch, free Take over, reply `user`, a `confirm_listing` ask opens (the sheet shows over the take-over frame), and the user taps Use this listing. Effects: `[{ type: 'resume', seq: 2 }, { type: 'answer', ..., decision: 'user_accepted' }]`. After the reduce, the hold is null, the owner is `handback`, the presentation is `watch` and the banner is null. The mutation `answered_keeps_hold` keeps the hold, and all 326 tests pass, so no test decides this behavior. The generator reaches it often: over 1000 scripts, 28 transitions end a free or stopped hold with `choose` (19 of them with a hand-back resume). A property for the R53 rule ("a free or stopped hold ends only by `free_resume` or a native `agent` mode") fails on the current code.

Suggestion. The owner decides which rule is right. Then state it in row A10 and N22-R53, and add that property.

### C3-17 (nit). N22-R54 says "the browser layer has no touch target in Watch". During the resume of a held ask, it has the banner

Location: `src/components/agent/agent-ui-select.ts:128-130`, `src/components/agent/AgentBrowserLayer.tsx:100-104`.

Evidence [trace]. `bannerOf` returns the ask banner with `handingBack: true` while the resume of that ask runs. `presentationOf` already shows `watch` then, if the route chat is watched. The model test "banner: while the resume of a held ask runs" asserts exactly this state (`presentation: 'watch'`, banner with `enabled: ['cannot', 'end']`). The layer renders the banner above the navigator, with live buttons, over the top of the Watch clip. The window is short (the resume call). It is the same class of target that B2-1 removed.

### C3-18 (nit). The spec body and the invariants still describe the old code, and ae938cb has no row

- Invariant 10 (spec line 1673) says "Enforced by: `startRequestOf` in paise". After ae938cb the guard is also the send-time rebuild in `startsSent`. No reconciliation row records ae938cb. Only the decision log does. It is the only safety-invariant fix in the range.
- Invariant 18 (line 1681) says "`frameOf` reads `layer.resuming`". That field is gone (N22-R59).
- Line 316 still says `frameOf(layerOf(state), ...)`. Line 1310 still defines `layerOf`. Lines 1186 and 1279 still say `choicesOf(state, ask)`.
- The normalization block (lines 1263-1272) has the old `holdsUser` and no `pageKept` and no Start pass.
- Rows S5 (line 1237) and M11 (line 1205) do not point to N22-R52 and N22-R57. M11 still says "hold `free`" with no chat. N22-D19, for example, says "changed by N22-R29". These rows need the same back-pointer.

### Row by row

| Row | Matches the code | Note |
|---|---|---|
| N22-R52 | Yes in behavior | The code says `!== 'agent'` (C3-12). The property cannot see a free or stopped hold (C3-6). S5 has no back-pointer. |
| N22-R53 | Partly | The `pageKept` step, the stopped hold for a late `user` reply, `holdsUser` and the take-over frame match. "One rule holds" is false for an answer (C3-16). |
| N22-R54 | Partly | The layer has no Watch pad. The hand-back banner is a target in Watch (C3-17). The source guards are weak (C3-7). |
| N22-R55 | Yes | `handingBack`, one line, no notice, exits on. |
| N22-R56 | Yes | The 300 ms timer has no test (C3-4). |
| N22-R57 | Yes | M11 is not updated (C3-18). |
| N22-R58 | Yes | One queue, flush at each mode call, `touchAfterReply`, `held()` counts the queue. |
| N22-R59 | Yes | Dead exports stay in the modules (C3-10). Invariant 18 text is stale (C3-18). |
| N22-R60 | Yes | `HandoffAskInput`, `declined` at once, no `approval` copy. |
| N22-R61 | Yes | `write` is a stable `useCallback`, so `openLabChat` is stable. |
| N22-R62 | Yes | The store and the trace module use the `__DEV__` guard. I did not check the Release bundle grep. |

## Round-2 act-on items, from this angle

| Item | Status | Evidence |
|---|---|---|
| 1, A2-1 | PARTLY | The code is right. Tests cover a held ask only. `start_holds_ask_only` survives (C3-6). |
| 2, A2-2 and A2-3 | FIXED | `no_page_kept` fails 7 tests, `no_late` fails 1. R53 overstates the rule (C3-16). |
| 3, B2-1 | PARTLY | The pad is gone. The guards prove little (C3-7). The banner is a Watch target during a hand-back (C3-17). The iOS 26 swipe still needs the device. |
| 4, B2-2 | FIXED | `handing_back_off` fails 2 tests. |
| 5, B2-5 | PARTLY | The pure rules have tests. The 300 ms timer has none (C3-4). |
| 6, A2-4 | FIXED | One example test fails on revert. No generated case (C3-9). |
| 7, A2-5 | FIXED | `no_flush` fails the kit test and the A2 trace test. The touch switch has a kit test and a store test. |
| 8, A2-6 and B2-3 | FIXED | Dead exports remain outside the barrel (C3-10). |
| 9, B2-6 | FIXED | One model test, and the copy has no `approval` key. |
| 10, B2-4 | FIXED | `openLabChat` depends only on the stable `write`. |
| 11, first-tap traces | FIXED | The trace tests and the store choice-log tests assert the exact log calls. The device run is open. |
