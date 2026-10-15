# Node 21 interrogate verdict (2026-10-15)

Lead judge: parent session (Opus 5.5). Reviewers: A opus @high (13 findings), B opus @high (13 findings), C opus @xhigh (15 findings). Same prompt for all three (`.audit/interrogate-prompt.md`). App HEAD `7296da7`, Worker `bf0305a..2602a70`.

No reviewer found a sequence that runs native `step` twice for one call key or sends two different result texts for one call. Reviewer A found one path that runs a step that nobody asked for (AO1).

## Intent

Node 21 builds the phone side of the agent loop on the existing per-chat socket. Each device call runs at most once and gets one stored result. The phone resends that result until the ack, across drops, redispatches, background, take-over and kills.

## Act on

Owner F1 (agent client, ledger, results; worktree `abhay/node-21-agent-client`):

- AO1. A live delivery runs a native step for a task the client already knows is final (A2, proven by a rig test). Guard `handleDelivery`, `runStep` (inside the native mutex) and `askControl`: a final task or another executor gets no native call and no UI ask.
- AO2. The phone `[last]` section pushes a valid native page near the 16,000-unit cap over the limit, so `ok` clicks go out as `outcome_unknown` (C1 and B3, proven by probe). Keep the native statuses: shrink the page in TS if the contract allows it, else reserve units in Swift.
- AO3. The agent claims MCQ answer errors (`invalid_tool_result`, `result_conflict`) that name a user turn, so the user turn hangs 180 s (C3 and B2, proven by probe). Claim only: an error with `request_id`, an error whose `turn_id` is a submission sent on this link, or an error with no `turn_id` and a buying-only code.
- AO4. A held chat can stay held forever (C4, B6, A5, proven by probe). `recovering` clears at the first ready connection of the chat, with or without an agreement. Owed rows hold or reopen a chat only while they are younger than `RECENT_CHAT_MS`. The prune also deletes unsettled rows older than `LOCAL_RECORD_RETENTION_MS`.
- AO5. The hello advertises a buying-ready executor before any UI can answer (C6). `hello()` returns null at once until `attachUi` has a port.
- AO6. A delivery for this executor and connection that the client cannot run (contract hash mismatch) gets no result while heartbeats keep the Worker wait alive (B5). Store a `rejected` result (`contract_mismatch`), or `cancelled` for a control tool.
- AO7. `start()` can wait forever, and a refused resend can report `refused` while the ledger says `started` (A7). Hold the chat while a Start is pending. Route the refusal through the key queue and ignore it when the row is claimed. Give `start()` a deadline that resolves `unavailable`.
- AO8. `cancelStart` accepts any `toolUseId`, so a stale Cancel stores a frame that the Worker closes the socket for on every link (C7). Return `unavailable` unless a pending Start exists for the key or `task.pending` names the key with phase `start`.
- AO9. Agent code runs inside the socket handler with no guard (C8). `receive` catches, halts and returns `pass`.
- AO10. A halt is invisible (C9). `halt` calls `notify()` and replaces each ready link, so the next resume carries no hello.
- AO11. An unacked result on a half-open socket waits until a drop or a foreground (A8). Add an ack timer: no settle within `ACK_TIMEOUT_MS` on a live link calls `link.replace('ack_timeout')`.
- AO12. No release holds schema v1 yet, so fix it now (C11, A11, B4, C12). Drop the `settled IN (...)` list from the `CHECK`, because the contract owns those values. Drop the redundant partial index. Run `ROLLBACK` when a migration statement fails. Do not cache a rejected `openDatabaseAsync`. Set `PRAGMA secure_delete = ON`, and checkpoint the WAL after `forget()`.

Owner F2 (session, registry, production host, lab; worktree `abhay/node-21-fix-session`):

- AO13. One merchant cookie store for every account on the phone (A1, B1, C2: all three reviewers). User B's agent can act in user A's store login. Key the data store ID by user. Sign-out forgets the key. Remove the old `WKWebsiteDataStore` if the native module has a call for it. The lab uses its own data store ID and mounts no view when it is blocked.
- AO14. A connection that opened without the hello never gets it (A3, C5, B9). When the agent becomes ready, the registry replaces each ready connection of that user that has no hello.
- AO15. For AO4, the session passes every ready `resume_complete` to the agent when the connection has an agent, with or without a hello. A link without an agreement never sends (the agent keeps `ready: false`).
- AO16. A held chat with no turn must never call `onAuthFailed` (no sign-in redirect without a user action), and the foreground replace must not drop a connection while a user turn is open (A9).
- AO17. The hidden `AgentBrowserView` is hidden from accessibility and takes no touches until node 22 brings it to the front (B8, A10). `closeSession` on a held chat aborts the open user turn (C14). The lab Worker listens on `127.0.0.1` only (A12, B11, C13).

## Consider (owner calls, not in this round)

- The ledger file is in `Documents/SQLite`, which iOS backs up to iCloud. A restore copies the executor ID to a second phone (B4). Excluding the file from backup needs a native call or a file API. The executor clone hazard is already in the PR text.
- A refactor of `agentClient.ts` into a row classifier with one answer path and separate Start and link modules (C10). The behavior is right, and the deslop pass may take part of it.

## Noted

- The design table still says device tools get `tool_use_start` at one row (C15). Reconciliation item 1 already corrects it. The parent fixes the row.
- `fake-worker.ts` is 1,008 lines (C15). It is test code.
- Duplicate dispatch tables in `agentClient.ts` (A13, B12). The deslop pass looks at them.

## Dismissed

- A9 asks to remodel the reason to stay connected as explicit state. The two concrete behaviors go to AO16. The remodel is a preference with no shown defect.
- B13 says agent-opened chats replay their whole history. The session drops replay with no turn, and the replay is bounded by the chat size. AO4 limits which chats reopen.

## Agreement map

All three reviewers agree on the shared merchant store (AO13), the held-forever chat (AO4), the missing hello upgrade (AO14) and the lab Worker interface (AO17). Two agree on the `[last]` overflow (AO2) and the MCQ error claim (AO3). A alone found the final-task step (AO1) and proved it, so it is act-on. C alone found the hello-before-UI issue (AO5) and the stale Cancel (AO8). The pattern: the core exactly-once logic held under three attacks. The faults sit at the edges: account isolation, liveness of held chats, and the agent's effect on ordinary chat.
