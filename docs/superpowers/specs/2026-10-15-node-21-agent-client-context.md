# Node 21 context: the phone agent client

Date: 2026-10-15. Status: grounding document for the node 21 design arena. Read only. No decision in this file is final.

Sources read for this file:

- The app repo `kyaloon-app`, branch `abhay/node-21-agent-client`, cut from `origin/main` at `fdb9f79`.
- The Worker repo `kyaloonAI`, branch `abhay/node-14-browser-tools` at `bf0305a`. This is PR kyaloonAI#43. It is open and not merged.
- The node 21 Notion page: https://bedecked-ring-e12.notion.site/21-Phone-agent-client-socket-call-ledger-executor-3e90f33f442e8116b03cec68dc601a81 (state block of 2026-10-13).

Citation rules:

- A plain path is in the app repo. A path that starts with `kyaloonAI:` is in the Worker repo on the node 14 branch.
- `C:N` means line N of `src/agent/contracts/agent-contracts.ts` in the app. The same line N holds in `kyaloonAI:src/contracts/agent-contracts.ts`.
- The two contract files are byte-identical. Both have SHA-256 `7fe934b9…2921`. All files of the two contract folders are equal, `examples/` included. Both locks name hash `sha256:09043be24cefc11bac563a8326a9bacbb8ed95f290881639bb44591127d17076` (release 4). Node 14 makes no contract release.
- "Node 06 design" means `kyaloonAI:docs/superpowers/specs/2026-10-04-node-06-shared-contracts-design.md`.

---

## 1. Overview

Node 21 is the whole phone side of the buying-agent loop. The chat model on the Worker calls a device tool, such as `browser_step`. The Worker writes the call to its ledger, then sends one `DeviceDelivery` frame to the one socket that the task binds. The phone must run that call through the node 12 browser module once, store the result, and send one `tool_result`. The Worker answers with `tool_result_ack` after its durable commit. That ack is the end of the call. Node 21 must keep this "one call, one result" rule across socket drops, token renewals, Worker redispatches, app background and app kills.

Most of the protocol already exists as code. The contract file holds every frame schema and the two decision tables that matter most: `decideDeliveryHandling` (what the phone does with a delivery, I14) and `decideSubmission` (what the Worker does with a result, I13). The Swift module already emits release 4 statuses. The gaps are in the app glue. The direct socket (`DirectChatSession`) knows only "turns". It drops every frame outside an open turn, it does not reconnect an idle socket, and it has no way to send a frame that is not a turn. No ledger, no executor ID, no heartbeat and no executor exist. The Worker branch also has two rebind gaps that can strand a call or a Start after a reconnect (section 8).

---

## 2. Key Concepts

**DeviceDelivery** (C:3487-3498). The only frame that carries an executable device call. Shape: `{type:'tool_use', seq, block:{type:'tool_use', id, name, input}, agent:{task_id, executor_id, connection_id, contracts}, pending?: true}`. Its refinement (`checkDeliveredCall`, C:3477-3485) requires a device tool name and an input that parses for that tool. The Worker sends it only to the bound connection (`kyaloonAI:src/direct/agent.ts:36-65`). The four device tools are `browser_step`, `confirm_listing`, `request_handoff` and `stop_at_payment` (C:1046-1062). `start_purchase_task` is a `human` tool, not a device tool (C:1054).

**Pending redispatch.** After each negotiated `resume_complete`, the Worker sends each open, issued device call again with `pending: true` (`kyaloonAI:src/direct/agent.ts:86-105`, called at `kyaloonAI:src/durable-objects/chat-direct.ts:251`). The client cursor does not decide. The phone gets the call again even when it already saw it. `pending: true` means "you may have seen this call before". It never means "run it".

**The agent hello in resume.** The hello is not a frame. It is the `agent` field of the `resume` frame: `AgentResume = {type:'resume', last_seq, turn_id?, agent: AgentHello}` (C:3421). `AgentHello = {protocol: 1, contracts: ContractRef, executor_id: Uuid, task_id?}` (C:3417). The phone may send it only after `session_ready` carries `agent` (C:3420). The Worker does not read `task_id` (`kyaloonAI:src/direct/agent.ts:73-80`).

**session_ready.agent** (C:678, C:682-688). The Worker adds `agent: {protocol: 1, contracts}` only when `BUYING_AGENT_ENABLED` is `"true"` (`kyaloonAI:src/durable-objects/chat-direct.ts:144`). Today every environment sets it to `"false"` (`kyaloonAI:wrangler.jsonc:128`, `:224`, `:322`).

**executor_id.** One UUID per app installation and signed-in account (C:3416). It is an identifier, not a secret. The node 06 design says: "If local execution records are lost, generate a new ExecutorId" (node 06 design line 506). A new executor ID never takes over an existing task (`kyaloonAI:src/direct/agent.ts:94`).

**task_state** (C:3539-3540, `TaskState` C:1337-1371). A safe snapshot of the one task of a chat: `task_id`, `revision`, `status`, `spec`, `settings`, `executor`, `pending: {tool_use_id, name, phase, expires_at} | null`, `start_grant?`. The alarm sends it to buying-ready owner sockets (`kyaloonAI:src/buying/effects.ts:83-92`). `resume_complete.task` carries the same snapshot. Use `revision` to drop older snapshots. A `task_state` never commands execution (C:3539).

**task_start and task_start_granted** (C:3445-3454, C:3458-3470). The two-stage Start. The user taps Start, the phone sends `task_start`, and the Worker binds `executor_id` and `connection_id` to the task and replies `task_start_granted`. Only then may the phone load the merchant. A retry with the same `request_id` and body gets `replayed: true`.

**StepRequest vs the model BrowserStep.** The model sends `BrowserStep = {status_line, actions: Action[1..4]}` (C:1907). The native module takes `StepRequest = {task_id, tool_use_id, actions: NativeAction[1..4], deadline_ms 1000..30000}` (C:3891, C:3907). They differ. A model `navigate` or `new_tab` may carry `target_id` alone. A `NativeAction` with `target_id` must also carry `url` (C:3858-3874). The executor resolves the URL from the pinned `TaskSpec`. The executor also picks `deadline_ms`.

**StepResult** (C:2089-2101). The phone result of `browser_step`: the page snapshot fields, plus `source: 'phone'`, `tool_use_id`, `results: ActionResult[0..4]`, `rejected?`, `timings`, `takeover_ms?`, `screenshot_id?`. The Swift `StepReply` (C:3921-3928) is not a `StepResult`. Node 21 builds the `StepResult` and appends the `[last]` section (C:2963-2969).

**tool_result and tool_result_ack.** The phone sends `BuyingToolResultFrame` (C:3200-3212): `{type:'tool_result', turn_id: Uuid, tool_use_id, agent:{task_id, executor_id}, content:[{type:'tool_result', tool_use_id, content:[{type:'json', json}]}]}`. Here `turn_id` is a fresh client UUID, the submission ID. For a device result it is not a run ID. The Worker replies `tool_result_ack` (C:806-817) with `disposition: accepted | duplicate | late_recorded | rejected`. The contract says: "A successful WebSocket send is not an acknowledgement" (C:803).

**decideDeliveryHandling** (C:3832-3841, I14). The phone recovery matrix. Inputs: `source` (history or live), `pending`, and the ledger facts `{receipt, result, same_process, input_matches}`. Outputs: `display_only`, `execute`, `attach`, `resend_cached`, `observe_unknown`, `conflict`.

**decideSubmission and the digest** (C:3778-3803, I13). The Worker rule for a result. The digest is RFC 8785 JSON of `{executor_id, result, task_id, tool_use_id}` (`submissionDigestInput`, C:3652-3662). It leaves out the submission ID and the connection ID. A same-ID same-digest retry gets the stored disposition, with `accepted` turned into `duplicate` (C:3783). A same-ID other-digest retry gets `turn_conflict`. A new ID with the accepted digest gets `duplicate`. Other content for an accepted call gets `result_conflict`.

**Heartbeat** (C:3552-3553). `{type:'heartbeat', task_id}`. Send every `HEARTBEAT_INTERVAL_MS = 60_000` while in the foreground with a non-final task (C:3409-3410). The Worker renews each open device wait of the task to `now + 30 min`, at most once per `HEARTBEAT_MIN_GAP_MS = 20_000` (C:3412, `kyaloonAI:src/direct/agent.ts:108-128`). A heartbeat never renews the Start wait or the 60-minute task wall clock (`kyaloonAI:src/buying/transitions.ts:38`).

**The contract hash.** `sha256(canonicalJson({name, major, files}))` over every mirror file except the lock (`src/agent/agent-contracts.test.ts:20-30`). The app has no runtime constant for it. The value is only in `src/agent/contracts/contracts.lock.json`. The Worker imports the lock JSON (`kyaloonAI:src/direct/agent.ts:3`, `:68-70`). Agreement needs protocol 1 and an exact name, major and hash match (`decideAgentAgreement`, C:3688-3697). A mismatch keeps ordinary chat and gives no device calls.

---

## 3. How It Works

### 3.1 One device call, end to end

The diagram shows the target flow. The "node 21" boxes do not exist yet.

```mermaid
sequenceDiagram
    participant W as Worker ChatDO
    participant S as DirectChatSession
    participant R as Node 21 router
    participant L as Node 21 call ledger
    participant E as Node 21 executor
    participant B as AgentBrowser and Swift StepRunner
    W->>W: commitBatch writes call row, marks issued, opens 30 min wait
    W-->>S: agent_activity running (every socket)
    W-->>S: tool_use with agent (DeviceDelivery, bound socket only)
    W-->>S: turn_end reason waiting_tool
    S->>R: raw frame on a task path, not gated on an open turn
    R->>R: parse DeviceDelivery, check hash, executor_id, task_id
    R->>L: read record for user, chat, tool_use_id
    L-->>R: no record
    R->>R: decideDeliveryHandling returns execute
    R->>L: write receipt with input digest before any side effect
    R->>E: run BrowserStep
    E->>B: configureTask if needed, then step(StepRequest)
    B-->>E: StepReply
    E->>E: build StepResult, append [last], validate against the call
    E->>L: write result_json and submission turn_id
    E->>S: send BuyingToolResultFrame outside any turn
    S-->>W: tool_result
    W->>W: admitToolResult, decideSubmission, one transaction
    W-->>S: tool_result_ack accepted
    S->>R: ack
    R->>L: write ack disposition (the commit point)
    W-->>S: turn_begin with the same run id, next model step
```

1. The model returns a `browser_step` call. `commitBatch` inserts the ledger row, runs `admitDevice`, marks the call `issued` and enters a 30-minute device wait in one transaction (`kyaloonAI:src/llm/tool_loop.ts:265-325`). One device call at a time exists per chat (`kyaloonAI:src/llm/tool_loop.ts:172`).
2. `deliverBatch` sends `agent_activity` with status `running` to every socket, then calls `sendDeviceCall` to the bound connection (`kyaloonAI:src/llm/tool_loop.ts:339-345`). It ignores the return value. A failed send leaves the call open.
3. The attempt ends with `turn_end` and `reason: 'waiting_tool'` (`kyaloonAI:src/llm/run-outcome.ts:47-48`, `kyaloonAI:src/direct/broadcast.ts:104-116`).
4. The phone parses the frame with `parseContract('DeviceDelivery', frame)`. It checks `agent.contracts.hash` against its lock, `agent.executor_id` against its own ID, and `agent.task_id` against its task.
5. The router reads the ledger and calls `decideDeliveryHandling`. A first live delivery with no record gives `execute`.
6. The router writes the receipt before the first side effect (node 06 design line 594).
7. The executor maps `BrowserStep` to `StepRequest` and calls `createAgentBrowser(native).step(request)` (`src/agent/browser/agentBrowser.ts:57-68`). The wrapper validates the request and the reply with zod. It races a backstop of `deadline_ms + 70_000` (`src/agent/browser/agentBrowser.ts:34`, `:63`).
8. Swift `StepRunner.step` runs the actions in order under one occupant lock. It applies mode, deadline, background and cancel checks before each action. It runs the gate, the action, the settle and the stop rule. It observes once at the end (`modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/StepRunner.swift:142-178`).
9. The executor builds the `StepResult`. It appends `[last]` unless the page is withheld. It runs `validateStepResultForCall(call, result)` (C:2130-2145) and the frame schema.
10. The executor stores `result_json` and the submission UUID before the first send (node 06 design line 595). Then it sends the frame.
11. The Worker runs `admitToolResult` (`kyaloonAI:src/direct/results.ts:85-146`): ledger lookup, role, envelope, identity, submitter, digest, then one transaction (`decideAndWrite`, `:172-197`). A valid device result resumes the same run (`:214-219`).
12. The Worker sends `tool_result_ack` to the submitting socket only (`kyaloonAI:src/durable-objects/chat-direct.ts:379`). The phone marks the record acknowledged. The call is done.
13. The next attempt of the same run starts with `turn_begin` and the same `turn_id` (`kyaloonAI:src/llm/tool_loop.ts:107`). The phone has no open client turn for that ID (constraint 13).

### 3.2 The Start sequence

1. The user asks to buy. The model calls `get_buy_targets` (a RealDose server tool). Then it calls `start_purchase_task` with input `{}`. `admitWait` creates the task in `created` and pins `task_id` on the Start row (`kyaloonAI:src/buying/runtime.ts:137-153`).
2. The Worker sends the Start card as a plain `tool_use` with no `agent` to buying-ready sockets (`kyaloonAI:src/llm/tool_loop.ts:336`). The attempt ends with `turn_end` `waiting_tool`.
3. The next alarm sends `task_state` with `status: 'created'`, the `spec`, and `pending: {phase: 'start', name: 'start_purchase_task'}` (`kyaloonAI:src/buying/effects.ts:83-92`). The phone learns `task_id`, the targets and the caps only from `task_state` or from `resume_complete.task`. The Start card can arrive before the `task_state` that names its task.
4. The user taps Start (node 22 draws the card). The phone sends `task_start` with a fresh `request_id`, the `task_id`, the Start `tool_use_id`, its `executor_id`, the `contracts`, a `target_id` and `settings` within `spec.caps` (C:3445-3454).
5. `handleTaskStart` checks owner, ready socket, executor, hash, open Start, eligible target and caps. It reserves the UserDO lock and binds `executor_id` and `connection_id` (`kyaloonAI:src/buying/start-grant.ts:86-109`, `:134-168`). It replies `task_start_granted`, a replay with `replayed: true`, or an error frame. The error frame has `request_id` but no `turn_id` (`kyaloonAI:src/buying/start-grant.ts:126-132`).
6. The phone persists a receipt for `request_id` before it loads the URL (node 06 design line 535). It calls `configureTask(NativeTaskContext)` with the grant fields and the spec (C:3876). Then it calls `loadUrl` with the granted target URL.
7. The phone persists and sends the Start `tool_result` with `status: 'started'`, the grant `contracts`, the exact grant `settings`, the granted `target_id`, and a `page` whose host is in the target scope or is `UNAVAILABLE_URL` (C:3102-3106, C:3278-3295). Its `turn_id` is a fresh UUID. That UUID becomes the run ID of the driving run (`kyaloonAI:src/direct/results.ts:214-217`).
8. The ack is `accepted`. The task goes `running`. A new run starts with `turn_begin` under that UUID.

Before the grant, any buying-ready owner socket may answer `status: 'cancelled'` (C:3732-3734). After the grant, only the bound executor and connection may answer (C:3736-3738). A `contract_mismatch` result before the grant gets `executor_mismatch`, because an ungranted Start denies `submit_result` (C:3736).

Start recovery (node 06 design line 536): resend a cached `started` result unchanged. Continue an in-process first load once. After a process restart or a replayed grant with no receipt, do not load again. Cancel the Start and let the user review. Section 8 gap 2 shows that the Worker refuses that cancel after a reconnect.

### 3.3 Reconnect

1. Today `DirectChatSession` reconnects only while a turn is open. `lose` returns at once with no open turn (`src/lib/chat/stream/DirectChatSession.ts:474`). `connect` in the background sets `reconnectDue` only with an open turn (`:212-215`). `scheduleRetry` returns with no turn (`:548`).
2. Retries wait 1 s, 2 s and 5 s plus up to 25% jitter. After three retries the turn fails (`:55`, `:547-567`).
3. Token renewal replaces the socket about 60 s before `expires_at`, with up to 10 s of jitter (`:569-584`, `:635-638`). A 60-minute task and a one-hour token make one renewal per task likely.
4. A new socket gets a new `connection_id` in `session_ready`. The phone must send the resume within 15 s (`kyaloonAI:src/direct/attachment.ts:38`) or the Worker closes it with 4408.
5. `handleDirectResume` sends `resume_begin`, the replay frames and `resume_complete` with `agent` and `task`. In the same synchronous segment it calls `redispatchPending` (`kyaloonAI:src/durable-objects/chat-direct.ts:219-263`). So the rebind happens before the Worker reads any later phone frame.
6. Close codes: 4401 `auth_expired`, 4403 `not_owner`, 4408 `resume_timeout`, 1008 `invalid_frame`, 1009 `frame_too_large` or `too_many_frames` (`kyaloonAI:src/direct/frames.ts:23-27`). The app classifies 4401, 4403, 4429, 1008 and 1009 (`src/lib/chat/stream/direct-frames.ts:103-119`). It does not name 4408 and treats it as transient.

### 3.4 Redispatch

`redispatchPending` resends each open call that is `issued`, has `guard_verdict === 'allow'`, has the same `executor_id` as the hello, and belongs to a non-final task. It first rebinds the task to the new `connection_id` (`kyaloonAI:src/direct/agent.ts:92-103`). The phone then applies `decideDeliveryHandling`:

| Facts | Handling | What the phone does |
|---|---|---|
| `source: 'history'` | `display_only` | Show only. Never run. |
| live, no receipt, no `pending` | `execute` | Write the receipt, then run once. |
| live, no receipt, `pending: true` | `observe_unknown`, reason `recovery_without_receipt` | Do not run. Observe and report every action `outcome_unknown` (node 06 design line 610). |
| receipt, input differs | `conflict` | Never run a second action. No reply frame is defined (open question 4). |
| receipt and stored result | `resend_cached` | Send the stored frame again with the same submission UUID. Wait for the ack. |
| receipt, no result, same process | `attach` | Join the running execution. Start nothing new. |
| receipt, no result, other process | `observe_unknown` (reason `null`) | Do not run. Observe and report unknown. |

The Worker never redispatches a closed call. A result that the phone sent but that has no ack can belong to a call that the Worker already closed. So after each ready `resume_complete`, the phone must also resend each unacknowledged stored result on its own. I13 makes the double path safe: the same submission UUID and digest get the stored disposition (C:3781-3784).

### 3.5 Late result

1. With no result and no heartbeat renewal, the device wait lapses 30 minutes after issue or after the last renewal. `expireWaits` closes the call `no_response` (`kyaloonAI:src/llm/recovery.ts:79-117`).
2. The model gets a `ServerToolResult` with every action `outcome_unknown/no_response` and the note "Outcome unknown. Observe before any action." (C:2160, `kyaloonAI:src/llm/server-outcomes.ts:71-81`). The task becomes `expired`. The run gets at most two closing steps.
3. The Worker sends nothing to the phone about this, except a later `task_state` with `status: 'expired'`.
4. The phone sends its result as a normal `tool_result`. The Worker validates it, writes one model-only note, and replies `late_recorded` (`kyaloonAI:src/direct/results.ts:188-189`, `:237-247`). A late device result never starts a run and never revives the task. A second late result with the same digest gets `late_recorded` again. Other content gets `result_conflict` (C:3797-3802).

### 3.6 App kill and relaunch

1. Native state is in memory. The controller dictionary, the task scope, the mode and the occupant lock disappear (`modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/AgentBrowserController.swift:8-80`, `StepRunner.swift:94-97`). After relaunch, `step` and `observe` throw `no_running_task` until `configureTask` runs again (`StepRunner.swift:445-448`). The mode returns to `agent`, even if the user held control.
2. JS state disappears. No session exists until code opens one. Sessions are per `userId::chatId` (`src/lib/chat-api.ts:100-104`). The task chat may not be the active chat.
3. The ledger in SQLite survives. It is the only memory of which calls ran.
4. On relaunch the phone must load its `executor_id`, find records without an ack, open a session for each task chat, and send the hello. `resume_complete.task` gives the current status and `pending`. The redispatch arrives with `pending: true`.
5. A stored result gives `resend_cached`. A receipt without a result gives `observe_unknown`. The phone must configure the native task again before it observes. The WebKit data store keeps cookies (`src/agent/browser/dataStore.ts:10-17`), but the page itself is gone.
6. `LoadUrlRequest` is "Code-only: the granted initial URL or an authorized recovery. Never a retry of an uncertain cart-add" (C:3893).

### 3.7 App background

1. Swift. If the app is inactive before an action, that action is `not_run/not_sent` with detail `app_background`, and later actions are `not_run/after_failure` with detail `app_background` (`StepRunner.swift:45`, `:160-162`). If the app goes inactive during an action, that action becomes `outcome_unknown/app_backgrounded` (`StepRunner.swift:239-245`). The page content is `unavailable reason=loading` (`StepRunner.swift:440`).
2. Swift "inactive" includes `willDeactivate` (Control Center, notification shade, app switcher) (`modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/SceneObserver.swift:10-18`). JS `appLifecycle` counts `inactive` as foreground (`src/lib/app-lifecycle.ts:4-6`). The two can disagree.
3. `onBackground` clears the renewal, setup and turn timers. It does not close the socket (`src/lib/chat/stream/DirectChatSession.ts:586-604`). iOS can suspend the app and kill the socket. `onForeground` reconnects only with an open turn (`:606-623`).
4. The contract sends heartbeats only in the foreground (C:3409). A backgrounded phone lets the wait run from its last renewal. On return the phone reconnects, gets the redispatch, and resends any stored result. The Notion page says: "On return, re-observe before anything else."

### 3.8 User take-over

1. The first touch in agent mode sets the mode to `user` (`modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/AgentBrowserController.swift:49-52`). Only the native `resume()` sets `agent` again (`modules/agent-browser/index.ts`).
2. Swift checks the mode between actions only. The action in flight finishes. Each later action is `refused_user_control/user_control` (`StepRunner.swift:154-156`). The golden pair `StepReply.takeover.json` shows `ok, ok, refused, refused`.
3. In user mode the page is withheld: `observation: ''`, `withheld: 'user_control'`, no signals, default meta (`StepRunner.swift:432`). The `StepResult` must then have no `[last]` section (C:2979-2984).
4. `takeover_ms` is never set (`StepRunner.swift:177`).
5. D51 (Notion): in user mode, send nothing about the page to any server, except order capture (node 23). The withheld page meets this rule.

---

## 4. The Wire

All frames are JSON text on `wss://<origin>/v1/chat/ws?chat_id=<id>` with `Authorization: Bearer <jwt>` (`src/lib/chat/stream/direct-frames.ts:92-97`, `kyaloonAI:src/direct/request.ts:38-58`). A frame is at most 65,536 UTF-8 bytes (C:24, C:30). A socket may send at most 60 frames in 60 s (`kyaloonAI:src/direct/attachment.ts:39-40`). An unknown client frame type closes the socket with 1008 (`kyaloonAI:src/direct/frames.ts:258-259`).

### 4.1 Phone to Worker

| Frame | Exact fields | Schema | Accepted when | App today |
|---|---|---|---|---|
| `resume` with hello | `{type:'resume', last_seq, turn_id?: Uuid, agent:{protocol:1, contracts:{name, major, hash}, executor_id: Uuid, task_id?}}` | C:3417, C:3421 | Once per socket, within 15 s. Only when the gate is on. With the gate off, `agent` closes 1008 (`kyaloonAI:src/direct/frames.ts:234-243`). | Sends v1 resume only (`src/lib/chat/stream/direct-frames.ts:99-101`) |
| `tool_result` (device or Start) | `{type:'tool_result', turn_id: Uuid, tool_use_id, agent:{task_id, executor_id}, content:[{type:'tool_result', tool_use_id, content:[{type:'json', json}]}]}`. The three tool IDs agree (I01). | C:3200-3212. Payload by persisted call name: `StepResult` C:2101, `ConfirmListingResult` C:3118, `RequestHandoffResult` C:3144, `StopAtPaymentResult` C:3176, `StartPurchaseTaskResult` C:3102 | Only on a ready socket. On a v1 socket the `agent` key closes 1008 (`kyaloonAI:src/direct/frames.ts:200-214`). | Not built. `WorkerTurnFrame` has no `agent` (`src/lib/chat/stream/worker-frames.ts:15-26`) |
| `heartbeat` | `{type:'heartbeat', task_id}` | C:3553 | Only on a ready socket. Else close 1008 (`kyaloonAI:src/direct/frames.ts:246-250`). | Not built |
| `task_start` | `{type:'task_start', request_id: Uuid, task_id, tool_use_id, executor_id, contracts: ContractId, target_id, settings:{max_total_inr, auto_pick_address, auto_apply_coupon}}` | C:3445-3454 | Only on a ready socket, after the resume barrier (`kyaloonAI:src/direct/frames.ts:251-255`, `kyaloonAI:src/durable-objects/chat-direct.ts:197-206`). | Not built |
| `user_msg` | `{type:'user_msg', turn_id, content}` | C:586 | Refused with `tool_pending` while a wait blocks the chat (`kyaloonAI:src/durable-objects/chat-direct.ts:318-321`). | Exists (`src/lib/chat/stream/worker-frames.ts:66-81`) |
| MCQ `tool_result` | Same envelope without `agent`. `json` is a `HumanAnswer`. | C:636-643 | Any resumed socket | Exists (`src/lib/chat/stream/worker-frames.ts:50-63`) |
| `abort` | `{type:'abort', turn_id}` | C:3557 | Not accepted. Closes 1008. Node 10 owns it. | Must not send |

### 4.2 Worker to phone

| Frame | Exact fields | Schema | Producer | App today |
|---|---|---|---|---|
| `session_ready` | `{type, protocol:1, connection_id: Uuid, expires_at (unix s), agent?:{protocol:1, contracts}}` | C:678, C:682-688 | `kyaloonAI:src/durable-objects/chat-direct.ts:144-145` | `parseSessionReady` drops `agent` (`src/lib/chat/stream/direct-frames.ts:66-71`) |
| `resume_begin` | `{type, after_seq}` | C:691 | `chat-direct.ts:239` | Handled (`DirectChatSession.ts:324-331`) |
| replay frames | `tool_use` (display and human cards, Start card included), `agent_activity`, `block_end`. No `replay` field is ever set. | C:3523, C:3529, C:3536 | `kyaloonAI:src/direct/resume.ts:42-55` | Kept only with an open turn (`DirectChatSession.ts:342`) |
| `resume_complete` (agent) | v1 fields plus `agent: {status:'ready', contracts} \| {status:'contract_mismatch', contracts}`, `task: TaskState \| null` (null on mismatch) | C:3425-3442 | `chat-direct.ts:243-247` | `parseResumeComplete` drops `agent` and `task` (`direct-frames.ts:78-86`) |
| `DeviceDelivery` | `{type:'tool_use', seq, block:{type:'tool_use', id, name, input}, agent:{task_id, executor_id, connection_id, contracts}, pending?: true}` | C:3487-3498 | Live: `kyaloonAI:src/llm/tool_loop.ts:344`. Redispatch: `kyaloonAI:src/direct/agent.ts:102` | Becomes a `render` card (`worker-frames.ts:125-138`), then "Unsupported content type." (`src/components/chat/ChatScreen.tsx:86`). Dropped outside a turn. |
| Start card | `{type:'tool_use', seq, block:{type:'tool_use', id, name:'start_purchase_task', input:{}}}`. No `agent`. | C:3523 | `tool_loop.ts:336` | `render` card. Node 22 draws it. |
| `tool_use_start` | `{type, seq, tool_use_id, name}`. Also sent for device tools, to every socket. | C:773 | `kyaloonAI:src/llm/model-step.ts:241` | `render_start` (`worker-frames.ts:121-123`). Never executable. |
| `agent_activity` | `{type, seq, block:{type:'agent_activity', tool_use_id, name, label, status: running \| complete \| error}}` | C:720, C:3536 | `tool_loop.ts:342` | `agent_activity` event |
| `turn_begin` | `{type, turn_id: RunId, seq}` | C:756 | `tool_loop.ts:107` | Rearms the timer for the open turn only |
| `turn_end` | `{type, turn_id, seq, resume_seq, reason: completed \| waiting_tool \| aborted \| error \| limit}` on a negotiated socket | C:3543-3550 | `kyaloonAI:src/direct/broadcast.ts:104-116` | Ends the open turn for any `reason` (`DirectChatSession.ts:394-400`) |
| `tool_result_ack` | `{type, turn_id, tool_use_id, disposition, result_seq: number \| null, code?: 'invalid_tool_result'}` (`code` exactly when `rejected`) | C:806-817 | `kyaloonAI:src/direct/results.ts:133-140`, sent at `chat-direct.ts:379` | Dropped (`worker-frames.ts:220`) |
| `task_start_granted` | `{type, request_id, task_id, tool_use_id, executor_id, connection_id, contracts, target_id, settings, expires_at, replayed}` | C:3458-3470 | `kyaloonAI:src/buying/start-grant.ts:68-84`, `:161-166` | Dropped |
| `task_state` | `{type:'task_state', task: TaskState}` | C:3540, C:1337-1371 | `kyaloonAI:src/buying/effects.ts:83-92` | Dropped |
| `error` (buying) | `{type, code, message, turn_id?, request_id?, task_id?, tool_use_id?}`. Codes: chat codes plus `invalid_tool_result`, `result_conflict`, `task_busy`, `task_not_running`, `executor_mismatch`, `contract_mismatch`, `request_conflict`. | C:3570-3590 | Result errors carry `turn_id` = submission ID (`chat-direct.ts:380`). Heartbeat errors carry no ID (`chat-direct.ts:193`). Start errors carry `request_id` only (`start-grant.ts:126-132`). | `onErrorFrame` ends the open turn when `turn_id` is absent (`DirectChatSession.ts:430-447`) |
| `cancel_step` | `{type, task_id, tool_use_id}` | C:3561 | `kyaloonAI:src/direct/agent.ts:150`. No caller in node 14. | Dropped. Maps to `AgentBrowser.cancel` (C:3930). |
| `queued`, `pong` | `{type:'queued', turn_id, position}`, `{type:'pong'}` | C:3565, C:796 | No producer seen for node 21 | Dropped |

---

## 5. Status and Result Rules

### 5.1 Status table, rebuilt from the code

No mapping layer is needed. Swift emits the nine release 4 statuses (`modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/ContractTypes.swift:3-13`, C:1463). The wrapper rejects any reply whose status and reason break `STATUS_REASONS` (C:1467-1530) with `invalid_reply` (`src/agent/browser/agentBrowser.ts:97-118`). Paths below without a folder are under `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/`. Paths under `act/` are in `src/agent/runtime/act/`.

| Status | Reason | Detail | Source |
|---|---|---|---|
| `ok` | none | none, `load_incomplete`, `challenge_wait`, `offscreen_target`, `method:pointer`, `scrolls:N` | `StepRunner.swift:224`, `:423`, `act/targets.ts:60`, `act/pointer.ts:28`, `act/scroll.ts:135` |
| `ok` | `re_resolved` (needs `ref_hint`) | none | Allowed by `src/agent/runtime/bridge.ts:135`. Never produced today. |
| `no_effect` | `expect_failed` | runtime detail | `StepRunner.swift:219-221` |
| `no_effect` | `no_change` | `load_failed`, `value_reverted`, none | `StepRunner.swift:425`, `act/typing.ts:11`, `act/keys.ts:59`, `act/scroll.ts:57` |
| `not_run` | `after_failure` | none, `step_deadline`, `app_background` | `StepRunner.swift:42`, `:45`, `:158` |
| `not_run` | `after_navigation`, `after_stage_change` | none | `StepRunner.swift:43-44` |
| `not_run` | `not_sent` | `app_background`, `phase_unavailable`, `main_thread`, `action_json`, `runtime_unavailable`, `runtime_version`, `document_changed` | `StepRunner.swift:161`, `:296`, `:331`, `AgentBrowserWebKit/WebKitRuntime.swift:50-60`, `:90-92` |
| `not_run` | `ref_unknown`, `ref_stale`, `selector_none`, `point_outside`, `hidden`, `unstable`, `disabled`, `covered` (with `ref_hint`) | none | `act/targets.ts:42-90` |
| `not_run` | `not_editable`, `not_select`, `option_missing`, `field_not_allowed`, `text_not_found` | none | `act/typing.ts:17-33`, `act/keys.ts:10`, `act/scroll.ts:41` |
| `not_run` | `no_history`, `stage_not_allowed`, `target_unknown`, `invalid_action` | `reload_checkout`, `target_url_pair`, `navigate_fields`, `action_type` | `StepRunner.swift:205`, `:280-292`, `PolicyGate.swift:55`, `:64` |
| `commit_blocked` | `cart_cta` | `checkout_route` | `PolicyGate.swift:66-67` (navigate only) |
| `scope_blocked` | `host_outside_scope` | `host`, `back_target`, `forward_target` | `PolicyGate.swift:60-61`, `StepRunner.swift:282` |
| `scope_blocked` | `external_scheme` | `scheme` | `PolicyGate.swift:57-58`, `StepRunner.swift:287` |
| `timeout` | `deadline` | none | `StepRunner.swift:327` (rows with no side effect only) |
| `timeout` | `wait_expired` | none | `act/wait.ts:51` |
| `outcome_unknown` | `deadline` | none or runtime detail | `StepRunner.swift:232-233`, `:327` |
| `outcome_unknown` | `app_backgrounded` | none | `StepRunner.swift:241` |
| `outcome_unknown` | `process_terminated` | none | `StepRunner.swift:426` |
| `outcome_unknown` | `no_response` | `tab_rebuilt`, `tab_unresponsive` | `StepRunner.swift:404-410` |
| `outcome_unknown` | `invalid_result` | none | `StepRunner.swift:318`, `:329` |
| `refused_user_control` | `user_control` | none | `StepRunner.swift:155` |
| `aborted` | `user_stop` | none | `StepRunner.swift:164` |

Contract reasons that nothing on the phone emits yet: `ok/re_resolved`, `not_run/ref_ambiguous`, `selector_many`, `key_unsupported`, `no_dialog`, `dialog_open`, `after_blocking_layer`, `after_dialog`, `after_new_tab`, `capture_failed`, `tab_limit`, `cookie_scope`, `session_lock`, `fetch_cross_site`, `location_denied`, every `commit_blocked` reason except `cart_cta`, and `outcome_unknown/app_restarted`, `recovery_without_receipt`, `script_error`. The last three are the reasons node 21 itself may need for recovery results.

Not implemented in Swift: `answer_dialog`, `screenshot`, `new_tab`, `close_tab`, `list_tabs`, the cookie actions, `set_user_agent`, `set_viewport`, `execute_js`, `fetch` and `get_location`. Each returns `not_run/not_sent` with detail `phase_unavailable` (`StepRunner.swift:296`).

### 5.2 Rules a valid StepResult must meet

The Worker checks these with `validateToolResultForCall` (C:3354) and `validateControlResult` (C:3244). The phone must check them first (constraint 8).

1. **Rejected vs results (I04).** `rejected` is present exactly when `results` is empty (C:2079). The only reject reasons are `invalid_call`, `contract_mismatch` and `no_running_task` (C:2043).
2. **Index (I04).** `results[i].index === i` (C:2080-2082).
3. **Match the call (I04).** Same count as `call.actions`, the same `type` per index, and the echo of `actionEcho` (C:2119-2145). A result has `ref` exactly when the action used `ref`. It has `target_id` exactly when `navigate` or `new_tab` used `target_id`. Swift echoes `target_id` for `navigate` only (`StepRunner.swift:413-418`). `new_tab` is `phase_unavailable` today, so a model `new_tab {target_id}` gets a result with no echo and fails I04.
4. **Result order (I05, C:2050-2073).** Zero or more `ok`. Then either a run of `outcome_unknown`, or one other non-ok result with any reason. After that, only suffix results: `not_run` with an `after_*` reason, `refused_user_control`, or `aborted`. The first result may not have an `after_*` reason. So "every action `not_run` with one reason" fails for two or more actions.
5. **Status and reason pairs (I04, C:1937-1949).** `reason` is required unless `ok`. It must be in `STATUS_REASONS[status]`. `ref_hint` is required with `ok/re_resolved` and allowed only there and with `not_run/covered`.
6. **No timeout on a side-effect action (I04, C:1948).** The side-effect types are `navigate`, `go_back`, `go_forward`, `reload`, `click`, `input_text`, `select_option`, `press_key`, `answer_dialog`, `new_tab`, `switch_tab`, `close_tab`, `set_cookies`, `set_user_agent`, `set_viewport`, `execute_js` and `fetch` (C:1765-1800, C:1810). Use `outcome_unknown/deadline` for them.
7. **Observation (I06, I07, C:2976-3072).** A non-withheld result must parse and end with `[last] actions=N took_ms=T [takeover_ms=M]` and one line per result. Each line must equal `toObservationResultLine(result)` (C:2868). A rejected result ends with `[last] rejected=<reason>` and no lines. A phone `[last]` has no `note`. The page has one `[read]` block per `ok` result with a read kind. Use `renderLastSection` (C:2806). The test helper `phoneResult` shows the conversion (`src/agent/browser/nativeGolden.test.ts:41-50`).
8. **Withheld page (I07, C:2979-2984).** With `withheld: 'user_control'`, the observation is `''`, signals are empty, meta is default, and no `[last]` exists.
9. **Size (I07).** The result and the whole frame are at most 65,536 bytes (C:2143, C:3211). Swift composes its reply to at most 61,440 bytes (`ObservationComposer.swift:24`). About 4 KiB stays for `[last]`, the result fields and the frame envelope.
10. **Rejected pages.** A rejected result still needs a page with `[last] rejected=<reason>` (C:3061-3062). With no configured task, Swift `observe` also throws `no_running_task` (`StepRunner.swift:445-448`). The executor then needs a page built in TS. `renderObservation` (C:2821) and the unavailable content form (C:2252, C:2310) exist for this.

### 5.3 What to send after a wrapper error

`AgentBrowserError` codes are at `src/agent/browser/agentBrowser.ts:30-45`.

| Code | Did any action run? | Contract shape that fits | Note |
|---|---|---|---|
| `invalid_request` (TS parse) | No (`agentBrowser.ts:77`) | `rejected: {reason:'invalid_call'}` | A bad call is a reject, not "every action not_run". |
| `invalid_call` (Swift guard) | No (`StepRunner.swift:144-145`) | `rejected: invalid_call` | |
| `no_running_task` | No (`StepRunner.swift:143`, `:453`) | `rejected: no_running_task`, or configure the task and step | Configure first after a relaunch. The choice is a design choice. |
| `busy` | No for this call. Another call holds the lock (`StepRunner.swift:452`). | No reject reason exists. `not_run/not_sent` at index 0 then `not_run/after_failure` passes I05. | Open question 3 |
| `no_view` | No. No `AgentBrowserView` is mounted (`modules/agent-browser/ios/AgentBrowserModule.swift:49-53`). | Same as `busy` | The view mounts only in the dev lab today (`app/(dev)/browser-lab.tsx:66`, `:116`). |
| `invalid_reply` | Unknown. Swift may have run every action. | A run of `outcome_unknown` passes I05. Reasons that exist: `no_response`, `invalid_result`. | Never claim `not_run`. Open question 3. |
| `native_unresponsive` | Unknown. Swift still runs and still holds the lock (`agentBrowser.ts:81-95`). | Same as `invalid_reply` | The next `observe` or `step` gets `busy` until Swift ends. The late native reply is dropped (`src/agent/browser/agentBrowser.test.ts:98-113`). |

---

## 6. What Exists vs What Node 21 Must Build

### 6.1 Exists

1. The contract mirror, release 4, byte-identical to the Worker: `src/agent/contracts/` with the lock `src/agent/contracts/contracts.lock.json`. Re-exported by `src/agent/agent-contracts.ts`.
2. All frame schemas and decisions: `DeviceDelivery` (C:3491), `BuyingToolResultFrame` (C:3200), `ToolResultAck` (C:806), `AgentResume` (C:3421), `AgentResumeComplete` (C:3431), `TaskStartRequest` (C:3445), `TaskStartGranted` (C:3458), `TaskStateFrame` (C:3540), `HeartbeatFrame` (C:3553), `BuyingErrorFrame` (C:3582), `decideDeliveryHandling` (C:3832), `decideSubmission` (C:3778), `submissionDigestInput` (C:3652), `decideAgentAgreement` (C:3688), `validateToolResultForCall` (C:3354), `validateStepResultForCall` (C:2130), `renderLastSection` (C:2806), `parseContract` (C:4715).
3. The fixtures for the matrices: `src/agent/contracts/examples/negotiation.json` (cases `neg-delivery-*`).
4. The node 12 wrapper: `createAgentBrowser` (`src/agent/browser/agentBrowser.ts:57-68`), the native seam `AgentBrowserNative` (`:20-28`), the error codes (`:30-45`).
5. The Swift step engine: `StepRunner.step` (`modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/StepRunner.swift:142-178`) with the stop rule, take-over, background and policy gate.
6. The Expo module and view: `modules/agent-browser/index.ts:1-18`, `modules/agent-browser/ios/AgentBrowserModule.swift:3-54`.
7. Golden native replies: `modules/agent-browser/golden/` (21 `StepRequest/StepReply` pairs), checked in `src/agent/browser/nativeGolden.test.ts:58-65`.
8. A per-install UUID pattern: `loadDataStoreId` (`src/agent/browser/dataStore.ts:10-17`).
9. The direct socket state machine: `DirectChatSession` (`src/lib/chat/stream/DirectChatSession.ts:121-710`) and its test kit with `FakeSocket` (`src/lib/chat/stream/direct-test-kit.ts`).
10. `expo-sqlite ~58.0.7` in `package.json`. No file imports it. `withExclusiveTransactionAsync` is in `node_modules/expo-sqlite/build/SQLiteDatabase.d.ts:119`.
11. On the Worker branch: every Worker-side part of the loop (section 3, section 4).

### 6.2 Node 21 must build

1. Keep `session_ready.agent`: `src/lib/chat/stream/direct-frames.ts:66-71`.
2. Send the hello inside the resume: `src/lib/chat/stream/DirectChatSession.ts:320`, `src/lib/chat/stream/direct-frames.ts:99-101`.
3. Keep `agent` and `task` from `resume_complete`: `src/lib/chat/stream/direct-frames.ts:78-86`, `DirectChatSession.ts:345-384`.
4. A task frame path that does not need an open turn: `DirectChatSession.ts:342`, `:386-388`.
5. Route device frames before `workerFrameToEvent`, and stop the `tool_use` render of device calls: `DirectChatSession.ts:405-417`, `src/lib/chat/stream/worker-frames.ts:125-138`.
6. A non-turn send on the session: `src/lib/chat/stream/ChatTransportSession.ts:12-20` has only `send(turn)`, and `DirectChatSession.ts:165` refuses a second frame while a turn is open.
7. Keep the socket connected and reconnecting while a task is live: `DirectChatSession.ts:212-215`, `:474`, `:548`, `:606-623`.
8. A heartbeat timer per ready connection: next to `renewTimer` (`DirectChatSession.ts:72-84`), stopped in `onBackground` (`:586-604`), restarted in `onForeground` (`:606-623`).
9. Route buying error frames without `turn_id` away from the chat turn: `DirectChatSession.ts:430-447`.
10. The call ledger: a storage port, an `expo-sqlite` adapter, and an in-memory fake for vitest. No code exists.
11. The executor ID store, tied to the ledger and the signed-in account. `clearAccountDeviceState` clears only the last chat today (`src/lib/device-store.ts:32-34`).
12. A runtime contract hash. Only the lock JSON holds it. The lab uses a zero hash (`src/agent/browser/lab.ts:6`).
13. The executor: `BrowserStep` to `StepRequest`, `StepReply` to `StepResult`, wrapper errors to results, and contract validation before send. Today only the lab calls `createAgentBrowser`, and it builds no `StepResult` (`app/(dev)/browser-lab.tsx:93-107`).
14. Native task install and re-install: `configureTask` from the grant and `TaskState.spec`, again after relaunch (`StepRunner.swift:94-97`).
15. The Start protocol: `task_start`, the grant, `loadUrl`, the `started` result. Ownership versus node 22 is open (question 1).
16. A production mount of `AgentBrowserView`: today only `app/(dev)/browser-lab.tsx:116`.
17. Turn on the direct transport in alpha builds: `EXPO_PUBLIC_CHAT_API_URL` (`src/lib/chat/transport-config.ts:16-36`). No repo file sets a value (`.env.example:18`).
18. A session for the task chat after a relaunch or a chat switch: `src/lib/chat-api.ts:100-135`, `src/components/chat/ChatProvider.tsx:180`, `:198`, `:475`, `:487`.
19. Test tools. `fast-check` and `@fast-check/vitest` are not installed. No TS fake of the Swift step semantics exists.
20. Optional: a `cancel_step` handler that calls `AgentBrowser.cancel`. The Worker has no caller yet.

---

## 7. Constraints for the Design

Each rule is hard. A design that breaks one can lose a call or run a click twice.

1. **The ledger key is `(signed_in_user_id, chat_id, tool_use_id)`.** The Worker mints `tu_<assistant_seq>_<tool_index>` (`kyaloonAI:src/llm/ids.ts:2-4`). It is unique inside one chat only. A key on `tool_use_id` alone can match another chat and resend its result. Source: node 06 design line 593.
2. **Write the receipt before the first side effect.** Write the result and the submission UUID before the first send (node 06 design lines 594-595). The Notion trap says the same: "Write it before sending, not after."
3. **The ack is the commit point.** A socket send proves nothing (C:803). Keep the record "unacknowledged" until `tool_result_ack` arrives. Retain unacknowledged records until reconciled (node 06 design line 599).
4. **A resend is byte-equal in logic.** Use the same submission UUID and the same result JSON. The digest is over `{executor_id, result, task_id, tool_use_id}` (C:3652-3662). Other content under the same UUID is `turn_conflict` (C:3782). Other content for an accepted call is `result_conflict` (C:3793-3796). Store the result JSON once and never rebuild it.
5. **A pending redispatch with no receipt must not execute.** The answer is `observe_unknown` with `recovery_without_receipt` (C:3835-3836, node 06 design line 610). The same holds for a receipt with no result after a restart (C:3840).
6. **A different input under a known call ID is a conflict.** Never run a second action (C:3838, node 06 design line 598).
7. **History and replay never execute.** Execute only a frame that parses as `DeviceDelivery`. `tool_use_start`, `agent_activity`, `task_state`, the Start card and replayed `tool_use` frames never start a native call (C:3523-3536, C:3539, I14). The Worker never sets `replay: true` (`kyaloonAI:src/direct/resume.ts:42-55`). Only the window between `resume_begin` and `resume_complete` marks replay.
8. **Validate the result with the contract before the send.** The Worker closes the call `invalid_result` on the first invalid payload and acks `rejected`. No correction is possible (`kyaloonAI:src/direct/results.ts:207-213`, C:3789-3792). Do not resend a rejected payload (node 06 design line 597).
9. **No automatic retry after `outcome_unknown`.** Observe first and let the model decide (Notion "Traps", C:2160). `step()` has no idempotency, so a repeat runs every action again (`StepRunner.swift:136`, `:146`).
10. **Frames outside a turn are dropped today.** `onLiveFrame` returns when no turn is open (`DirectChatSession.ts:387-388`). Replay is kept only with an open turn (`:342`). `task_state`, `task_start_granted`, `tool_result_ack` and every post-Start device call arrive with no open turn.
11. **Every device wait ends the run attempt.** The Worker sends `turn_end` `waiting_tool` at each wait (`kyaloonAI:src/llm/run-outcome.ts:47-48`). The app ends the open turn for any `turn_end` reason (`DirectChatSession.ts:394-400`). The next attempt reuses the run ID in `turn_begin` (`kyaloonAI:src/llm/tool_loop.ts:107`). The driving run ID is the Start result `turn_id`, which no client turn holds.
12. **A device result is not a turn.** It must not go through `submitToolUse` or `runTurn` (`src/components/chat/ChatProvider.tsx:353-387`). Device tools are `continuation: 'same_run'` (C:1029). The Worker writes no trigger row for a device result (`kyaloonAI:src/direct/results.ts:220`), so a resume with that submission ID returns `not_found` and the app resends the turn frame (`DirectChatSession.ts:368-370`).
13. **The 180 s client turn timer.** `TURN_TIMEOUT_MS = 180_000` fails the open turn as retryable (`DirectChatSession.ts:56`, `:672-679`). Only `turn_begin` and frames that map to a non-null event rearm it (`:391`, `:413-414`). A step can take `deadline_ms` plus 70 s. A challenge wait adds up to 60 s. A handoff can take 30 minutes.
14. **An error frame without `turn_id` ends the open chat turn.** `onErrorFrame` checks `turn_id` only when present, then calls `finishTurn` (`DirectChatSession.ts:433`, `:443-446`). Heartbeat errors have no ID (`kyaloonAI:src/durable-objects/chat-direct.ts:193`). Start errors have only `request_id` (`kyaloonAI:src/buying/start-grant.ts:126-132`). Parse-failure errors have none (`chat-direct.ts:181`).
15. **Send the hello only after `session_ready.agent`.** Else the Worker closes 1008 (`kyaloonAI:src/direct/frames.ts:235-236`). Send the resume within 15 s of the upgrade (`kyaloonAI:src/direct/attachment.ts:38`). Load the executor ID and the hash before the handshake.
16. **Send `heartbeat`, `task_start` and device `tool_result` only after a ready `resume_complete`.** Before that the socket is not ready and the Worker closes 1008 (`kyaloonAI:src/direct/frames.ts:200-214`, `:246-255`).
17. **Never send `abort`.** It closes the socket 1008 today (`kyaloonAI:src/direct/frames.ts:258-259`).
18. **The session is per chat. The task is per user.** Sessions key on `userId::chatId` (`src/lib/chat-api.ts:100-104`). A device call reaches only a socket of the task chat, with the bound `connection_id` and `executor_id` (`kyaloonAI:src/direct/agent.ts:57-64`). Closing the active chat closes its session (`ChatProvider.tsx:487`). A user holds at most one live task (UserDO reservation, `kyaloonAI:src/buying/start-grant.ts:118-124`).
19. **One socket per executor per chat.** The newest negotiated socket of the same executor takes the binding (`kyaloonAI:src/direct/agent.ts:98`). A result on an older socket gets `executor_mismatch`. The Worker allows three direct sockets per owner per chat (`kyaloonAI:src/durable-objects/chat-direct.ts:42`).
20. **Native state is lost on app kill.** Configure the task again before any `step` or `observe` (`StepRunner.swift:94-97`, `:445-448`). The mode resets to `agent`.
21. **The model call is not a native request.** Resolve `navigate` and `new_tab` `target_id` to the target URL in `TaskSpec` (C:3858-3874). Swift refuses a `target_id` and `url` pair that the scope does not hold (`PolicyGate.swift:63-64`). Pick `deadline_ms` in 1000..30000 (C:3891).
22. **`native_unresponsive` leaves Swift running.** Swift keeps the occupant lock until the step ends (`agentBrowser.ts:81-95`, `StepRunner.swift:450-459`). Never start another step to "retry".
23. **The executor ID and the ledger share fate.** One ID per install and signed-in account (C:3416). If the ledger is lost, make a new executor ID (node 06 design line 506). Signing out fences execution and isolates records (node 06 design line 599).
24. **User mode sends nothing about the page.** D51 (Notion). The withheld page shape meets it (C:2979-2984). Order capture (node 23) is the only exception.
25. **Frame budget.** 64 KiB per frame (C:24) and 60 frames per 60 s per socket (`kyaloonAI:src/direct/attachment.ts:39-40`). A resend loop closes the socket with 1009.
26. **No `user_msg` during a wait.** The Worker refuses it with `tool_pending` while a blocking wait exists (`kyaloonAI:src/durable-objects/chat-direct.ts:318-321`).
27. **Vitest runs in the node environment.** `environment: 'node'` (`vitest.config.mts:5`). The native SQLite module cannot load. `modules/agent-browser/index.ts` calls `requireNativeModule` at import. So the executor takes an `AgentBrowserNative` (or `AgentBrowser`) and a storage port by injection. Tests use in-memory fakes.
28. **No code comments.** The owner banned comments in TypeScript, JavaScript and Swift on 2026-10-06 (`CLAUDE.md:47-50`). The `.husky/pre-commit` hook runs `node scripts/comment-lint/cli.mts ts` and `node scripts/comment-lint/cli.mts swift`. Run them with `npm run lint:comments:ts` and `npm run lint:comments:swift` (add `--all` for every tracked file). The linter skips `src/agent/contracts/` (`scripts/comment-lint/rules.mts:10-16`).
29. **Never edit the contract mirror.** A contract change ships in all three repos together (I11, Notion "Fixed rules"). zod is `3.25.76`, imported as `zod/v4` (C:12, C:20, `package.json`).
30. **No order gate in the alpha.** A click on "Place order" runs. `commit_blocked` comes only from a checkout-route `navigate` (`PolicyGate.swift:66-67`). Owner decision 2026-10-10 (Notion).

---

## 8. Worker Gaps Found

Each gap is on the node 14 branch (kyaloonAI#43). No Worker test covers gaps 1, 2 or 4.

| # | Gap | Code | Effect | Phone workaround? |
|---|---|---|---|---|
| 1 | **No rebind on a reconnect with no open device call.** `rebindExecutor` has one caller, inside `redispatchPending`, which loops only over open device calls. | `kyaloonAI:src/direct/agent.ts:92-98`, `kyaloonAI:src/buying/task-store.ts:90-94`, `kyaloonAI:src/buying/runtime.ts:178-180` | A reconnect during a model step leaves `buying_tasks.connection_id` on the dead socket. The next device call goes to that connection. `sendDeviceCall` finds no socket and returns false. `deliverBatch` ignores it (`kyaloonAI:src/llm/tool_loop.ts:344`). Each heartbeat on the new socket gets `executor_mismatch` (`kyaloonAI:src/direct/agent.ts:117-119`). The call waits for the next resume or the 30-minute expiry. A token renewal (`DirectChatSession.ts:569-584`) can trigger this in a normal task. | Partial. The phone can detect it: a heartbeat `executor_mismatch`, an `agent_activity` `running` for a device call it never got, or `task_state.pending` with `phase: 'device'` and an unknown `tool_use_id`. Then it reconnects and gets the call with `pending: true`. The contract then forces `observe_unknown`, which costs one model step. The clean fix is a Worker change: rebind the bound executor on every negotiated resume. The node 06 design allows it (line 509). |
| 2 | **A granted Start is never rebound.** `redispatchPending` reads device calls only. A `task_start` retry replays the grant with the old `connection_id`. | `kyaloonAI:src/database/call-ledger.ts:65-70`, `kyaloonAI:src/buying/start-grant.ts:91-95`, `kyaloonAI:src/direct/results.ts:148-159`, C:3736-3738 | A reconnect between the grant and the `started` result strands the Start. Both `started` and `cancelled` from the new socket get `executor_mismatch`. The task ends `expired` after the 10-minute Start wait (C:991). | No. The phone can only shrink the window (load fast, avoid a planned renewal in that window). It needs a Worker change: rebind a granted Start on resume or on a `task_start` replay. |
| 3 | **The newest socket wins the binding.** Each negotiated resume of the same executor rebinds open calls to itself. | `kyaloonAI:src/direct/agent.ts:98` | A result sent on an older socket gets `executor_mismatch`. | Yes. Keep one socket per executor per chat. `replaceConnection` already drops the old socket first (`DirectChatSession.ts:635-638`). Send results only on the current ready connection. |
| 4 | **No liveness check for the bound socket.** The Worker ignores the `sendDeviceCall` result, and `webSocketClose` only logs. A heartbeat success sends no reply. The parser refuses `ping`. | `kyaloonAI:src/llm/tool_loop.ts:344`, `kyaloonAI:src/durable-objects/chat.ts:182-185`, `kyaloonAI:src/direct/frames.ts:258-259` | A call sent into a half-open socket is lost until the next resume or the 30-minute expiry. The phone has no app-level probe to detect the dead socket. | Partial. Reconnect on any doubt, for example on foreground return. Gap 1 detection signals also apply. A real fix needs a Worker-side probe or an ack for heartbeats. |
| 5 | **Buying errors without a call ID.** Heartbeat errors carry no `turn_id`, `task_id` or `request_id`. Start errors carry only `request_id`. | `kyaloonAI:src/durable-objects/chat-direct.ts:193`, `kyaloonAI:src/buying/start-grant.ts:126-132` | The app ends the open chat turn on them (constraint 14). The phone cannot tie a heartbeat error to a task except by its code. | Yes. Route `task_not_running` and `executor_mismatch` with no `turn_id` to the agent layer. Route an error with `request_id` to the Start flow. |
| 6 | **No phone signal for `no_response`.** At expiry the Worker closes the call and sends nothing to the phone except a later `task_state`. | `kyaloonAI:src/llm/recovery.ts:79-117` | The phone learns late. A step that is still running sends a late result. | Yes. The late result path handles it (`late_recorded`). |

Known items that are not gaps for node 21: the `redispatchPending` gate is "task not final", as the node 14 design fixed it (`kyaloonAI:docs/superpowers/specs/2026-10-14-node-14-browser-tools-design.md:430-441`). `cancel_step` has no caller and `abort` is refused. Node 10 owns both.

---

## 9. Stale or Wrong Notion Claims

| Notion claim | What the code says | File:line |
|---|---|---|
| "The chat client emits client_tool_call with a browser_step." | No `client_tool_call` exists in the app or the contract. The wire frame is `tool_use` with `agent` (`DeviceDelivery`). Today it becomes a `render` event. | C:3491, `src/lib/chat/stream/worker-frames.ts:125-138` |
| "Send the agent hello" (as a frame) | The hello is the `agent` field of `resume`, sent only after `session_ready.agent`. | C:3417-3421, C:678-688 |
| "On the Worker: the tool_result and heartbeat frames and the agent hello (kyaloonAI#33, #37)." | True on staging. `task_start`, `task_start_granted`, `task_state`, the task table and the buying tools exist only on unmerged #43. `BUYING_AGENT_ENABLED` is `"false"` everywhere. | `kyaloonAI:wrangler.jsonc:128`, `:224`, `:322` |
| "Turn on the direct socket ... and send the agent hello, so the Worker offers buying." | Also needed: the Worker gate on, an exact hash match, a buying-ready socket when the surface is read and when Start commits, and a `get_buy_targets` result less than 15 minutes old (RealDose#407). | `kyaloonAI:src/durable-objects/chat.ts:107-113`, `kyaloonAI:src/buying/runtime.ts:35`, `:102`, `:140-149` |
| "A bad call returns every action as not_run with a detail." | A bad call is `rejected: {reason:'invalid_call'}` with `results: []` and `[last] rejected=invalid_call`. Every action `not_run` with one reason fails I05 and burns the call. | C:2043, C:2050-2073, C:2079, C:3061-3062 |
| `tool_ledger(tool_use_id PRIMARY KEY, ...)` | `tool_use_id` is unique per chat only. The node 06 key is `(signed_in_user_id, chat_id, tool_use_id)`. | `kyaloonAI:src/llm/ids.ts:2-4`, node 06 design line 593 |
| "Ledger writes: received_at on arrival, executed_at and result_json before sending, sent_at after the socket accepts it." | The receipt must exist before the side effect. The commit point is `tool_result_ack`, not the socket send. The record also needs the submission UUID, the input digest and the ack disposition. | C:803, node 06 design lines 593-597 |
| "Replay: a frame with replay: true never executes. If the ledger has a result for that tool_use_id and sent_at is empty, send it." | The Worker never sets `replay: true` and never replays a device `tool_use`. Device history arrives as `agent_activity`. The trigger is the live `pending: true` redispatch. A cached result is resent on any redispatch until the ack, not only when unsent. No receipt gives `observe_unknown`. | `kyaloonAI:src/direct/resume.ts:42-55`, C:3832-3841 |
| "A late result ... goes as a note, never as a second tool_result (#18)." | The phone sends a normal `tool_result`. The Worker writes the note and acks `late_recorded`. A client `note` frame closes the socket 1008. | `kyaloonAI:src/direct/results.ts:188-189`, `:237-247`, `kyaloonAI:src/direct/frames.ts:258-259` |
| "Fix submitToolUse refusing during a stream, for device tools only." | Device results must not use `submitToolUse` or `runTurn`. The transport also refuses (`DirectChatSession.ts:165`), `WorkerTurnFrame` has no `agent`, and device tools continue the same run. | `src/components/chat/ChatProvider.tsx:353-387`, `src/lib/chat/stream/worker-frames.ts:15-26`, C:1029 |
| "It resumes chat streams." (the direct socket) | Only for an open turn. With no turn the session drops content frames and does not reconnect. | `DirectChatSession.ts:342`, `:387-388`, `:474` |
| "Heartbeat every 60 s while the app is active and a task runs (#25)." | The interval is right. The heartbeat renews only open device waits, only from the bound connection, at most once per 20 s. It never renews the Start wait or the task wall clock. | C:3409-3412, `kyaloonAI:src/direct/agent.ts:108-128` |
| "Check the contract hash" | The app has no runtime hash. Only the lock JSON and a vitest check hold it. Swift ignores `contracts` in `configureTask`. | `src/agent/contracts/contracts.lock.json`, `src/agent/agent-contracts.test.ts:20-30`, `StepRunner.swift:94-97` |
| "Call createAgentBrowser(AgentBrowserModule).step(request)" with the model call | `BrowserStep` is not a `StepRequest`. The executor adds `task_id`, `tool_use_id`, `deadline_ms` and resolves `target_id` to a URL. | C:3858-3907 |
| "The runtime runs the actions, the gate, the settle, secret masking, and the next observation." | Mostly right. The gate covers scope and checkout routes only. Swift does not build `[last]`, `source`, `tool_use_id`, `takeover_ms` or `screenshot_id`. | `StepRunner.swift:177` |
| Status map "ok, re_resolved → ok (detail keeps re_resolved)" | `re_resolved` is a reason of `ok` with a required `ref_hint`. It is not a detail. | C:1468, C:1943-1946 |
| Status map "stale_ref_ambiguous, covered_by, not_actionable → no_effect" | These codes do not exist. `no_effect` allows only `expect_failed` and `no_change`. The runtime returns `not_run` with `ref_stale`, `covered` and others. | C:1469, `src/agent/runtime/act/targets.ts:42-90` |
| Status map "skipped(page_changed) → not_run" | No `page_changed` code exists. Later actions get `after_navigation`, `after_stage_change` or `after_failure`. An old ref base gives `not_run/not_sent` detail `document_changed`. | `StepRunner.swift:42-45`, `AgentBrowserWebKit/WebKitRuntime.swift:60` |
| Status map "timeout → timeout" | Valid only for an action with no side effect. A side-effect action gets `outcome_unknown/deadline`. | C:1948, `StepRunner.swift:327` |
| Status map "App went to the background during the action → outcome_unknown" | Right, reason `app_backgrounded`. Missing: before an action it is `not_run/not_sent` detail `app_background`. | `StepRunner.swift:160-162`, `:239-245` |
| Status map as a mapping layer | No mapping is needed. Swift emits contract values, and the wrapper rejects others as `invalid_reply`. The map also misses `aborted/user_stop`, `process_terminated`, `no_response`, `invalid_result` and `phase_unavailable`. | `ContractTypes.swift:3-13`, `agentBrowser.ts:97-118` |
| "answer_dialog is an action inside browser_step (release 4). Swift runs it through DialogRouter (node 12)." | The contract part is right. No `DialogRouter` exists. `answer_dialog` returns `not_run/not_sent/phase_unavailable`. | C:1652-1653, C:1898, `StepRunner.swift:296` |
| "expo-sqlite ledger from node 19 ... adopt" | No ledger code exists. The package is installed and never imported. | `package.json`, no import in `src/`, `app/`, `modules/` |
| "zod ... v4.6.5 ... Use the same package on the phone." | The app has zod 3.25.76 and imports `zod/v4`. | `package.json`, C:12, C:20 |
| "fast-check ... adopt" and "100 random browser_step calls through a fake Swift layer" | `fast-check` is not installed. No TS fake of the Swift step exists. The seam is a fake `AgentBrowserNative` plus the golden pairs. | `package.json`, `src/agent/browser/agentBrowser.test.ts:11-21` |
| `start_purchase_task` treated as a device call | Its role is `human` (10-minute fixed wait, `new_run`). `DeviceDelivery` refuses it. Its result still uses `BuyingToolResultFrame`. | C:1054, C:3477-3485 |
| "Take-over after action 2 of 4 returns ok, ok, refused_user_control, refused_user_control." | Correct. Swift proves it, and the page is withheld. | `modules/agent-browser/golden/StepReply.takeover.json` |

---

## 10. Open Questions for the Owner

1. **Node 21 and node 22 boundary.** Does node 21 run the Start protocol (`task_start`, grant, `loadUrl`, `started`) and send the results of `confirm_listing`, `request_handoff` and `stop_at_payment`? Or does node 22 own those, with node 21 owning only the socket, the ledger and `browser_step`?
2. **Worker gaps 1 and 2.** Should kyaloonAI#43 rebind the bound executor on every negotiated resume, and rebind a granted Start? Or does the alpha accept the phone workaround for gap 1 (one `observe_unknown` step) and the 10-minute Start strand for gap 2?
3. **Results after a native failure.** After `invalid_reply` or `native_unresponsive`, send every action `outcome_unknown` now (with which reason, `no_response` or `invalid_result`), or send nothing and let the 30-minute `no_response` close it? After `busy` or `no_view`, is `not_run/not_sent` then `after_failure` the intended shape?
4. **The `conflict` decision.** A redispatch with a changed input under a known call ID gives `conflict`. The contract defines no reply. Does the phone send nothing, send an `outcome_unknown` result, or stop the task?
5. **`observe_unknown` for control tools.** `ConfirmListingResult`, `RequestHandoffResult` and `StopAtPaymentResult` have no unknown outcome. What does the phone send for these after a redispatch with no receipt? `cancelled` is the only neutral value.
6. **The recovery reason.** For a receipt without a result after a restart, `decideDeliveryHandling` gives reason `null`. Should the phone use `app_restarted` (C:1475) or `recovery_without_receipt` in the action results?
7. **The task socket.** Can the user open another chat while a task runs? If yes, the task chat needs a pinned session that the chat UI does not close (`ChatProvider.tsx:487`).
8. **Sign-out mid-task.** Does sign-out abandon the task, or keep the executor ID and ledger until the task ends? The node 06 design says sign-out fences execution.
9. **User mode across a kill.** Swift returns to `agent` mode on relaunch. Should a relaunch during a user take-over restore user mode until the user taps Resume?
10. **`takeover_ms`.** Swift never sets it, and `[last]` must match it. Who fills it, and is it needed for the alpha?
11. **`payment_started`.** Node 14 leaves the `at_payment` to `user_paying` edge to "node 21 or 23" (`kyaloonAI:docs/superpowers/specs/2026-10-14-node-14-browser-tools-design.md:722`). No client frame exists for it. A new frame needs a contract release in three repos (I11).

---

## 11. Where Things Live

### App (`kyaloon-app`)

| Area | Path |
|---|---|
| Transport choice | `src/lib/chat/transport-config.ts`, `src/lib/chat-api.ts:21-26`, `:100-201` |
| Direct socket | `src/lib/chat/stream/DirectChatSession.ts`, `direct-frames.ts`, `worker-frames.ts`, `ChatTransportSession.ts`, `events.ts` |
| Socket tests | `src/lib/chat/stream/direct-test-kit.ts`, `DirectChatSession.*.test.ts` |
| Chat UI state | `src/components/chat/ChatProvider.tsx`, `src/lib/chat/reduce-entry.ts`, `src/lib/chat/agent-steps.ts` |
| Lifecycle and device keys | `src/lib/app-lifecycle.ts`, `src/lib/device-store.ts`, `src/lib/secure-store-adapter.ts` |
| Contracts mirror | `src/agent/contracts/agent-contracts.ts`, `contracts.lock.json`, `examples/`, re-export `src/agent/agent-contracts.ts` |
| Browser wrapper | `src/agent/browser/agentBrowser.ts`, `dataStore.ts`, `lab.ts`, `nativeGolden.test.ts` |
| Page runtime (node 13) | `src/agent/runtime/` |
| Expo module | `modules/agent-browser/index.ts`, `modules/agent-browser/ios/AgentBrowserModule.swift`, `AgentBrowserView.swift` |
| Swift core | `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/` (`StepRunner.swift`, `PolicyGate.swift`, `ContractTypes.swift`, `BrowserBridge.swift`), `.../AgentBrowserWebKit/` (`AgentBrowserController.swift`, `SceneObserver.swift`, `WebKitRuntime.swift`) |
| Golden replies | `modules/agent-browser/golden/` |
| Dev lab | `app/(dev)/browser-lab.tsx` |
| Comment linter | `scripts/comment-lint/`, `.husky/pre-commit` |

### Worker (`kyaloonAI`, node 14 branch)

| Area | Path |
|---|---|
| Upgrade and route | `kyaloonAI:src/direct/route.ts`, `kyaloonAI:src/direct/request.ts` |
| Socket accept, dispatch, resume, results | `kyaloonAI:src/durable-objects/chat-direct.ts` |
| Client frame parser and close codes | `kyaloonAI:src/direct/frames.ts` |
| Device send, redispatch, heartbeat | `kyaloonAI:src/direct/agent.ts` |
| Result admission | `kyaloonAI:src/direct/results.ts` |
| Per-socket state | `kyaloonAI:src/direct/attachment.ts`, `kyaloonAI:src/direct/broadcast.ts` |
| Replay | `kyaloonAI:src/direct/resume.ts` |
| Tool loop and run end | `kyaloonAI:src/llm/tool_loop.ts`, `kyaloonAI:src/llm/run-outcome.ts`, `kyaloonAI:src/llm/recovery.ts`, `kyaloonAI:src/llm/server-outcomes.ts` |
| Buying | `kyaloonAI:src/buying/runtime.ts`, `start-grant.ts`, `task-store.ts`, `transitions.ts`, `effects.ts` |
| Server ledger | `kyaloonAI:src/database/call-ledger.ts` |
| Contract design | `kyaloonAI:docs/superpowers/specs/2026-10-04-node-06-shared-contracts-design.md` (sections 9, 10) |
| Node 14 design | `kyaloonAI:docs/superpowers/specs/2026-10-14-node-14-browser-tools-design.md` |
| Tests | `kyaloonAI:tests/direct/`, `kyaloonAI:tests/buying/` |
