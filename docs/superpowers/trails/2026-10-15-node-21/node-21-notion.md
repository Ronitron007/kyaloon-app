# Node 21 · Phone agent client: socket, call ledger, executor

Source: https://bedecked-ring-e12.notion.site/21-Phone-agent-client-socket-call-ledger-executor-3e90f33f442e8116b03cec68dc601a81
Read 2026-10-15 in the browser pane (the Notion API has no access to that workspace). Page "Edited 1d ago".

Blocks: 25 Amazon flow, 22 Human-in-the-loop UI and settings, 34 Observability, 23 Order capture and record, 28 Alpha acceptance, +2 more.
Decisions: #15, #18, #24, #25, #51, #71, #74, D9, D51
Depends on: 06 Shared contracts and schemas, 07 kyaloonAI tool-loop robustness fixes, 12 Swift AgentBrowser module, 13 Page runtime bundle, 14 kyaloonAI browser tools and task model
Evidence: kyaloon-app has the direct socket (#11), off by default. No device calls, ledger or heartbeat yet.
Order 21 · Phase Alpha · Repo kyaloon-app · Size L · Status Not started · Workstream App · Swift

## State on 2026-10-13 · Phase: Alpha · Not started

This node is now the whole phone side of the agent loop. Node 19 (chat client and protocol) merged in on 2026-10-13.

Exists today:
- the direct socket in the app (kyaloon-app#11, #13), off by default. It resumes chat streams. It has no device calls, no call ledger and no heartbeat yet.
- on the Worker: the tool_result and heartbeat frames and the agent hello (kyaloonAI#33, #37).

For the alpha:
- Turn on the direct socket in alpha builds and send the agent hello.
- Take browser_step calls off the socket.
- Run them through createAgentBrowser (node 12).
- Keep the ledger and send exactly one result per call.
- Send heartbeats.

Not in this node: the Stop button (node 10). The Start card and the handoff sheets (node 22). Screenshots (node 12, after the alpha).

The status map below dates from 2026-10-01. Swift now returns the release 4 statuses, so most rows map one to one.

Goal: turn one browser tool call into exactly one result, every time.
Why here: it joins the module (12), the runtime (13), and the Worker tools (14).

## One call, in order

1. The chat client emits client_tool_call with a browser_step.
2. Check the contract hash and parse the call with the node 06 schema. A bad call returns every action as not_run with a detail.
3. Write received_at to the ledger.
4. Call createAgentBrowser(AgentBrowserModule).step(request) (node 12). The runtime runs the actions, the gate, the settle, secret masking, and the next observation.
5. Map runtime codes to contract statuses (table below).
6. Write executed_at and result_json, send one tool_result, then write sent_at.
7. Emit a UI event per action, so the step feed ticks a status line only on ok.

## Socket, ledger and replay (merged from node 19)

The ledger lives in expo-sqlite: tool_ledger(tool_use_id PRIMARY KEY, task_id, received_at, executed_at, result_json, sent_at). Write each step inside withExclusiveTransactionAsync.

- [test] Turn on the direct socket in alpha builds (EXPO_PUBLIC_CHAT_API_URL) and send the agent hello, so the Worker offers buying.
- [test] Emit a client_tool_call event for device tools, not a render event.
- [test] A generic tool_result builder for StepReply and the control-tool results.
- [test] Replay: a frame with replay: true never executes. If the ledger has a result for that tool_use_id and sent_at is empty, send it.
- [test] Ledger writes: received_at on arrival, executed_at and result_json before sending, sent_at after the socket accepts it.
- A late result (after the server wrote no_response) goes as a note, never as a second tool_result (#18).
- Heartbeat every 60 s while the app is active and a task runs (#25).
- Fix submitToolUse refusing during a stream, for device tools only.
- Tests: a replayed browser_step frame never runs twice. A kill after executed_at and before sent_at sends the stored result once on relaunch.
- Trap: the ledger is the only thing that stops a repeated click after a reconnect. Write it before sending, not after.

Research: 19 · App chat client and protocol changes (merged into 21).

## Status mapping (dates from 2026-10-01)

| Runtime code | Contract status |
|---|---|
| ok, re_resolved | ok (detail keeps re_resolved) |
| no_effect | no_effect |
| commit_blocked | commit_blocked |
| scope_blocked | scope_blocked |
| stale_ref_ambiguous, covered_by, not_actionable | no_effect (detail keeps the code) |
| skipped(page_changed) | not_run |
| timeout | timeout |
| Swift refused in user mode | refused_user_control |
| App went to the background during the action | outcome_unknown |

## Mini steps

- [test] src/agent/executor.ts: the 7-step flow above (no vault and no leak check, #71), with the ledger below.
- [test] Status mapping and its unit tests.
- [test] Take-over mid-batch: the actions after the touch return refused_user_control, plus a fresh observation.
- After the alpha: screenshots. The screenshot action calls Swift snapshot. Swift masks and uploads, and the result carries only screenshot_id. Refused on login and payment stages (#71).
- Background mid-step: mark in-flight actions outcome_unknown. On return, re-observe before anything else.
- User mode: send nothing about the page to any server (D51), except order capture (node 23).
- answer_dialog is an action inside browser_step (release 4). Swift runs it through DialogRouter (node 12).

## Tests

- 100 random browser_step calls through a fake Swift layer: each gets exactly one result.
- A kill between executed_at and sent_at sends the stored result once on relaunch.
- A take-over after action 2 of 4 returns ok, ok, refused_user_control, refused_user_control.

## Done when

S3 passes, and the ledger test shows no double result.

## Traps

Never retry a click automatically after outcome_unknown. Observe first, and let the model decide.

## Existing solutions: OSS scan (#76, 2026-10-02)

Plumbing verdict: zod from node 06 parses each call, the ledger in this node gives one result per call, and fast-check drives the random-call, kill, and take-over tests. The 7-step flow and the status map stay ours, because they join our own contracts.

| Sub-problem | Candidate | License | Last release | Replaces | Fit and risk | Verdict |
|---|---|---|---|---|---|---|
| Parse the call with the node 06 schema | zod | MIT | v4.6.5, 2026-09-13 | A hand-written parser. | Node 06 already picks zod, a JSON Schema export, and a content hash. Use the same package on the phone. Test safeParse in a Hermes release build. | adopt |
| One result per call, across app kills | expo-sqlite ledger from node 19 | MIT | 58.0.7, 2026-09-29 | Storage inside the executor. | Use the node 19 ledger and its transaction rule. | adopt |
| 100 random calls, a kill between executed_at and sent_at, a take-over mid-batch | fast-check model-based testing with @fast-check/vitest | MIT | 4.10.2, 2026-09-19 (plugin 0.5.0, 2026-09-11) | Hand-written test sequences. | Model the fake Swift layer as commands. fc.scheduledModelRun puts result, kill, and touch events in random order and shrinks a failure to the shortest case. | adopt |
| Executor gate and a fake web for tests | Osaurus BrowserToolExecutor.swift and FixtureBrowserWorld | MIT | 0.25.16, 2026-10-01 | Nothing. Design input for action classes and a fixed in-memory web. | Swift on macOS, and our executor is TypeScript. Read its gate classes and its eval cases (form fill, stale ref, login wall). | reference |

Searched with no fit: status mapping, outcome_unknown on background, and user-mode silence (D51). This is our own contract logic.

## Build plan page context (2026-10-13)

- MVP (owner, 2026-10-06): one targeted purchase on Blinkit, app in the foreground, ends at payment. The user taps Pay.
- Alpha path: 05, 12, 14, 21, 22, 34, 36, 28.
- Alpha bar: 10 attempts across different Kyaloon-mapped Blinkit products, at least 8 reach the payment review card, at most one handoff each, under 15 minutes each.
- No order gate in the alpha (owner, 2026-10-10). The system prompt is the only control against an order-placing click. Gate in node 18.
- Fixed rules: look before you build (#75). Licenses (#78): MIT, Apache-2.0, BSD, ISC ok. iOS 17 min, Expo SDK 58, RN 0.88. Browser on the phone (WKWebView). One agent (option A): the chat agent's tool loop drives the browser. Every browser tool call gets exactly one result. Migration-ready: every Swift module is a plain Swift core plus a thin Expo adapter. Specs and plans in the repos under docs/superpowers/. A node that changes agent-contracts ships the release in all three repos together (I11). Secrets (passwords, OTPs, card data, UPI PINs, PAN, Aadhaar) never reach the model (#73).
- Review focus for node 21: a reconnect or replay repeats a click (nodes 07, 21, 28).
