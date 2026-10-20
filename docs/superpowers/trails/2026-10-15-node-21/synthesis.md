# Node 21 arena synthesis

Date: 2026-10-15. Picker: parent session (Opus 5.5). Cross-judge: Opus 5.5 at high effort, `.audit/arena/judge.md`.

## Base

Candidate 3 ("the agent rides the chat session"). The judge and the parent agree.

Scores from the judge: C1 24, C2 23, C3 24 of 30. The tie breaks on fit and on the one-way door. C3 is the only design that handles the cold launch (`ChatProvider.tsx:172-176`), the `endTurn` reconnect clear, retry past three tries and the submission `turn_end`. It has the smallest schema, and its tests run the real SQL on `node:sqlite` (the judge ran a probe under vitest 5.0.3 on Node 22.23).

The C3 breaks are local holes. The C1 and C2 costs are structural: C1 puts native op sequencing inside a reducer (high reader load), and C2 puts process mechanics (`boot_id`, `version`, `work_json`) into the one-way schema and holds a chat queue for up to 30 minutes.

No candidate can run a native step twice for one call key.

## Changes to the base (all accepted)

1. Receipt before every result. `storeFrame` becomes an insert-if-absent upsert that also writes the receipt. A Start cancel before the grant and `recoverStart` then store and send `cancelled`. Test: Cancel before the grant sends one `cancelled` frame and gets an ack.
2. Prune only settled rows (`AND settled IS NOT NULL`). Node 06 design line 599.
3. No swallowed handler errors.
   - A ledger write error halts the client until the next launch (fail-stop, graft from C1). No native call and no send follow in that process.
   - A rejected UI ask stores and sends `cancelled` at once.
   - A `loadUrl` error after the Start receipt sends `started` with the unavailable page (the C3 ladder), so the model observes.
4. `production.ts` stays out of the static import graph of `chat-api.ts`. `app/_layout.tsx` injects the agent factory into `chat-api.ts` (the `setChatAuthFailedHandler` pattern, `chat-api.ts:15-19`).
5. `ControlAnswer` derives from the contract result types (`ConfirmListingResult['decision']` and the others). No hand-listed enum values.
6. One native mutex across all call keys for `configureTask`, `observe`, `step` and `loadUrl`. Per-key queues stay for the ledger logic.
7. Unit 9 of C3 (idle run events and their render) is out of node 21. Node 22 owns the display of the driving run. Node 21 keeps only the per-action event that the Notion step 7 names: `AgentControls` exposes the latest step outcome per chat (status line and per-action statuses), derived from the stored result.
8. `owed` is not a hand-refreshed cache. `holds(chat)` reads one in-memory set that only the ledger wrapper writes, in the same code path as the SQL write that changes it, or the design drops it and asks the ledger. The implementer picks the smaller one and states it.

## Grafts

From C2:
1. On every ready link, reconcile every unclosed row of the chat, not only rows with a stored frame. Use the C2 planner table as the spec, cut to the C3 columns:
   - stored frame, not settled: send it (once per link).
   - receipt only, task of the row not final, no handler of this process holds the key: observe and send `outcome_unknown/app_restarted` for `browser_step`, re-ask the UI for a control tool, `cancelled` for a Start.
   - receipt only, task final: settle nothing, send nothing, keep the row until prune.
   The per-key queue gives "no handler of this process holds the key" for free, because the reconcile job runs after any in-flight handler of that key.
2. The kill-at-every-write test. Run one call, count its SQL writes N. For each k in 0..N, kill after write k (the SQL port throws from then on), open a new client on the same `node:sqlite` file, heal, check the properties.

From C1:
1. The test command language (`issue`, `reply`, `lose_ack`, `drop_socket`, `reconnect`, `kill {afterWrites}`, `touch`, `background`, `answer`) and the properties P1 to P5, run by fast-check over the C3 shared ordered log of SQL statements, native calls and sends.
2. The SQL guard shape: the upsert refuses a changed input and a changed frame in its `WHERE` clause. A refused write halts the client, with a test.

## Worker fix (D2)

One rebind of the live task of the resuming executor at every negotiated resume, placed before `handleDirectResume` reads the task snapshot (C3 order, so `resume_complete.task` names the new connection). The Worker owner then checks whether the per-call rebind inside `redispatchPending` is still needed. If the existing tests at `kyaloonAI:tests/direct/agent.test.ts:57-117` pass with the task-level rebind alone, delete the per-call rebind and the `rebindExecutor` hook (C2 subtraction). Name in the PR that a cloned install with the same executor ID (iCloud restore) now takes the binding on every resume, not only when a call is open.

## Rejected

- C1 reducer core: a second in-memory copy of each row and native op sequencing in the reducer. High reader load for no extra guarantee over SQL guards plus per-key queues.
- C2 `boot_id` and `version` columns: process mechanics in a one-way schema. The per-key queue answers `same_process`.
- C2 chat-wide queue: holds acks and task snapshots for up to 30 minutes behind a UI ask.
- C2 heartbeat inside `DirectChatSession`: the heartbeat rule reads task state, which only the agent owns.
- C1 and C2 `signIn` after `closeAllSessions`: misses the cold launch.

## Dropouts

None. Three runners finished.

## Verification of the synthesis

Pending. The spec writer folds this note into the design doc. The judge already searched each design for a double step. The interrogate panel runs on the built code.
