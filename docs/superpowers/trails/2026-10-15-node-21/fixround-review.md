# Node 21 fix round: second review (2026-10-15)

Reviewer: second, independent reviewer (Opus 5.5). Code under test: the scratch worktree `abhay/node-21-mutate`, detached at `0a6e1a0`. The fix round is `7296da7..85b04bd`.

Method:

- Each fault was planted alone, then restored with `git checkout`. The worktree shows no tracked change at the end.
- The script ran the targeted test files first. When they passed, it ran the full set: `src/agent/client src/lib/chat src/agent/browser src/agent/lab src/sign-out.test.ts` (783 tests). `FC_SEED=20261015` for the property tests.
- Script: `<scratchpad>/R2-mutate.py`. Raw results: `<scratchpad>/R2-mutate-out.jsonl`.
- Probes for the findings: `<scratchpad>/zz-r2-probe.test.ts`, `zz-r2-dcs-probe.test.ts` and `zz-r2-missing.test.ts`. All of them pass on `0a6e1a0`. Each one passes only because the defect is there, or fails only under its planted fault.
- `<scratchpad>` is `/private/tmp/claude-501/-Users-abhaygodara-Documents-Projects-RealDose/e3698a1e-d0d2-4545-8d3f-b9ac0f921290/scratchpad`.

No path in the fix round runs native `step` or `loadUrl` twice for one call key. No path stores two result texts for one call key. The faults sit at the edges again: a Cancel that never settles, one Start load with no final check, a one-shot hello upgrade, and a native view that keeps the last account.

## Planted faults

Total: 51 faults. 44 CAUGHT, 7 SURVIVED. For the faults that the brief named (the nine judge faults and items a to l, with variants), 24 of 26 were caught. Faults X1 to X24 are extra checks of the other AO items.

| ID | Fault | Result | Catching test (first failure) |
|---|---|---|---|
| J1 | Re-execute on a redispatch (`observe_unknown` runs `perform`) | CAUGHT | delivery: "each neg-delivery case ... (neg-delivery-restart-unknown)", kill, Notion, property |
| J2 | Send before store | CAUGHT | delivery: "the store write comes before the send in the shared log" |
| J3 | Step before claim | CAUGHT | delivery: "a live delivery with no receipt claims, steps once, stores and sends one frame" |
| J4 | A new submission on resend (reconcile) | CAUGHT | reconcile: "a ready link sends each owed frame once, and a second resume_complete on the same link sends nothing" |
| J4b | A new submission on resend (`resend_cached`) | CAUGHT | delivery: "neg-delivery-duplicate-attach", "neg-delivery-cached-resend" |
| J5 | Send on a dead link | CAUGHT | Only property: "P1 to P5 hold for scripts ..." (seeded, and 2 of 2 random seeds). No deterministic test fails. |
| J6 | Settle on send | CAUGHT | ack: "an ack with another turn_id settles nothing" |
| J7 | Step again in the reconcile | CAUGHT | reconcile: "a receipt-only browser_step row of a live task observes and sends app_restarted (new process)" |
| J8 | No key queue for deliveries | CAUGHT | delivery: "neg-delivery-duplicate-attach", Notion: "100 random browser_step calls ..." |
| J9 | Load before claim | CAUGHT | start: "the grant claims the Start row before configureTask and loadUrl in the shared log" |
| a | No final check inside the native mutex in `runStep` | CAUGHT | delivery: "a step that waits on the native mutex runs no native step when its task turns final meanwhile" |
| b | No final check in `handleDelivery` | SURVIVED | None. The inner checks mask it on the `execute` path. Missing test, see F5. |
| c | `receive` claims a buying-only error that names a chat turn | CAUGHT | ack: "an error with code result_conflict that names a chat turn goes to the chat ..." |
| d | `hello()` with no UI port | CAUGHT | session: "hello returns null at once while no UI port is attached ..." |
| e | No `link.replace` in the ack timer | CAUGHT | ack: "an unacked result on a live link replaces the link after ACK_TIMEOUT_MS ..." |
| f | `cancelStart` acts for any `toolUseId` | CAUGHT | start: "a stale Cancel for a call that is not the open Start returns unavailable ..." |
| g | `send` on a link with no agreement | SURVIVED | None. Missing test, see F5. |
| h1 | No `secure_delete` | CAUGHT | ledger: "forget leaves no bytes of a stored frame in the database file or the WAL" |
| h2 | No WAL checkpoint in `forget` | CAUGHT | ledger: same test |
| i1 | `[last]` overflow with no trim (statuses go `outcome_unknown`) | CAUGHT | results: "a valid native click reply of 15957 units keeps its ok status ..." |
| i2 | `[last]` trim drops the native status lines | CAUGHT | results: same test |
| j1 | `owes()` holds for an owed row of any age | CAUGHT | ledger: "owes turns false 2 hours after the receipt of the owed row ..." |
| j2 | `holds()` keeps a recovering chat of any age | CAUGHT | session: "a recovering chat and an owed row stop holding their chats 2 hours after the row ..." |
| k1 | One data store key for every user | CAUGHT | dataStore: "gives two accounts on one phone two stores ...", sign-out: "stays for the other accounts on the phone" |
| k2 | Mount the loaded store for any user | CAUGHT | dataStore: "mounts the loaded store only for the account that loaded it" |
| l | A held chat with no turn calls `onAuthFailed` | CAUGHT | DCS agent: "a held chat with no turn never calls onAuthFailed after a second 4401 ..." |
| X1 | `halt` replaces no link (AO10) | CAUGHT | session: "a halt notifies the UI and replaces each ready link ..." |
| X2 | `receive` has no try/catch (AO9) | CAUGHT | session: "a UI listener that throws inside receive halts the client ..." |
| X3 | `start()` has no deadline (AO7) | CAUGHT | start: "start resolves unavailable not_ready after START_TIMEOUT_MS ..." |
| X4 | A Start refusal settles outside the key queue (AO7) | CAUGHT | start: "a refused resend of a Start whose grant is loading does not report refused ..." |
| X5 | `holds()` ignores a pending Start (AO7) | CAUGHT | start: "a chat with a pending Start stays held until the Start resolves ..." |
| X6 | The prune keeps old unsettled rows (AO4) | CAUGHT | ledger: "the prune deletes settled rows older than 7 days and unsettled rows ..." |
| X7 | No ROLLBACK on a failed migration (AO12) | CAUGHT | ledger: "a migration statement that fails rolls back ..." |
| X8 | expo-sql caches a rejected open (AO12) | CAUGHT | expo-sql: "a rejected openDatabaseAsync is not cached ..." |
| X9 | The session passes `resume_complete` only with a hello (AO15) | CAUGHT | DCS agent: "a hello that rejects sends the v1 resume, and the agent still gets the ready resume_complete" |
| X10 | The foreground replace ignores an open turn (AO16) | CAUGHT | DCS agent: "the foreground keeps the ready connection of a held chat while a user turn is open" |
| X11 | `closeSession` on a held chat does not abort the turn (AO17) | CAUGHT | binding: "closeSession on a held chat aborts the open user turn ..." |
| X12 | `refresh` never runs (AO14) | CAUGHT | session: "refresh runs once each time the hello turns available ..." |
| X13 | `refreshAgent` replaces during an open turn (AO14) | CAUGHT | DCS agent: "refreshAgent keeps a connection that already sent the hello ..." |
| X14 | A contract-mismatch delivery is dropped (AO6) | CAUGHT | delivery: "a delivery for this executor and connection with another contract hash gets rejected contract_mismatch ..." |
| X15 | No final check in `askControl` (AO1) | SURVIVED | None. Missing test, see F5. |
| X15b | No final check in `askControl` and `handleDelivery` | CAUGHT | delivery: "a control call that the client handles after a final task_state asks no UI" |
| X16 | `recovering` clears only on an agreement (AO4) | CAUGHT | session: "a v1 resume_complete clears recovering and keeps the link not ready ..." |
| X17 | A not-ready link keeps the old task (AO15) | CAUGHT | session: "a v1 resume_complete clears the task snapshot ..." |
| X18 | `start()` does not record the request ID | CAUGHT | start: "... a late grant then cancels the Start and loads nothing" |
| X19 | Sign-out keeps the data store key (AO13) | CAUGHT | sign-out: "is forgotten when the account leaves ..." |
| X20 | The hidden `AgentBrowserView` takes touches (AO17) | SURVIVED | None. No test covers `production.ts`. |
| X21 | The agent lab mounts a view while blocked (AO13) | SURVIVED | None. No test covers `AgentLab.tsx`. |
| X22 | The lab Worker listens on every interface (AO17) | SURVIVED | None. No test covers `worker.mjs`. |
| X23 | A final task snapshot does not end the Start (AO7) | CAUGHT | start: "a final task_state settles pending starts cancelled" |
| X24 | The ack timer does not watch later sends | SURVIVED | None. Missing test, see F5. |

## Findings

### F1. Warning. A Cancel that the Worker can never accept makes a reconnect loop every 20 s

Location: `src/agent/client/agentClient.ts:867-884` (`cancelStart`), `:323-339` (`watchAcks`), `:47-51` (`ERROR_SETTLEMENT`).

Finding: `cancelStart` checks only that the Start is open in the local snapshot. It does not check that the Worker can still take a Cancel. The Worker refuses some of these Cancels with `executor_mismatch` and never acks them. That error has no settlement, so the row stays owed. The new ack timer (AO11) then replaces the link 20 s later. The next ready link sends the row again. This repeats while the session lives in the foreground. `owes` holds the chat for 2 h. The ledger keeps the row for 7 days. Each replace during an open user turn makes a `rebuild` of that turn.

Evidence, sequence 1 (one phone):

1. The Worker issues `start_purchase_task` `tu_1_0`. The Start card shows.
2. The phone is offline. The user taps Cancel. `cancelStart` needs no live link. It stores `cancelled` and returns `cancelled`.
3. The Start wait expires on the Worker. The call closes, and it was never granted, so `call.executor_id` is null.
4. The phone reconnects. The ready-link reconcile sends the stored Cancel.
5. Worker `admitToolResult` calls `executorSubmitterAllowed`. `decideExecutorAuthorization` (`agent-contracts.ts:3735`) returns `deny` for a closed call when `original_executor_id` is null. The Worker sends `error executor_mismatch` with `turn_id` set to the submission ID (`W:src/durable-objects/chat-direct.ts:381`).
6. `onError` finds no settlement. The row stays owed. 20 s later the client calls `link.replace('ack_timeout')`. The flow goes back to step 4.

Evidence, sequence 2 (two phones): phone Y gets the grant. Phone X still shows `pending.phase = 'start'`, and the user taps Cancel on X. `validateToolResultForCall` fails at the identity stage, because the grant names Y. The Worker sends `executor_mismatch` and never accepts the Cancel. Then the loop of sequence 1 starts.

Probe P1: three ready links in a row each resend the same submission and each get `ack_timeout`. `holds()` stays true, and `settled` stays null. Probe P1b: `cancelStart` returns `cancelled` for a Start that the snapshot shows granted to another executor, and the frame fails identity.

Suggestion:

1. In `cancelStart`, return `unavailable` when `snapshot.start_grant` exists and `snapshot.executor` names another executor.
2. Settle a row locally as terminal when `executor_mismatch` names it and its task is final or its Start is closed. An alternative: bound the ack-timer replace per submission, for example once per process with back-off.

### F2. Warning. A Start load that waits on the native mutex has no final-task check (AO1 gap)

Location: `src/agent/client/agentClient.ts:560-573` (`loadStart`), `:592-598` (`handleGrant`).

Finding: AO1 added the final check inside the mutex for `runStep` only. `loadStart` takes the task and the context before it waits on the mutex, and it does not check again inside. A `loadUrl` to an `amazon_cart_add` target adds a pack. So a load for a task that the user ended adds a pack.

Evidence, sequence (probe P2):

1. Chat A runs a step. The native step is in flight and holds the client mutex for up to 30 s.
2. Chat B gets `task_start_granted`. `handleGrant` claims the row. `loadStart` waits on the mutex.
3. A `task_state` for B arrives with status `abandoned`. `endTask` queues a cancelled settle behind `handleGrant`.
4. The step in A ends. `loadUrl` runs for the abandoned task (`native.loads(request) === 1`). The client stores and sends `started`, and `start()` resolves `started`.

Suggestion: inside the `native(...)` callback of `loadStart`, check `taskOf(chatId, grant.task_id)` status `created`, the executor, and that the Start is not already final. If the check fails, return `CLOSED` and store `cancelled`, or close the row.

### F3. Warning. The hello upgrade (AO14) is one-shot and can be lost

Location: `src/lib/chat/stream/DirectChatSession.ts:168-173` (`refreshAgent`), `src/agent/client/agentClient.ts:210-214` (`offer`).

Finding: `offer()` calls `refresh` once, when the hello first becomes available. `refreshAgent` skips a connection that is not yet `ready`, and it skips a connection that has an open turn. Nothing calls it again later. A connection that read a null hello before `attachUi` then stays without a hello until its next renew (about 1 h) or a drop. Its `resume_complete` has no agreement. That clears `recovering` and the task snapshot, so the chat is not held. A receipt-only row of that chat does not get a reconcile. A live task on this phone gets no delivery and no heartbeat until its device wait expires.

Evidence:

- Probe P3: `preconnect`, then the hello resolves null, then the UI attaches and `refreshAgent` runs during the handshake, then the socket becomes ready. No replace comes in 60 s, and the resume carries no `agent`.
- Probe P4: a user turn is open, the UI attaches and `refreshAgent` runs, then `turn_end` arrives. No replace comes in 60 s.

The app-start race is plausible: `ChatProvider` preconnects the last chat while the ledger opens.

Suggestion: record on the connection that it went out without a hello while an agent existed. At `onResumeComplete`, and at the end of each turn, run `refreshAgent` again when `agent.hello()` would now give a value.

### F4. Warning. The native module keeps the last account's web view (AO13 gap)

Location: `modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/AgentBrowserController.swift:9,23-28,60-67`, `modules/agent-browser/ios/AgentBrowserModule.swift:49-52`, `src/agent/client/production.ts:33-61`.

Finding: the JS host now mounts one data store per account. But `AgentBrowserController.current` is set on attach and never cleared, and the controllers stay cached for each store ID. Every native call uses `current`. `NativeTaskContext` has no store ID. So while no view of the new account is attached, native calls run in the web view of the previous account, with its merchant cookies.

Evidence, sequence:

1. User A signs in. The host attaches A's view, and `current` is A's controller.
2. A signs out. The view unmounts, and `current` stays A's.
3. User B signs in. `loadUserDataStore` rejects, for example on a keychain error. The host logs `data_store_failed` and mounts no view.
4. B starts a task. `configureTask`, `loadUrl` and `step` go to A's controller, so they act in A's store login.

The same thing happens after the Debug browser lab attaches its view. The lab is not blocked while a production agent exists.

Suggestion: clear `current` when its view leaves the window, or when the view deinits. Better: pass the expected store ID into `configureTask` and refuse a mismatch with `no_view`.

### F5. Warning. Four guards of the fix round have no test (surviving faults b, g, X15, X24)

Location: `src/agent/client/agentClient.ts:675-680` (b), `:317` (g), `:455` (X15), `:336` (X24).

Finding and missing tests: each test below is in `<scratchpad>/zz-r2-missing.test.ts`. Each one passes on `0a6e1a0` and fails only under its own fault.

- g: "a step result that finishes while the chat link has no agreement is not sent on that link". Without the guard, the result goes out on a non-negotiated socket. The Worker closes that socket with 1008 (`W:src/direct/results.ts:121`). The session classifies 1008 as `invalid`, fails the open user turn ("The chat did not accept this message.") and does not reconnect.
- X15: "a control call whose task turns final while its claim is written asks no UI and sends nothing". Only `askControl` guards this window, because `endTask` runs before the ask registers. So a regression shows the user a sheet for an ended task.
- X24: "a result sent while the ack timer of an earlier, acked result runs still gets its own ack deadline". Without the re-arm, the AO11 stall comes back for every result sent while an earlier timer runs.
- b: "a pending redispatch with no receipt for a final task runs no native observe, sends nothing and settles task_final". Without the guard, the client observes the page and sends `outcome_unknown` for an ended task.

Suggestion: add the four tests.

### F6. Nit. `production.ts`, `AgentLab.tsx` and `worker.mjs` have no tests for AO13 and AO17 (X20, X21, X22)

The hidden view (`pointerEvents: 'none'`, accessibility hidden), the blocked lab mount and the `127.0.0.1` host survive any change. A render test of `AgentBrowserHost` and `AgentLab`, and a static check of the host string, would cover them.

### F7. Nit. `link.replace` drops a connection that has an open user turn

Location: `src/lib/chat/stream/DirectChatSession.ts:755-759`.

AO16 forbids this for the foreground replace. The ack-timer replace and the halt replace still drop it. With F1, this gives a `rebuild` of the open turn every 20 s.

### F8. Nit. `owes()` ages a row by `received_at`, not by the time of its stored frame

Location: `src/agent/client/ledger.ts:250-252`.

A control answer that the user gives more than 2 h after the receipt is stored and owed, but it never holds its chat. Only a live task keeps the chat held.

### F9. Nit. The AO12 "do not cache a rejected open" has no consumer

Location: `src/agent/client/agentClient.ts:194-204`.

`createAgentClient` opens the ledger once. A transient open failure gives `ledger = null` for the life of the agent. No hello goes out until the next bind. The expo-sql change alone does not bring the agent back.

### F10. Nit. The cross-account prune does not checkpoint the WAL

Location: `src/agent/client/ledger.ts:164`.

`openUserLedger` deletes the rows of other users with `secure_delete`, but it runs no `wal_checkpoint(TRUNCATE)`. `forget()` runs one. When a user did not sign out, that user's old pages can stay in the `-wal` file after the next user opens the ledger.

### F11. Nit. Refresh churn when the server does not advertise the agent

Location: `src/lib/chat/stream/DirectChatSession.ts:344`, `:170`.

`conn.hello` is null on every connection when `session_ready` has no `agent`, for example with the server gate off. Each `attachUi` transition then replaces every ready connection of the user, and each one comes back still without a hello. Keep an `advertised` flag and skip the refresh when it is false.

### F12. Nit. Small costs

- `requested` (`agentClient.ts:190`) grows for the life of the client.
- The `[last]` trim (`results.ts:235-271`) renders the whole observation once for each cut. That is linear in the number of items, about 16 k units for each render. A binary search on the cut count needs about log2(n) renders.
- The browser lab keeps the old shared key name `agent_browser_data_store_id`. So the pre-AO13 production store becomes the lab store. This affects Debug builds only.

## AO check

- AO1: Partly fixed. `runStep`, `handleDelivery` and `askControl` are guarded. `loadStart` has no check inside the mutex (F2). Two of the three guards have no test (F5).
- AO2: Fixed. The trim keeps the native statuses. Both trim faults are caught.
- AO3: Fixed. An error that names a chat turn goes to the chat (fault c is caught).
- AO4: Fixed. The age limits and the prune are tested (j1, j2, X6, X16).
- AO5: Fixed. `hello()` is null with no UI port (d is caught).
- AO6: Fixed. A contract mismatch stores `rejected contract_mismatch` or `cancelled` (X14 is caught).
- AO7: Fixed. The hold, the deadline and the queued refusal are tested (X3, X4, X5, X18, X23).
- AO8: Partly fixed. A stale tool ID is refused. A Cancel for a Start granted to another executor, or already closed, is stored and loops (F1).
- AO9: Fixed (X2 is caught).
- AO10: Fixed (X1 is caught).
- AO11: Fixed, but it adds a regression. A permanently refused row now makes a reconnect every 20 s (F1). The re-arm half has no test (X24).
- AO12: Fixed as written. The non-cached open has no retry consumer (F9). The cross-account prune has no checkpoint (F10).
- AO13: Partly fixed. JS uses one store for each account, and sign-out forgets the key. The native `current` controller still points at the last account (F4). The lab mount has no test (X21).
- AO14: Partly fixed. The upgrade fires once and is lost for a connection that is still connecting, or that has an open turn (F3).
- AO15: Fixed (X9, X17 are caught).
- AO16: Fixed (l, X10 are caught). The agent replaces can still drop an open turn (F7).
- AO17: Fixed in code. `closeSession` abort is tested (X11). The hidden view and the lab host have no tests (X20, X22).
