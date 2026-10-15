# Node 21 arena: cross-judge report

Judge: Phase C cross-judge. Read only. Sources: `brief.md`, the context doc (sections 7 and 8), the design red flags, the three candidates, and the code in both worktrees.

## 1. Facts checked in the code

1. `DirectChatSession.onMessage` sends every `error` frame to `onErrorFrame` before it checks the phase (`DirectChatSession.ts:291-294`). So an agent tap must sit before that branch. All three candidates put it there. C1 taps in `onErrorFrame` callers, C2 and C3 tap in `onMessage` for a ready connection only.
2. Replay frames arrive in phase `resuming` and go to `onResumeFrame` (`:333-343`). `onResumeComplete` sets `phase = 'ready'` and then returns early with no turn (`:345-360`). All three hook the ready event before that return. C2 and C3 never let replay reach the agent. C1 routes replay as `source: 'history'`, which gives `display_only`. All three avoid replay execution.
3. `endTurn` clears the reconnect timer and `reconnectDue` (`:681-687`). After three failed retries with an open turn, `failTurn` calls `endTurn`. Only C3 changes `endTurn` and `scheduleRetry` so that a held chat keeps reconnecting after a failed user turn. C1 and C2 can leave the task chat disconnected after that event.
4. The Worker sends a `turn_end` with the submission ID after a `duplicate` or `late_recorded` ack (`kyaloonAI:src/durable-objects/chat-direct.ts:381-383`). It is harmless for all three. Only C3 names it.
5. The ChatProvider auth effect returns early on the first observation (`ChatProvider.tsx:172-176`). The C1 and C2 call sites put `signIn` after `closeAllSessions`, which runs only on an account change. So at a cold launch with a signed-in user, `signIn` never runs. C3 handles the first observation.
6. `preconnect` returns when a connection exists (`DirectChatSession.ts:158`). So a socket that opened without a hello stays without one until it drops.
7. Worker: `bindConnection` updates the task row (`kyaloonAI:src/buying/task-store.ts:90-94`). `grantedFrame` (`start-grant.ts:68-84`), `executorSubmitterAllowed` (`results.ts:148-159`) and `heartbeat` (`agent.ts:117-119`) all read that row. So one rebind of the task row on resume closes gaps 1 and 2. All three fixes do this.
8. Swift `configure` only replaces the task scope under the lock. It does not touch the occupant or the mode (`StepRunner.swift:94-97`). Calling it before each native call (C3) is cheap.
9. `node:sqlite` works under the repo's vitest 5.0.3 on Node 22.23 in the node environment. I ran a probe in the scratchpad: `STRICT, WITHOUT ROWID`, and `ON CONFLICT DO NOTHING` returned `changes` 1 then 0. It prints one `ExperimentalWarning`.
10. No test imports `src/lib/chat-api.ts` today. It already imports `expo-crypto` and `supabase` at load.

## 2. Scores

| Criterion | C1 reducer + shell | C2 WAL + reconcile | C3 rides the session |
|---|---|---|---|
| 1. Exactly-once | 4 | 5 | 3 |
| 2. Fit with code | 3 | 3 | 5 |
| 3. Depth and reader load | 3 | 4 | 4 |
| 4. Testability | 5 | 4 | 4 |
| 5. Durable data | 4 | 3 | 4 |
| 6. Scope | 5 | 4 | 4 |
| Total | 24 | 23 | 24 |

### C1 reasons

1. Exactly-once 4. Batch order `[write(receipt), native]` plus fail-stop and a write-once frame in SQL stop a double step. A Start row in `receipt` after a restart is never resolved (break C1-1).
2. Fit 3. The hook points are right and the session change is one optional dep. The cold-launch wiring never calls `signIn`, and `hello(userId)` waits for it, so `connect` can hang (C1-2). It misses the `endTurn` reconnect clear.
3. Depth 3. The public surface is small. But each operation splits across `reduce`, the effect interpreter, native tickets and a queue. The socket port has five methods that thread user, chat and connection IDs.
4. Testability 5. A pure synchronous `World` with `kill {afterEffects: k}` makes all three Notion tests direct, with no scheduler.
5. Durable 4. Key and version are right. The upsert `WHERE` refuses a stage regression, a changed input and a changed frame. No foreign key cascade, but `forget` uses one transaction.
6. Scope 5. The Worker fix is one function and one call. Node 21 only.

### C2 reasons

1. Exactly-once 5. Only `claim`, a compare-and-set on `version`, enters `running`. Only an insert writes `execute`. A `running` or foreign-boot `due` row is demoted, never resumed. The kill table covers every write. The Start recovery is correct.
2. Fit 3. The tap and the keep-alive are right. The cold-launch wiring misses `signIn`. `hello()` is synchronous and returns null before `signIn` resolves, so the task socket can open without a hello and stay so (C2-1). The heartbeat timer lives in the session.
3. Depth 4. One planner and one reconcile loop prove the rule once. The client keeps 14 private maps, and `lastRecord` and `submissions` copy ledger facts.
4. Testability 4. `fc.scheduler` world plus kill-at-every-write is strong but heavier. The planned `chat-api` test needs mocks for `expo-crypto` and `supabase`.
5. Durable 3. The key, the checks and the cascade are right. But `boot_id`, `version`, `work_json` and the `running` stage put process-local mechanics into the one-way door.
6. Scope 4. The Worker fix rewrites `redispatchPending`, deletes `rebindExecutor` and moves its tests. That is wider than needed.

### C3 reasons

1. Exactly-once 3. The primary-key insert is the claim, the per-key queue gives `attach`, and the frame is write-once. But a Start cancel before the grant stores and sends nothing (C3-1), and the prune deletes unsettled rows.
2. Fit 5. It handles the cold launch, `endTurn`, retry past three tries, the submission `turn_end`, error codes derived from the contract enums, and a link that exists only after a ready `resume_complete`.
3. Depth 4. The session port has three methods, and the ledger is eight guarded statements. `owed` copies a ledger query, and `ControlAnswer` lists enum values by hand.
4. Testability 4. The real SQL runs under vitest (fact 9). The kill test is less systematic than C1 or C2. `chat-api.ts` gets a static import of `production.ts`, which loads native modules.
5. Durable 4. It has the smallest schema, a cascade, `WITHOUT ROWID`, WAL and `synchronous = FULL`. The prune ignores `settled` (node 06 line 599).
6. Scope 4. The Worker fix is small but reorders `handleDirectResume`. Unit 9 (idle run events) reaches into node 22, though it is marked as an owner call.

## 3. Breaks found

I found no path in any candidate that runs a native step twice for one call key. I found no path that sends two different result frames under one stored submission. The breaks below lose a call for a time, send a result for the wrong input, or stall the client.

### C1

- **C1-1 Start stranded after a restart.** User taps Start. Row `requested` is written and `task_start` is sent. The grant arrives. `write(receipt)` lands. The app dies during `loadUrl`, or after it and before `write(result)`. On relaunch the row is `receipt` with idle `live`. `link_ready` resends only `requested` and `result` rows. No grant arrives again, so the "receipt, idle, cancel" row of the `granted` table never fires. `start` refuses because a row exists. The Start waits until the 10-minute Start wait expires and the task ends `expired`.
- **C1-2 Cold launch.** The app starts with a signed-in user. The auth effect returns at `ChatProvider.tsx:172-176`, so `signIn` never runs. `DirectChatSession.connect` awaits `agent.hello(userId)`, which resolves only after `signIn`. Every direct chat socket hangs, or, if `hello` resolves null, unacked results are never resent.
- **C1-3 D4 with a stored frame.** A delivery arrives under a known ID with a different input, and the row has a stored frame. C1 resends the old frame. The Worker checks it against the new input, and I04 likely fails, so the Worker acks `rejected` and burns the call. The author flags this as open question 3.

### C2

- **C2-1 Hello-less task socket.** The C1-2 cold-launch miss applies too. Even with `signIn` wired, `preconnectActive` (`ChatProvider.tsx:209-222`) can open the task chat before `signIn` resolves. `hello()` returns null, so the socket sends a v1 resume. `signIn` then calls `sessions.hold`, and `preconnect` returns because a connection exists. No redispatch and no resend happen until that socket drops or renews, up to about one hour.
- **C2-2 Conflict on an answered row.** A conflicting delivery arrives for an `answered` row whose frame has no ack yet. `learnDelivery` closes the row `input_conflict`. The phone stops resending. The Worker call waits 30 minutes for `no_response`. This differs from D4, which asks for an unknown result for the new input.
- **C2-3 Ask blocks the chain.** A control ask holds the chat chain for up to 30 minutes. A final `task_state` queues behind it, so the ask is not aborted when the task ends. The user's later answer goes out as a late result.

### C3

- **C3-1 Lost Start cancel.** The user taps Cancel on the Start card before the grant. `cancelStart` finds no row and calls `finish`. `storeFrame` is `UPDATE ... WHERE key AND frame_json IS NULL` and matches no row, so it stores nothing, and `send` gets no frame. The Start waits 10 minutes and the task ends `expired`. The same hole hits `recoverStart` after a kill between the `task_start` send and the grant, because the receipt is written only at the grant.
- **C3-2 Retention.** `DELETE FROM agent_call WHERE user_id = ? AND received_at < ?` deletes unsettled rows after 7 days. Node 06 line 599 keeps them until reconciled. The practical risk is low.
- **C3-3 Silent stall.** A UI ask rejects (sheet dismissed), or `loadUrl` throws. The handler throws, and `serial` catches and logs. The row stays a receipt with no frame. Nothing in the same process triggers it again until a reconnect. The heartbeat keeps the wait alive, so the call can stall until the 60-minute task clock. C1 and C2 leave a similar gap for a rejected ask.

### Worker fixes

All three fixes close gaps 1 and 2, because they rebind the one task row that the grant replay, the Start result check and the heartbeat read. None adds a stale-socket hazard. A rebind needs `att.agent.ready`, the same normalized executor ID, and a live task. Each socket resumes once, and the phone keeps one socket per chat (`replaceConnection` drops the old socket first). One hazard existed before and gets wider. A cloned install with the same executor ID (iCloud restore) now takes the binding on every resume, not only when a call is open. Name it in the PR. C3 reads `currentTaskState` after the rebind, so `resume_complete.task.executor.connection_id` names the new socket. That change is harmless and slightly better.

### vitest node environment

- C1: the core is pure, with no I/O imports. The shell tests use `MemoryLedger` and `FakeSocket`. Yes.
- C2: the memory durable and `fc.scheduler` run in node. The `index.ts` barrel re-exports `AgentBrowserMount` and `expoSqlDriver`. A test that imports the barrel would load native modules. Tests must import the internal files.
- C3: `node:sqlite` works (fact 9). `chat-api.ts` gets a runtime import of `createProductionAgent`, which loads `modules/agent-browser` at import. No test imports `chat-api.ts` today, but this blocks any future one.

## 4. Design red flags

### C1

- Split representation: `CoreState.calls` mirrors the ledger rows in memory. There is one writer, but there are two copies, and the disk copy lags inside a batch.
- Pass-through and temporal layering: `agent-client.ts` parses, posts, interprets and posts again (`native_done`, `ui_answer`). To follow one call, the reader must jump between the reducer and the interpreter.
- Information leakage: the session port threads `userId`, `chatId` and `connectionId` through all five methods. The buying error routing is split between `classifyFrame` in the shell and `buying_error` in the core.
- Importable internals: `core.ts` exports selectors (`submissionOwner`, `requestOwner`), and no boundary test exists.
- Hand-synced list: the `DeviceToolName` literal repeats the contract device tool list.

### C2

- Split ownership: the session owns the heartbeat timer and the foreground policy, and the client owns which task to beat (`need()`).
- Copies of durable facts: `lastRecord`, `submissions` and `sentOn` sit beside the ledger.
- Durable schema leaks process mechanics: `boot_id`, `version`, `work_json` and `running`.
- Hand-synced list: the SQL `CHECK (name IN (...))` repeats the device tool names.
- The barrel re-exports native-loading modules.

### C3

- Hand-synced list: `ControlAnswer` lists decision and outcome values by hand. Derive them from `ConfirmListingResult['decision']` and the other result types, as C1 does.
- Split ownership: `owed` caches a ledger query and is refreshed by hand after each store and settle.
- Mixed responsibility: `chat-api.ts` owns the agent lifecycle (`bindChatAgent`) and imports the production composition at runtime.
- Per-key queues let two keys run native calls at the same time. One device call per chat makes this rare, but a recovery observe for an old key can overlap a step and get `busy`.

## 5. Recommendation

**Base: candidate 3.**

Rationale:

1. Exactly-once is first in the rubric, and C2 is strongest there. But no candidate runs a step twice. The C3 breaks are local pseudocode holes with one-line fixes. The C2 costs are structural: process mechanics in the one-way schema, a chain blocked for 30 minutes, and hello timing.
2. C3 fits the code that exists. It is the only design that handles the cold launch, the `endTurn` reconnect clear, retry past three tries, and the submission `turn_end`. C1 and C2 both miss the cold launch, which makes the client dead or idle after the most common relaunch.
3. C3 has the smallest one-way door. The row is the state, the guards live in SQL, and no in-memory copy of a row exists. It tests the real SQL under vitest.

### Must change in the base

1. Write the receipt row before every `finish`. Do this in `cancelStart` and in `recoverStart`, or make `storeFrame` an insert-if-absent upsert. A test: Cancel before the grant sends one `cancelled` frame and gets an ack.
2. Prune only settled rows: add `AND settled IS NOT NULL`.
3. Do not swallow handler errors. A ledger write error halts the client until relaunch (graft from C1). A rejected UI ask stores and sends `cancelled` at once, so the call never stalls.
4. Keep `production.ts` out of the static import graph of `chat-api.ts`. Inject the agent factory from `app/_layout.tsx`.
5. Derive `ControlAnswer` from the contract result types.
6. Use one native mutex across all keys, not only per key, for `configureTask`, `observe`, `step` and `loadUrl`.
7. Drop unit 9 from node 21, or keep it only as a seam with no renderer, as C1 does with `onIdleEvent`.

### Grafts from C2

1. On every ready link, reconcile every unclosed row, not only rows with a stored frame. A receipt-only row from an older process gets observe plus an `app_restarted` unknown result at once, and a dead Start load gets `cancelled`. This removes the dependence on a redispatch that may never come. Use the C2 planner table as the spec.
2. The kill-at-every-write test. Run one call, count its writes N, then for each k kill after write k, reopen on the same `node:sqlite` file, heal, and check the properties.

### Grafts from C1

1. The command language of the test world (`issue`, `reply`, `lose_ack`, `drop_socket`, `kill {afterEffects}`, `touch`, `background`) and the properties P1 to P5, as the fast-check arbitrary over the C3 shared ordered log of SQL statements and native calls.
2. The SQL guard shape: an upsert that refuses a changed input and a changed frame in the `WHERE` clause, and a test that a refused write halts the client.
