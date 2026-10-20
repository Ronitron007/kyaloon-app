# Node 22 context: the human-in-the-loop UI (alpha subset)

Date: 2026-10-16. Status: grounding document for the node 22 design arena. Read only. No decision in this file is final.

Sources read for this file:

- The app repo `kyaloon-app`, worktree `.worktrees/abhay/node-22-hitl-ui`, at `origin/main` `5322b8e`. Node 21 is merged there (PR #23).
- The Worker repo `kyaloonAI`, worktree `.worktrees/abhay/node-22-read`, at `origin/staging` `b50f110`. This is contract release 5. Node 14 (PR #43) is merged there.
- The node 22 Notion page, copied to `.audit/node-22-notion.md` on 2026-10-16.
- The node 08 consent spec v2, copied in part to `.audit/node-08-consent-excerpt.md` on 2026-10-16.
- Three explorer reports: `.audit/explore-A-app-ui.md`, `.audit/explore-B-agent-client.md`, `.audit/explore-C-worker-contracts.md`. This file checks their claims against the code and corrects them where they disagree.

Citation rules:

- A plain path is in the app repo at `5322b8e`.
- A path that starts with `kyaloonAI:` is in the Worker repo at `b50f110`.
- `C:N` means line N of `src/agent/contracts/agent-contracts.ts` in the app. This mirror is release 4. It is byte-identical to the Worker file at `a44d9af`.
- The Worker file `kyaloonAI:src/contracts/agent-contracts.ts` is release 5. Release 5 inserted lines, so Worker line numbers differ. For `C:1` to `C:952` the Worker line is the same. For `C:954` to `C:1048` add 82. For `C:1049` to `C:4568` add 83. For `C:4569` and later add 84. The diff (`diff` of the two files) shows these four hunks. No buying schema changed.
- "Node 21 design" means `docs/superpowers/specs/2026-10-15-node-21-agent-client-design.md`. "Node 21 context" means `docs/superpowers/specs/2026-10-15-node-21-agent-client-context.md`.
- "Notion N" means line N of `.audit/node-22-notion.md`. "08 excerpt N" means line N of `.audit/node-08-consent-excerpt.md`.

---

## 1. Overview

Four parts make the buying loop. The Worker (node 14) runs the model, keeps the task record, and sends device calls. The phone agent client (node 21) owns the socket frames, the call ledger, the Start protocol and every result frame. The Swift module (node 12) owns the one `WKWebView`, the agent or user mode, and the step engine. The app UI owns the screens. Node 22 adds the human part: the Start card, the step feed, the handoff sheet, the review card, take-over, and the consent screen.

Node 22 plugs in at three seams only. The first seam is `AgentControls` (`src/agent/client/api.ts:67-77`): the UI reads `task`, `lastStep` and `phase`, and calls `start` and `cancelStart`. The second seam is one `AgentUiPort` (`src/agent/client/api.ts:40-42`): the client asks the port each control question and the UI returns a plain answer. The third seam is the native module (`modules/agent-browser/index.ts:5-18`): the one view, `resume()`, and the `onModeChange` event. Node 22 never sees a wire frame, a call key or a native error (node 21 design:1257). Today the production agent is dormant. No production code attaches a port, so the phone never advertises itself and the Worker offers no buying tools (section 1.1, point 1).

### 1.1 The five checked points

**Point 1. Without a buying-ready socket the model sees no buying tool.**

- The model step reads its tools from `hooks.surface` on every step (`kyaloonAI:src/llm/tool_loop.ts:161-162`).
- With the gate off, the hooks are `NO_BUYING` (`kyaloonAI:src/durable-objects/chat.ts:103`, `:113`). `NO_BUYING.surface` returns `NO_SURFACE`, which has no tools (`kyaloonAI:src/buying/hooks.ts:83-86`).
- With the gate on, a run that drives no task gets `NO_SURFACE` when no socket of the chat is buying-ready (`kyaloonAI:src/buying/runtime.ts:127`). A socket is buying-ready only with `att.agent.ready === true` (`kyaloonAI:src/direct/broadcast.ts:91-95`). So the model sees neither `get_buy_targets` nor `start_purchase_task`, and the prompt gets no `BUYING_SECTION`.
- The device tools come only on a run that drives a task in `running` or `at_payment` (`kyaloonAI:src/buying/runtime.ts:122-125`). That check does not read the sockets. A driving run keeps its five task tools after the phone drops.
- If the model still calls `start_purchase_task` when the tool is not offered, `checkCall` marks it `unoffered_tool` (`kyaloonAI:src/llm/validate-call.ts:64`). The commit closes it with a synthetic `invalid_input` result and the model continues (`kyaloonAI:src/llm/tool_loop.ts:312`). No task is made.
- If the tool was offered but the last ready socket left before the commit, `admitWait` returns `NO_PHONE` with cause `executor_unavailable` (`kyaloonAI:src/buying/runtime.ts:34`, `:160`). The model gets "Not run. The call was not sent." (`kyaloonAI:src/llm/server-outcomes.ts:19`, `:61`) and continues (`kyaloonAI:src/llm/tool_loop.ts:318-320`). No task is made.
- A device call on a task with no bound executor gets `NO_PHONE` too (`kyaloonAI:src/buying/runtime.ts:75`).
- Consequence for node 22: the port is the advertisement. The phone advertises only when a port is attached (`src/agent/client/agentClient.ts:865-870`).

**Point 2. At issue time the phone gets one activity line and, on the bound socket only, the raw call.**

- `deliverBatch` broadcasts one `agent_activity` frame with status `running` to every socket of the chat (`kyaloonAI:src/llm/tool_loop.ts:348`). Then it sends the `DeviceDelivery` to the bound connection only (`kyaloonAI:src/llm/tool_loop.ts:349-351`, `kyaloonAI:src/direct/agent.ts:58-66`). Then the attempt ends with `turn_end` reason `waiting_tool`.
- The activity label is `status_line`, else `summary_line`, else "Working in the store" (`deriveDeviceActivity`, C:3633-3639, Worker line 3716). So the `status_line` of `request_handoff` and `confirm_listing`, and the `summary_line` of `stop_at_payment`, reach every socket before the phone port is asked.
- No `tool_use_start` goes out for a device call. The model step emits it only for display tools (`kyaloonAI:src/llm/model-step.ts:239-242`, `kyaloonAI:src/llm/tool_specs.ts:626-630`). The node 21 context row for `tool_use_start` (node 21 context:211) is out of date on this point.
- No live `complete` or `error` activity follows when the call closes. `broadcastFrame` has no caller in the result path (`kyaloonAI:src/llm/tool_loop.ts:348` is the only activity sender).
- On the phone, `DirectChatSession` gives each frame to `agent.receive` first (`src/lib/chat/stream/DirectChatSession.ts:322`). The agent passes `agent_activity` and consumes the `DeviceDelivery` (`src/agent/client/agentClient.ts:826-835`). With no client turn open, the activity goes to `onRunFrame` (`src/lib/chat/stream/DirectChatSession.ts:427-431`, `:463-484`), then to `reduceRunEvent` in `ChatProvider` (`src/components/chat/ChatProvider.tsx:116`).
- So the UI state gets the label before the port is asked. The label shows on the chat screen only if the run also has a message with the same `turn_id` (`src/components/chat/ChatScreen.tsx:236`). The port request also carries `status_line` in its `input` (`src/agent/client/agentClient.ts:164-176`).

**Point 3. A second view with the same `dataStoreId` takes the web view, and its unmount strands it.**

- `AgentBrowserView.setDataStoreId` attaches only when the UUID differs from the last UUID that this view instance attached (`modules/agent-browser/ios/AgentBrowserView.swift:6-10`).
- `attach(to:)` removes the touch recognizer from the old container. It stores the new container as a weak reference and adds the recognizer to it (`modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/AgentBrowserController.swift:64-67`).
- Then it watches the new scene, moves the active `WKWebView` into the new container, and sets `attached` (`AgentBrowserController.swift:68-70`, `:77-83`).
- `current` is non-nil only while the attached container is in a window (`AgentBrowserController.swift:9-12`). Every module call goes through `withBridge`, which returns `no_view` when `current` is nil (`modules/agent-browser/ios/AgentBrowserModule.swift:49-53`). `resume()` then changes no mode and returns the `no_view` envelope (`AgentBrowserModule.swift:36-39`).
- Sequence: the host view attaches first. A second view mounts and takes the web view. The second view unmounts, and the web view leaves the window with it. `current` becomes nil. The host view does not take the web view back, because its prop did not change and its `attachedId` already matches (`AgentBrowserView.swift:7`). Every call fails `no_view` until a view instance with a new `attachedId` mounts, for example a host remount with a new React `key`.
- The scene observer also watches the lost container (`SceneObserver.swift:30-32`). With that container gone, background changes no longer reach the step engine (`SceneObserver.swift:38-40`).
- Safe placement A: one `AgentBrowserView` stays mounted for the signed-in agent. Node 22 moves or restyles its wrapper: frame, z-order, `pointerEvents` and accessibility.
- Safe placement B: a second view, only if the code remounts the host with a new `key` after the second view unmounts. Never do this during a native call.
- Safe placement C: a teleport library that moves the same native instance. None is installed (section 6, constraint 15).
- Unsafe: a second view that unmounts with no host remount. Also unsafe: any placement that takes the view out of a window (Notion 102).

**Point 4. The host can be restyled from outside `production.ts`. JS cannot enter user mode today.**

- The boundary test forbids imports into `src/agent/client/` other than `index.ts`, and allows `production.ts` and `expo-sql.ts` only from `app/`, `src/agent/lab/` and tests (`src/agent/client/boundary.test.ts:79-90`). It does not restrict imports of `modules/agent-browser` or `src/agent/browser/dataStore.ts`.
- So a new host file under `src/components/` may import `AgentBrowserView` from `modules/agent-browser/index.ts` and `loadUserDataStore` from `src/agent/browser/dataStore.ts`. `app/_layout.tsx` then mounts it in place of `AgentBrowserHost`. The known-edge test stays green, because `app/_layout.tsx` still imports `createProductionAgent` from `production.ts` (`boundary.test.ts:76`, `app/_layout.tsx:10`).
- A second way: keep `AgentBrowserHost` in `production.ts` and let it read a placement store that lives outside the client folder. A client-folder file may import outside it (`production.ts:6-8` already does). The runtime closure of `index.ts` must stay free of native code (`boundary.test.ts:97-101`). `production.ts` is not in that closure.
- A third way: give `AgentBrowserHost` props and pass them from `app/_layout.tsx`. A file under `src/components/` must not import `production.ts`.
- `ui-guard.test.ts` pins `app/_layout.tsx` at one `style={{` (`src/ui-guard.test.ts:18`). A new file is not checked unless it joins `MIGRATED` (`src/ui-guard.test.ts:17-32`).
- The Swift seam for user mode from JS: `ModeState.set(_:)` already exists (`modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/Ports.swift:22-29`). `AgentBrowserController.resume()` sets `.agent` (`AgentBrowserController.swift:73-75`). A sibling method that sets `.user` goes next to it.
- `AgentBrowserModule.swift:36-40` shows the shape of the module function: a main-thread call on `AgentBrowserController.current`, then `getMode` through the bridge. A sibling `AsyncFunction` goes next to it.
- The JS type gets one more member next to `resume()` (`modules/agent-browser/index.ts:5-10`). The mode observer already sends `onModeChange` on any change (`AgentBrowserController.swift:57-59`, `AgentBrowserModule.swift:12-14`).
- Test seams that need the same change: `fake-native.ts` has no persistent user mode, no `resume` and no mode events (`src/agent/client/testing/fake-native.ts:153-166`, `:218`).

**Point 5. The lab can issue all three control tools with a small change to the lab Worker and the lab port.**

- The lab Worker knows four commands: `task`, `step`, `step-drop-ack`, `status` (`src/agent/client/testing/lab-worker.ts:12`, `:107-118`). `scripts/agent-lab/worker.mjs` bundles `lab-worker.ts` and serves it on `127.0.0.1:8787` (`scripts/agent-lab/worker.mjs:10-22`).
- The underlying `FakeWorker.issue` already takes any device tool, including the three control tools (`src/agent/client/testing/fake-worker.ts:51`, `:58`). It parses the input against the contract, so `checkHandoffInput` applies (`fake-worker.ts:927-930`). It applies the issue event (`user_turn` or `payment_opened`) and sends `turn_begin`, `agent_activity`, the `DeviceDelivery` and `turn_end` `waiting_tool` (`fake-worker.ts:962-971`).
- It refuses a second open device call (`fake-worker.ts:926`). It issues only while the task is `running`, or `at_payment` for `stop_at_payment` (`fake-worker.ts:936-937`).
- Seed inputs exist: `CONFIRM_PACK`, `CONFIRM_EXACT`, `HANDOFF_LOGIN`, `PAYMENT_STOP` (`src/agent/client/testing/world.ts:66-77`). New lab commands can call `worker.issue` with these seeds, plus seeds for `otp`, `captcha`, `approval` and `outside_host`. I did not check whether `lab-worker.ts` can import `world.ts` without pulling node-only code into the bundle. Copying the seeds avoids the question.
- On the phone, `AgentLab` attaches `labUiPort`, which answers every ask at once from `LAB_ANSWERS` (`src/agent/lab/AgentLab.tsx:134`, `src/agent/lab/lab-driver.ts:12-16`, `:34-42`). To show each sheet, `AgentLab` must attach the node 22 port instead.
- The labs refuse to run while a production agent exists (`src/agent/browser/lab.ts:10-14`). So the node 22 sheets must accept an injected `AgentControls` and port owner, not only `useChatContext().agent`. `AgentLab` may import anything under `src/components/` and may import `production.ts` (`boundary.test.ts:85-89`).
- `AgentLab` mounts its own visible `AgentBrowserView` with no `pointerEvents` block (`src/agent/lab/AgentLab.tsx:197`). So a touch there enters user mode, and a lab run can test take-over and `resume()`.
- A lab run order: `task` (the lab auto-starts it, `AgentLab.tsx:151-157`), `step`, then a handoff command, answer it, a confirm command, answer it, then a pay command. Each command waits until the previous call has its answer.

---

## 2. Key Concepts

**AgentControls** (`src/agent/client/api.ts:67-77`). The UI half of the client: `phase()`, `start(request)`, `cancelStart(chatId, toolUseId)`, `task(chatId)`, `lastStep(chatId)`, `subscribe(listener)`, `attachUi(port)`. The UI gets it as `useChatContext().agent`, typed `ChatAgent = AgentControls & Pick<AgentClient, 'userId'>` (`src/components/chat/ChatProvider.tsx:56`). It is null on the proxied transport and while signed out (`src/lib/chat-api.ts:223-226`). Every method keys on `chatId`, not on `task_id`.

**AgentUiPort** (`src/agent/client/api.ts:40-42`). One method: `answer(request, signal)`, which returns `Promise<AnswerFor<R['tool']>>`. The client holds one port in one slot (`src/agent/client/agentClient.ts:942-954`). `attachUi` returns a detach function. Detach clears the slot only if the same port is still attached.

**ControlRequest** (`src/agent/client/api.ts:17-26`). `{ tool, chatId, toolUseId, recovered, input }`. `tool` is `confirm_listing`, `request_handoff` or `stop_at_payment`. `input` is the parsed contract input of that tool. `recovered: true` means the ask came back after a relaunch or a redispatch. The user may already have answered it before the kill, so the UI must ask again (`src/agent/client/agentClient.ts:510-513`).

**ControlAnswer** (`src/agent/client/api.ts:28-38`). `confirm_listing` returns `decision`. `request_handoff` returns `outcome`, `user_ms` and optional `host_approved`. `stop_at_payment` returns `outcome`. The client builds the result frame. The UI never builds a frame.

**TaskState and the pending Start** (C:1337-1350). The client keeps the newest `task_state` snapshot per chat (`src/agent/client/agentClient.ts:400-408`). The Start card is open when `status === 'created'`, `pending.phase === 'start'`, `pending.tool_use_id` equals the card tool use ID, and `start_grant` is absent (pattern in `src/agent/lab/lab-driver.ts:22-27`). `pending.expires_at` is the fixed 10-minute Start deadline (C:991, `HUMAN_WAIT_MS`).

**StepView** (`src/agent/client/api.ts:59-63`). `{ toolUseId, statusLine, results }` for the newest stored `browser_step` result of a chat (`src/agent/client/agentClient.ts:977-980`). It changes only after a result is stored. It holds no history, no "in progress" state and no page facts. A relaunch starts it empty (node 21 design:694).

**The one web view and its mode.** One `AgentBrowserController` exists per data store UUID (`AgentBrowserController.swift:27-32`). It owns one `ModeState`, `agent` by default (`Ports.swift:9-11`). The production host renders one `AgentBrowserView` behind the `Stack`, with `pointerEvents: 'none'` and hidden from accessibility (`src/agent/client/production.ts:56-60`, `app/_layout.tsx:29-30`).

**User mode and D51 withheld pages.** A touch on the container in `agent` mode sets `user` (`AgentBrowserController.swift:53-56`). In user mode each later action is `refused_user_control/user_control` (`StepRunner.swift:154-156`). Every page is withheld (`StepRunner.swift:432`). `loadUrl` fails `user_control` (`StepRunner.swift:119-121`). Only `resume()` returns to `agent` (`AgentBrowserController.swift:73-75`). D51 says that nothing about the page leaves the phone in user mode, except order capture (Notion 94).

**The run listener** (N21-D53, node 21 design:1412). Frames of a task run arrive with no client turn open. `DirectChatSession.onRunFrame` sends them to `onRunEvent(chatId, event, runId)` only while the agent holds the chat (`src/lib/chat/stream/DirectChatSession.ts:463-484`). `ChatProvider` feeds them to `reduceRunEvent` (`src/components/chat/ChatProvider.tsx:116`, `src/lib/chat/reduce-entry.ts:244-250`). Text becomes assistant bubbles. `agent_activity` goes to `entry.agentSteps[runId]`.

**The task statuses** (C:1297-1309). `created`, `running`, `needs_user`, `at_payment`, `user_paying`, `awaiting_confirmation`, `ordered`, `abandoned`, `aborted`, `expired`, `failed`. The final set is `ordered`, `abandoned`, `aborted`, `expired`, `failed` (C:1312). The Worker owns every transition (`kyaloonAI:src/buying/transitions.ts:42-110`). The phone never sets a status.

---

## 3. How It Works

### 3.1 Start to payment

The diagram shows the alpha path with one login handoff. The "node 22" boxes do not exist yet.

```mermaid
sequenceDiagram
    participant U as User
    participant UI as Node 22 UI
    participant C as Node 21 AgentClient
    participant N as Swift module
    participant W as Worker ChatDO
    UI->>C: attachUi(port) once per signed-in agent
    C->>W: resume with agent hello
    W-->>C: resume_complete agent ready
    U->>W: user_msg "buy X"
    W->>W: get_buy_targets, then start_purchase_task, task created
    W-->>UI: tool_use start_purchase_task (buying-ready sockets)
    W-->>C: task_state created, pending phase start
    UI->>C: task(chatId) for the Start card
    U->>UI: tap Start
    UI->>C: start(chatId, toolUseId, targetId, settings)
    C->>W: task_start
    W-->>C: task_start_granted
    C->>N: configureTask, loadUrl
    C->>W: tool_result started with page
    C-->>UI: StartOutcome started
    W-->>UI: agent_activity running (every socket)
    W-->>C: DeviceDelivery browser_step (bound socket)
    C->>N: step
    C->>W: StepResult
    C-->>UI: notify, lastStep changes
    W-->>UI: agent_activity running "Log in to continue"
    W-->>C: DeviceDelivery request_handoff kind login
    C->>UI: port.answer(request_handoff)
    U->>N: touch page, type login, mode user
    U->>UI: tap Resume
    UI->>N: resume(), mode agent
    UI-->>C: outcome resolved, user_ms
    C->>N: observe
    C->>W: RequestHandoffResult resolved with page
    W-->>UI: agent_activity running summary_line
    W-->>C: DeviceDelivery stop_at_payment
    C->>UI: port.answer(stop_at_payment)
    U->>N: tap Pay in the page
    U->>UI: tap "I ordered" or "I did not order"
    UI-->>C: outcome user_says_ordered or user_says_not_ordered
    C->>W: StopAtPaymentResult
    W-->>C: task_state awaiting_confirmation or abandoned
```

### 3.2 The Start

1. The model calls `get_buy_targets`, then `start_purchase_task` with input `{}` (C:3097). `admitWait` needs a buying-ready socket, a `get_buy_targets` result at most 15 minutes old, and no live task (`kyaloonAI:src/buying/runtime.ts:160-164`, `:35`). It builds the `TaskSpec` and creates the task in `created` (`:165-171`).
2. `deliverBatch` sends the Start `tool_use` only to buying-ready sockets (`kyaloonAI:src/llm/tool_loop.ts:341-342`). The frame has no `agent` field.
3. The phone passes that frame to the chat (`src/agent/client/agentClient.ts:832-834`). `workerFrameToEvent` maps it to a `render` event with `component: 'start_purchase_task'` (`src/lib/chat/stream/worker-frames.ts:130-142`). `ChatTool` has no case and shows "Unsupported content type." (`src/components/chat/ChatScreen.tsx:86`). History reload drops the block (`src/lib/chat/history-decode.ts:176-211`).
4. The alarm later sends `task_state` with `status: 'created'`, the `spec` and `pending` (`kyaloonAI:src/buying/effects.ts:83-92`). The card can arrive before its snapshot. The UI joins them by `pending.tool_use_id` (explorer C, item 8).
5. Start: the UI calls `agent.start({ chatId, toolUseId, targetId, settings })` (`src/agent/client/agentClient.ts:877-914`). The client checks phase, the open Start and a ready link. It sends `task_start`. Each caller waits at most 30 s (`START_TIMEOUT_MS`, `agentClient.ts:41`).
6. The Worker refuses settings above `spec.caps.max_total_inr` with `invalid_frame` (`kyaloonAI:src/buying/start-grant.ts:102`). The client does not clamp. The outcome is `refused` with that code.
7. On the grant, the client calls `configureTask` and `loadUrl`, stores and sends `started` with the page, and resolves `started` (`agentClient.ts:599-668`). The task goes `running` (`kyaloonAI:src/buying/transitions.ts:198-206`).
8. Cancel: the UI calls `agent.cancelStart(chatId, toolUseId)` (`agentClient.ts:915-932`). The client sends `cancelled`. The task goes `abandoned` (`kyaloonAI:src/buying/transitions.ts:201`).
9. Outcomes the card must show: `started`, `cancelled`, `refused { code }`, `unavailable { not_ready | no_open_start | stopped }` (`src/agent/client/api.ts:53-57`). Refusal copy exists in the Worker for each code (`kyaloonAI:src/buying/start-grant.ts:57-64`). The phone gets only the code.

### 3.3 A browser step and what the UI can show

1. The model calls `browser_step` with a `status_line` of at most 60 characters (C:485, Worker line 1990 for `BrowserStep`).
2. The phone gets one `agent_activity` `running` line with that label (point 2). The client runs the step and stores the result (`agentClient.ts:410-445`).
3. `lastStep(chatId)` then returns the new `StepView`. `subscribe` fires (`agentClient.ts:410-426`).
4. The UI can show: the label while the step runs (from the run listener), and the per-action statuses after it ends (from `lastStep`). Notion asks for a tick only on an `ok` result (Notion 72). Only `StepView.results[i].status === 'ok'` can give that. The activity status cannot, because no live `complete` frame exists (point 2), and the replayed `complete` covers any accepted result, also `no_effect` (`kyaloonAI:src/wire/public-content.ts:86-93`).
5. A feed of more than one step needs UI state that keeps each `lastStep` change, or the activity lines, or both. The client keeps only the newest step per chat.
6. The highlight box appears after an `ok` click, type, select or hover, for 600 ms, inside the web view (`StepRunner.swift:306-310`, `RuntimeSettings.swift:28`). It is visible only when the view is visible.

### 3.4 confirm_listing

1. The model calls `confirm_listing` with `status_line`, `verdict`, `evidence` and optional `observed` (C:3109-3114).
2. Issue: a verdict other than `exact` moves the task to `needs_user`. Verdict `exact` moves nothing (`kyaloonAI:src/buying/transitions.ts:165-170`, applied at `kyaloonAI:src/buying/runtime.ts:79-80`).
3. The phone asks the port for every verdict, also `exact` (`src/agent/client/agentClient.ts:164-168`). No client code answers `exact` on its own.
4. The port answers `auto_accepted` only for `exact` (C:3259). For other verdicts the card offers `user_accepted`, `user_rejected` or `cancelled`.
5. Result ladder: the answer, then `cancelled` (`src/agent/client/results.ts:158-163`). An answer that breaks I10 becomes `cancelled` with no error.
6. Close: `cancelled` gives `user_cancelled`, and the task goes `abandoned`. Each other decision gives `device_returned`, and the task goes back to `running` (`kyaloonAI:src/buying/transitions.ts:208-215`).

### 3.5 request_handoff for login and OTP

1. The prompt makes `request_handoff` the next call when the signals show `login_wall` or `otp_prompt`. A phone number field counts as a login (`kyaloonAI:src/buying/prompt.ts:3-19`, rule 4).
2. The input holds only `status_line`, `kind` and `reason` for these kinds (C:3134-3141). `reason` is secondary copy. "Native cards use fixed copy and verified facts" (C:3133).
3. Issue moves the task to `needs_user` (`kyaloonAI:src/buying/transitions.ts:166`).
4. The phone asks the port. While the sheet is open, the client sends heartbeats in the foreground every 60 s (`agentClient.ts:240-249`, C:3410). Each heartbeat renews the 30-minute device wait (C:992).
5. The user touches the page. The mode goes `user`. The user types the login or the OTP. Today the production view takes no touches (`production.ts:58`), so this step needs node 22 placement work.
6. Resume: the UI calls `AgentBrowserModule.resume()` and reads its reply envelope. Then the port resolves `{ outcome: 'resolved', user_ms }`. The node 21 port contract requires this order (node 21 design:692).
7. The client observes the page after a `resolved` answer (`agentClient.ts:497-501`, `:447-460`). If the mode is still `user`, the page is withheld. The ladder still sends `resolved` with that page, or an unavailable page (`results.ts:164-172`).
8. Close: `resolved` or `declined` gives `device_returned`, and the task goes `running`. `cancelled` gives `user_cancelled`, and the task goes `abandoned` (`kyaloonAI:src/buying/transitions.ts:208-215`).

### 3.6 request_handoff of other kinds

1. The alpha app gets kinds beyond login and OTP. The prompt sends `captcha`, `identity_check` and `location` (rule 4), `approval` with `commit_method_selected` (rule 8), `cart_cta` (rule 9), and `approval` for any question while a task runs (rule 12) (`kyaloonAI:src/buying/prompt.ts:3-19`).
2. The task block adds `approval` `unit_price_over_cap` for a price above the cap (`kyaloonAI:src/buying/prompt.ts:21-33`).
3. Every kind moves the task to `needs_user` at issue (`kyaloonAI:src/buying/transitions.ts:166`).
4. The allowed outcomes depend on the kind (C:3241, C:3264). Section 4.2 has the table.
5. If the UI never answers, the call waits up to 30 minutes from the last heartbeat. Then the Worker closes it `no_response`, and the task goes `expired` (explorer C, item 4, `kyaloonAI:src/buying/transitions.ts:184`, `:209-211`).

### 3.7 stop_at_payment

1. The prompt calls `stop_at_payment` before any action that can place or pay for the order (rule 6).
2. The Worker screens the input. A line above `max_unit_price_inr` or a total above `max_total_inr` closes the call `invalid_input` before the phone sees it (`kyaloonAI:src/buying/runtime.ts:93-103`). The Worker does not check `settings.max_total_inr` here.
3. Issue moves the task to `at_payment` (`kyaloonAI:src/buying/transitions.ts:167`).
4. The phone asks the port at once. Node 06 says the phone shows the review at once and answers once when the payment phase ends (explorer C, node 06 spec 8.4).
5. "I will pay" has no wire signal. No frame carries `payment_started`, so `user_paying` is never reached (explorer C, item 6, node 21 context:431).
6. The user pays in the page. That needs user mode and a touchable, visible view.
7. Answers: `user_says_ordered`, `user_says_not_ordered`, `abandoned` or `cancelled`. `confirmation_seen` needs an observed page with `stage === 'confirmation'` (C:3273-3274). In user mode the page is withheld with stage `unknown`, so the ladder downgrades it to `user_says_ordered` (`results.ts:173-180`).
8. Close: `confirmation_seen` or `user_says_ordered` gives `awaiting_confirmation`, which expires after 15 minutes because node 23 is not built (`kyaloonAI:src/buying/transitions.ts:40`, `:132`, `:216`). `user_says_not_ordered` or `abandoned` gives `abandoned`. `cancelled` gives `abandoned` too.

### 3.8 Take-over and resume, as built today

1. Enter user mode: only the first touch on the container in `agent` mode (`AgentBrowserController.swift:53-56`). No JS call enters it (point 4). The app going to the background does not enter it (`SceneObserver.swift:38-41`).
2. The production host blocks every touch with `pointerEvents: 'none'` (`production.ts:58`). The recognizer sits on the container (`AgentBrowserController.swift:67`). So take-over cannot start in production today.
3. In user mode the step in flight finishes its current action, later actions are refused, and every page is withheld (`StepRunner.swift:154-156`, `:432`).
4. `onModeChange` fires `{ mode }` on main for each change (`AgentBrowserController.swift:57-59`).
5. Leave user mode: `AgentBrowserModule.resume()`. It returns the mode envelope as a raw JSON string, or a `no_view` envelope when no view is current (`AgentBrowserModule.swift:36-39`). `unwrap` in `src/agent/browser/agentBrowser.ts:107-111` can parse it.
6. A kill during take-over ends it. Swift starts in `agent` mode (node 21 design:1410, Q-a).
7. No contract field tells the model "the user acted by hand". The carriers are `refused_user_control`, `withheld: 'user_control'` and `takeover_ms` (explorer C, section 3). Swift never sets `takeover_ms` (`StepRunner.swift:177`).

### 3.9 App background

1. Swift marks the app inactive on `willDeactivate` and `didEnterBackground` (`SceneObserver.swift:14-18`). An action before the change gets `not_run/not_sent` with detail `app_background`. An action in flight gets `outcome_unknown/app_backgrounded` (`StepRunner.swift:160-162`, `:239-245`).
2. The client stops heartbeats in the background (`agentClient.ts:240-243`). A handoff or payment wait then runs from its last renewal.
3. On return, the session replaces the ready socket of a held chat (`src/lib/chat/stream/DirectChatSession.ts:684-686`). The Worker rebinds the task to the new socket (`kyaloonAI:src/direct/agent.ts:96-105`) and redispatches open calls with `pending: true`.
4. A control call that is still asked in the same process joins the running ask. A receipt with no result after a restart asks the port again with `recovered: true` (`agentClient.ts:510-513`).
5. A UPI app switch is a background event. It stops heartbeats while the user pays.

### 3.10 Halt

1. `halt(error)` runs on any throw inside `receive`, a failed serial work item, or a failed ledger promise (`agentClient.ts:259-273`, `:283-301`, `:817-824`).
2. It sets `phase = 'halted'`, aborts every ask, settles every pending Start `unavailable/stopped`, and calls `notify()` (`agentClient.ts:251-273`).
3. After a halt `task()` returns null (`agentClient.ts:934`). `lastStep()` does not check the phase (`agentClient.ts:935`).
4. An aborted ask sends nothing. The Worker closes the call at its deadline. Recovery happens only at the next launch (explorer B, Flow F).
5. The UI must read `phase()` to tell "no task" from "agent stopped".

### 3.11 Sign-out

1. "Sign out" in the drawer calls `supabase.auth.signOut()` (`src/components/chat/HistoryDrawer.tsx:81-83`, `src/lib/auth-context.tsx:57-59`).
2. The `ChatProvider` auth effect closes all sessions, calls `bindChatAgent(null, true)`, which calls `agent.stop({ forget: true })`, then `clearAccountDeviceState` (`src/components/chat/ChatProvider.tsx:189-203`).
3. `stop` aborts asks, clears native tasks and forgets the ledger (`agentClient.ts:955-974`). `clearAccountDeviceState` removes the Keychain data store ID (`src/lib/device-store.ts:33-37`).
4. No code removes the `WKWebsiteDataStore` with the merchant cookies. No "Remove merchant logins from this phone?" prompt exists (explorer A, Flow 6).
5. `AgentBrowserHost` gets no agent, returns null, and the native view unmounts (`production.ts:55`).

---

## 4. The Field Tables Node 22 Renders

### 4.1 Start card

| Field | Source | Note |
|---|---|---|
| Open or not | `task.status`, `task.pending`, `task.start_grant` (C:1337-1350) | Open: `created`, `pending.phase === 'start'`, same `tool_use_id`, no `start_grant` (`src/agent/lab/lab-driver.ts:22-27`) |
| Brand and name | `task.spec.identity.brand`, `.name` (C:1129-1131) | |
| Form and strength | `identity.form`, `.strengthPerServing`, `.strengthUnit` (C:1132-1134) | |
| Pack | `identity.packQuantity`, `.packUnit` (C:1135-1136) | Both or neither (C:1139-1140) |
| Store | `target.merchantName`, else `target.marketplace` or `target.domain` (C:1173-1186) | `merchantName` is optional |
| Price | `target.expectedPriceInr`, `.priceSource`, `.observedAt` (C:1173-1186) | `priceSource` is `live` or `seed` |
| Pack match | `target.packMatch` (C:1173-1186) | `same_pack`, `other_pack`, `unknown` |
| Stock | `target.availability` (C:1173-1186) | `in_stock`, `out_of_stock`, `unknown` |
| Target choice | `spec.targets[]`, 1 to 20 (C:1283-1289) | The chosen `targetId` goes into `StartRequest.targetId` |
| Quantity | `spec.caps.quantity` (C:1252-1253) | 1 to 5 |
| Unit price cap | `spec.caps.max_unit_price_inr` (C:1254) | Derived from the first target (C:1201-1205) |
| Total cap | `spec.caps.max_total_inr` (C:1255) | Worker formula: min(100000, ceil(unit cap x quantity) + 500) (`kyaloonAI:src/buying/task-spec.ts:25-27`) |
| Settings | `TaskSettings` (C:1248), defaults C:1244 | Clamp `max_total_inr` to the total cap |
| Deadline | `task.pending.expires_at` (C:1337-1350) | Fixed, 10 minutes, no renewal |
| Card data input | none | The tool input is `{}` (C:3097) |

### 4.2 request_handoff input per kind

All kinds carry `status_line` (1 to 60) and `reason` (1 to 200) (C:3134-3141, C:485). `checkHandoffInput` sets the extra fields (C:3121-3131).

| Kind | Extra input | Allowed outcomes | Sent in the alpha by |
|---|---|---|---|
| `login` | none | `resolved`, `declined`, `cancelled` | prompt rule 4 |
| `otp` | none | `resolved`, `declined`, `cancelled` | prompt rule 4 |
| `captcha` | none | `resolved`, `declined`, `cancelled` | prompt rule 4 |
| `location` | none | `resolved`, `declined`, `cancelled` | prompt rule 4 |
| `identity_check` | none | `resolved`, `declined`, `cancelled` | prompt rule 4 |
| `cart_cta` | `target_ref` | `resolved`, `declined`, `cancelled` | prompt rule 9 |
| `stuck` | `target_ref` | `resolved`, `declined`, `cancelled` | tool description |
| `address` | none | `approved`, `declined`, `cancelled` | tool description |
| `approval` | `approval` (an `ApprovalKind`), plus `target_ref` for `commit_method_selected` | `approved`, `declined`, `cancelled` | prompt rules 8 and 12, task block |
| `outside_host` | `host` | `approved`, `declined`, `cancelled` | not named in the prompt |

Rules on the answer (C:3241-3270):

- `resolved` needs a page. The client adds it after the answer (`agentClient.ts:497-501`).
- `host_approved` is present exactly for `outside_host` with `approved`, and it equals `input.host`.
- `user_ms` is an integer from 0 to 86,400,000 (C:3144-3150).
- `ApprovalKind` values: `unit_price_over_cap`, `total_over_cap`, `unexpected_cart_line`, `substitute`, `coupon_side_effect`, `commit_method_selected` (C:1540).

Outcome effect on the task: `resolved`, `approved` and `declined` return the task to `running`, and the model decides. `cancelled` ends the task `abandoned` (`kyaloonAI:src/buying/transitions.ts:208-215`).

### 4.3 stop_at_payment input

| Field | Type | Review card use |
|---|---|---|
| `summary_line` | 1 to 60 chars (C:3164-3165) | Card title or step line |
| `lines[]` | 1 to 10 `PaymentLine` (C:3153-3160) | One row per line |
| `lines[i].title` | 1 to 120 chars | Item |
| `lines[i].pack` | optional, 1 to 60 chars | Pack |
| `lines[i].seller` | optional, 1 to 80 chars | Seller |
| `lines[i].quantity` | integer 1 to 5 | Quantity |
| `lines[i].unit_price_inr` | INR amount | Unit price |
| `lines[i].line_total_inr` | INR amount | Line total |
| `fees_inr` | optional INR amount | Fees |
| `discount_inr` | optional INR amount | Discount |
| `total_inr` | INR amount | Total |
| `address_label` | optional, 1 to 40 chars | Address label, for example "Home" |
| `delivery_slot` | optional, 1 to 60 chars | Slot |
| `coupon` | optional, 1 to 40 chars | Coupon |

No `flags` field exists. The contract says: "The app flags a gap against cart_total_inr" (C:3163). `cart_total_inr` lives in page `Signals` (C:1987-1990). No `AgentControls` method exposes page signals. The app can compute cap flags from `task().spec.caps` and `task().settings`.

| Outcome | When | Task effect |
|---|---|---|
| `confirmation_seen` | Observed page with stage `confirmation` (C:3273-3274). Withheld in user mode, so it downgrades. | `awaiting_confirmation`, then `expired` after 15 min |
| `user_says_ordered` | The user says that the order went through | `awaiting_confirmation`, then `expired` after 15 min |
| `user_says_not_ordered` | The user says that no order happened | `abandoned` |
| `abandoned` | The user leaves the payment | `abandoned` |
| `cancelled` | The user cancels, or the port rejects | `abandoned` |

Source for the effects: `kyaloonAI:src/buying/transitions.ts:208-217`, `:40`, `:132`.

### 4.4 confirm_listing input and decisions

| Field | Type |
|---|---|
| `status_line` | 1 to 60 chars |
| `verdict` | `exact`, `different_pack`, `different_product`, `unsure` |
| `evidence` | 1 to 300 chars |
| `observed.title` | optional, 1 to 200 chars |
| `observed.pack` | optional, 1 to 60 chars |
| `observed.strength` | optional, 1 to 60 chars |
| `observed.seller` | optional, 1 to 80 chars |

Source: C:3109-3114.

| Decision | Allowed for | Task effect |
|---|---|---|
| `auto_accepted` | `exact` only (C:3259) | Back to `running` |
| `user_accepted` | any verdict | Back to `running` |
| `user_rejected` | any verdict | Back to `running`, the model decides |
| `cancelled` | any verdict | `abandoned` |

### 4.5 StepView statuses

`ActionStatus` has nine values (C:1463). Each `ActionResult` also has `index`, `type`, optional `ref`, `target_id`, `reason`, `ref_hint`, `detail` and `ms` (C:1951-1966). `detail` is code text, never page text.

| Status | Meaning for the feed | Typical reason |
|---|---|---|
| `ok` | The action ran and did its job | none, or `re_resolved` |
| `no_effect` | The action ran and the page did not change as expected | `expect_failed`, `no_change` |
| `not_run` | The action did not run | `after_failure`, `not_sent`, `ref_stale`, and others |
| `refused_user_control` | The user held control | `user_control` |
| `commit_blocked` | The gate stopped a checkout route | `cart_cta` |
| `scope_blocked` | The host or scheme is outside the task | `host_outside_scope`, `external_scheme` |
| `timeout` | A read-only action ran out of time | `deadline`, `wait_expired` |
| `outcome_unknown` | The action may have run | `deadline`, `app_backgrounded`, `process_terminated` |
| `aborted` | The user stopped the step | `user_stop` |

The node 21 context has the full status and reason table (node 21 context:228-255).

---

## 5. What Exists vs What Node 22 Must Build

| Area | Exists | Node 22 must build |
|---|---|---|
| Port | `AgentUiPort` type, `attachUi`, `labUiPort`, `rigPort` (`api.ts:40-42`, `lab-driver.ts:34-42`, `testing/client-rig.ts:102-121`) | One production port, attached for the life of the signed-in agent, that routes each request to a sheet or card |
| Start card | `start`, `cancelStart`, `task` (`agentClient.ts:877-934`) | A `ChatTool` case or a new `ToolUseContent` member, a history-decode path, the card, the settings clamp |
| Step feed | `lastStep`, `subscribe`, run listener, `agentSteps` (`agent-steps.ts:62-93`) | A feed that keeps more than the newest step, and shows lines for a run with no text message |
| Handoff sheet | none | The login and OTP sheet, a Resume control, and an answer for every other kind |
| Review card | none | The card from `StopAtPaymentInput`, the payment answers, the UPI fallback text |
| Watch and take-over | One hidden host view (`production.ts:33-61`) | A placement that shows the one view, takes touches, and does not strand it |
| User mode from JS | `resume()` only (`AgentBrowserModule.swift:36-40`) | A native call to enter user mode, if "I will pay" or a Take-over button must enter it without a touch |
| Highlight of Pay | After-action highlight only (`StepRunner.swift:306-310`) | A native highlight by ref or rect, if the card must highlight Pay |
| Consent | nothing in any repo (08 excerpt 124-126) | The consent screen with the node 08 copy, and a local grant store |
| Composer during a task | Enabled (`ChatScreen.tsx:129`) | The composer rule (node 21 Q-b) |
| Halt state | `phase()` | A visible "agent stopped" state |
| Lab | Lab Worker with four commands, auto-answer port | Lab commands for the control tools, and the node 22 port in `AgentLab` |
| Tests | vitest in node, the rig, the world, fake native | Pure `.ts` modules for port routing, card models and the mode state, with tests |

---

## 6. Constraints for the Design

1. **One long-lived port.** `hello()` returns null without a port, so the phone never advertises (`agentClient.ts:865-870`). Attach the port in a component that never unmounts while the agent lives. A per-screen port stops the Worker from offering any buying tool (point 1).
2. **Detach does not un-advertise.** Detach calls `offer()`, which refreshes only when the hello becomes available (`agentClient.ts:217-221`, `:948-952`). An open socket stays buying-ready until it reconnects.
3. **An ask with no port waits forever.** `nextUi` has no time limit (`agentClient.ts:471-483`, node 21 design:1452).
4. **Implement `answer` as a named generic function with a mapped answer table.** A contextually typed arrow needs a cast. `rigPort` and `labUiPort` show the pattern (node 21 design:1452, `lab-driver.ts:34-42`).
5. **Resolve `resolved` only after the native `resume()`.** Else the client observes a withheld page (node 21 design:692). Check the `resume()` reply for `no_view` (`AgentBrowserModule.swift:36-39`).
6. **A rejection is `cancelled`, an abort is silence.** A port rejection without an abort sends `cancelled` (`agentClient.ts:494-495`). The UI must not treat its own sheet dismissal as an abort.
7. **Cancel ends the task as abandoned.** Any device answer `cancelled` gives `user_cancelled` (`kyaloonAI:src/buying/transitions.ts:214`). A "not now, keep going" choice must send `declined` or `user_rejected`.
8. **An invalid answer becomes `cancelled` with no error.** The ladder tries the answer, then falls to `cancelled` (`results.ts:130-180`). For example, `resolved` on kind `approval` ends the task.
9. **Every handoff kind must get an answer in the alpha.** The prompt sends kinds beyond login and OTP (section 3.6). An unanswered call expires the task after 30 minutes.
10. **Answer `auto_accepted` for verdict `exact`, at once, with no card.** The client asks the port for every verdict (`agentClient.ts:164-168`, C:3259).
11. **Clamp the Start settings to the spec caps.** The Worker refuses `max_total_inr` above `spec.caps.max_total_inr` (`kyaloonAI:src/buying/start-grant.ts:102`). `DEFAULT_TASK_SETTINGS.max_total_inr` is 5000 (C:1244). A 500 INR product at quantity 1 has a cap of 1150 (`kyaloonAI:src/buying/task-spec.ts:25-27`).
12. **The Start card content comes from `task(chatId)`.** The tool input is `{}` (C:3097). The card can arrive before its snapshot.
13. **No JS call enters user mode.** Only a touch on the container does (`AgentBrowserController.swift:53-56`). Take-over and "I will pay" need either the touch or a new native call (point 4).
14. **The host blocks touches.** `pointerEvents: 'none'` and hidden accessibility (`production.ts:58`). The view behind the `Stack` takes no touch (`app/_layout.tsx:29-30`).
15. **The second-view `no_view` trap.** A second `AgentBrowserView` with the same ID takes the web view and strands it on unmount (point 3). `react-native-teleport` is absent (explorer A, packages table).
16. **Do not move the view out of a window.** WebKit suspends a web view outside a window by default (Notion 102). The module sets `inactiveSchedulingPolicy = .none` (`WebKitPageDriver.swift:29`). Whether a view behind the navigator runs timers normally is still open (node 21 design:1417).
17. **Nothing about the page leaves the phone in user mode.** D51 (Notion 94). The withheld page shape meets it (`StepRunner.swift:432`).
18. **Never send `abort`.** The Worker closes the socket on it (`kyaloonAI:src/direct/frames.ts:233-259`). Stop is node 10.
19. **The task is per chat in the client.** `task`, `lastStep`, `start` and `cancelStart` take `chatId`. A route keyed by `task_id` must map back to the chat.
20. **Run frames for a chat not in memory are dropped.** `reduceRunEvent` ignores a chat outside the `chats` map (`reduce-entry.ts:244-250`). A history load shows them later.
21. **No render test harness.** vitest runs in node, includes only `src/**/*.test.ts` and `scripts/**/*.test.ts`, and no React testing library is installed (explorer A, Testing today). Put logic in `.ts` files and test it in node.
22. **No code comments.** The pre-commit hook lints TS, JS and Swift (node 21 context, constraint 28).
23. **Strict TS.** No `as any` and no `@ts-ignore`. `npm run typecheck` and `npm test` pass before each commit (explorer A, Repo rules).
24. **HeroUI Native only.** One kit, HeroUI Native 1.0.10 with Uniwind. Use the kit control where one exists. Use theme classes, no hex in screen code (04c rules R11, R12, R18, explorer A).
25. **ui-guard rules.** A file in `MIGRATED` must not import `/theme`, use `colors.`, hex colors, `ActivityIndicator` or `BottomSheetTextInput`, and must keep its `style={{` count (`src/ui-guard.test.ts:34-44`). A new theme token goes in both palette blocks (`src/theme-palette.test.ts`).
26. **Rolldown lockfile rule.** After any install, delete `node_modules` and `package-lock.json`, run `npm install`, and check that the rolldown binding count is 15 (explorer A, Repo rules). Use `npx expo install` for Expo and RN packages.
27. **CNG.** Never edit `ios/`. Native settings go in `app.json` or a config plugin (explorer A, Repo rules).
28. **Never edit the contract mirror.** A contract change ships in all three repos together (I11, Notion 137).
29. **No order gate in the alpha.** The system prompt is the only control against an order-placing click (Notion 126).
30. **The HeroUI sheet blocks the page below it.** `BottomSheet.Overlay` from `@gorhom/bottom-sheet` takes touches (explorer A, item 5). A login sheet that leaves the page usable needs an undimmed, non-blocking form.

---

## 7. Gaps Found

### 7.1 Worker

| # | Gap | Code | Effect on node 22 |
|---|---|---|---|
| 1 | Release 4 vs release 5 hash. The app lock is `sha256:09043be2…`. The Worker lock is `sha256:0f16d87c…`. | `src/agent/contracts/contracts.lock.json:4`, `kyaloonAI:src/contracts/contracts.lock.json:4` | `decideAgentAgreement` needs an exact hash (C:3688-3697, Worker line 3771). The app gets `contract_mismatch`, the socket is not buying-ready, and the model gets no buying tool (point 1). No staging run works until the app adopts the release 5 mirror. The lab Worker uses the app hash, so lab runs work. |
| 2 | The gate is off everywhere. | `kyaloonAI:wrangler.jsonc:128`, `:224`, `:322` | With the gate off, `session_ready` has no `agent` and a hello closes the socket (node 21 context:36). |
| 3 | No live `complete` or `error` activity when a device call closes. | `kyaloonAI:src/llm/tool_loop.ts:348` | The run line stays "running" until a history load. The feed must use `lastStep` for the end state. |
| 4 | No `payment_started` frame. | explorer C, item 6 | `user_paying` is unreachable. "I will pay" is local only. |
| 5 | No order capture. | `kyaloonAI:src/buying/transitions.ts:40`, `:132` | Every `awaiting_confirmation` task ends `expired` after 15 minutes. |
| 6 | No consent check. | explorer C, section 6 | The phone is the only gate (section 8). |
| 7 | No "acted by hand" carrier in the prompt. | explorer C, section 3 | Resume cannot tell the model that state changed, except through refused actions and withheld pages. |
| 8 | Node 21 context gap 1 is fixed. | `kyaloonAI:src/direct/agent.ts:96-105`, `kyaloonAI:src/durable-objects/chat-direct.ts:246` | The Worker now rebinds the task on every negotiated resume. |

### 7.2 Native

| # | Gap | Code | Effect on node 22 |
|---|---|---|---|
| 1 | No JS entry into user mode. | `modules/agent-browser/index.ts:5-10` | Take-over and "I will pay" need a touch or a new call (point 4). |
| 2 | Second view strands the web view. | `AgentBrowserView.swift:7`, `AgentBrowserController.swift:9-12` | See point 3. |
| 3 | No highlight from JS. | `HighlightOverlay.swift:9-26`, `StepRunner.swift:306-310` | "Highlights Pay" needs new native code and a target. |
| 4 | No UPI hand-off. `NavigationRule` cancels every scheme other than `https`, `about`, `blob` in both modes. No event reports it. `app.json` has no `LSApplicationQueriesSchemes`. | `NavigationRule.swift:4-7` | The UPI fallback text cannot be triggered by an event. It must be static copy on the review card. |
| 5 | No `WKUIDelegate`. | explorer B, item 12 | Dialogs and popups get WebKit defaults. Not verified on a device. |
| 6 | `resume()` with no view is a silent no-op for the mode. | `AgentBrowserModule.swift:36-39` | The UI must parse the reply. |
| 7 | `fake-native.ts` has no persistent user mode, no `resume` and no mode events. | `fake-native.ts:153-166`, `:218` | Node 22 tests need a richer fake. |

### 7.3 Contracts and app

| # | Gap | Code | Effect on node 22 |
|---|---|---|---|
| 1 | No `flags` in `StopAtPaymentInput`. No page signals on `AgentControls`. | C:3163-3173, `api.ts:59-63` | The cart-total gap flag cannot be computed today. |
| 2 | No unknown outcome for control tools. | C:3118, C:3144-3150, C:3176-3180 | After a recovery the UI must ask again. |
| 3 | The Start card renders "Unsupported content type." and vanishes on reload. | `ChatScreen.tsx:86`, `history-decode.ts:176-211` | Node 22 adds the case and a decode path. |
| 4 | Activity lines need a text message in the same run. | `ChatScreen.tsx:236` | An activity-only run shows nothing. `stepsForTurn` exists unused (`reduce-entry.ts:252`). |
| 5 | "End chat" keeps a held task running. | `src/lib/chat/agent-binding.ts:51-66` | The task runs behind a chat that shows "ended". |
| 6 | No consent, settings or profile address store. | explorer A, Storage | Node 22 picks a store. SecureStore per user is the only pattern in use. |

---

## 8. Consent

What node 08 asks (08 excerpt 9-43):

- Two purposes, `ai_chat` and `buying_agent`, each with its own notice, version, grant and withdrawal (08-R1).
- 08-R3: the phone runs no browser tool and uploads no page text before the `buying_agent` grant.
- 08-R4: the proxy refuses Start results and browser-tool results without `buying_agent`.
- 08-R5: the Worker gets a consent snapshot and checks it before page content goes into a model call.
- 08-R10: the API serves the notice by purpose, version and locale with a SHA-256 hash. The grant carries version and hash.
- 08-R11, R12, R16: a clear "I agree", an equal "Not now", one scroll view, 16 pt text. A notice shows only when the user taps a feature that needs it, never at launch.
- 08-R17 to R20: an `agent_consents` table with one row per grant.
- 08-R23 to R25: withdrawal in Settings, which stops a task and deletes phone data.
- The notice text 1.0 has two open values, `MODEL_PROVIDER` and `PROVIDER_RETENTION`. "The notice cannot ship with a placeholder" (08 excerpt 47).

What exists: no consent copy, no route, no table, no API, no proxy gate and no Worker check in any repo (08 excerpt 124-126, explorer C section 6). On the direct transport the RealDose proxy is not in the path.

What a phone-only alpha gate can satisfy:

| Rule | Phone-only gate | Why |
|---|---|---|
| 08-R3 | Yes | If the app attaches the port only after the grant, the phone never advertises, the Worker offers no buying tool, and no device call arrives (point 1). |
| 08-R11, R14, R16 | Yes | These are screen rules. |
| 08-R12 | Partly | The alpha has no "Buy with agent" entry point (Notion 85 is after the alpha). Without a port the model cannot start a task, so the notice must come before the user asks to buy. That conflicts with "only when the user taps a feature". |
| 08-R4 | No | No proxy is in the direct path. The Worker accepts results without a consent check. |
| 08-R5 | No | No snapshot exists. |
| 08-R10 | No | No API serves a hashed notice. The app can only embed the text. The two placeholders are still open. |
| 08-R17 to R20 | No | No table. |
| 08-R9, R23 to R25 | Partly | A local grant can hold a version. Withdrawal must detach the port, and detach does not un-advertise an open socket (constraint 2). |

Apple guideline 5.1.2(i) needs consent before the first model call that sees a page (08 excerpt 5). A port that attaches only after the grant meets that order on the phone.

---

## 9. Stale or Wrong Notion Claims

| Notion claim | What the code says | File:line |
|---|---|---|
| "Buy with agent replaces Linking.openURL (ToolCards.tsx:38)" (Notion 85) | The call is at line 47. It uses `Linking` from `react-native`. | `src/components/chat/ToolCards.tsx:2`, `:47` |
| "A native box highlights each target before the action" (Notion 44) | The box appears after an `ok` action, for 600 ms. | `StepRunner.swift:306-310`, `RuntimeSettings.swift:28` |
| ReviewCard "flags" (Notion 74) | `StopAtPaymentInput` has no flags. The app must compute them. The cart-total flag needs page signals that the UI cannot read. | C:3163-3173 |
| "I will pay switches to user mode, goes full screen, and highlights Pay" (Notion 74) | No JS call enters user mode. No JS highlight exists. No frame carries `payment_started`. | `modules/agent-browser/index.ts:5-10`, explorer C item 6 |
| "Native sheets (TrueSheet ...)" and gorhom "skip" (Notion 98, 103, 105) | TrueSheet is absent. `@gorhom/bottom-sheet` is installed and used through HeroUI `BottomSheet` in `ProductSheet`. | `package.json:19`, explorer A packages table |
| react-native-teleport "spike" (Notion 102) | Not installed. | explorer A packages table |
| "Pause triggers: ... the app going to the background" (Notion 47) | Background does not change the mode. It gives `not_run` or `outcome_unknown` to actions. | `SceneObserver.swift:38-41`, `StepRunner.swift:160-162` |
| "Resume ... tells the agent the user acted by hand" (Notion 46) | No field or prompt rule carries this text. | explorer C section 3 |
| "confirm_listing: any verdict other than exact opens an approval card" (Notion 147) | Correct for the card. The phone port is still asked for `exact` and must answer `auto_accepted`. | `agentClient.ts:164-168` |
| Handoff kinds "login, OTP, CAPTCHA, location, identity check, outside host, cart CTA, stuck" (Notion 148) | The contract has 10 kinds. `address` and `approval` are missing from the list. | C:1537 |
| "stop_at_payment ... Ends the agent part of the task" (Notion 149) | The call stays open while the user pays. The phone answers once at the end. | explorer C, node 06 spec 8.4 |
| Task states include `user_paying` (Notion 151) | No driver reaches `user_paying`. | explorer C item 6 |
| "₹5,000 cap per task" (Notion 83) | The default is 5000, but the Worker refuses settings above the spec cap. | C:1244, `kyaloonAI:src/buying/start-grant.ts:102` |
| "Alpha: the login and OTP handoff sheet" (Notion 77) | The alpha also gets `captcha`, `identity_check`, `approval`, `cart_cta` and `confirm_listing` `different_pack`. | `kyaloonAI:src/buying/prompt.ts:3-33` |

---

## 10. Open Questions for the Owner

1. **Consent placement.** Without a port, the Worker offers no buying tool. Does the alpha show the notice at the first buying request, at sign-in, or from a settings switch? 08-R12 forbids the notice at launch.
2. **Consent copy.** `MODEL_PROVIDER` and `PROVIDER_RETENTION` are open. May the alpha ship an embedded copy with these values filled in, without the API of 08-R10?
3. **Other handoff kinds in the alpha.** One generic sheet with "Done", "Skip" and "Cancel task", or `cancelled` for every kind except login and OTP?
4. **User mode from JS.** Is a native call to enter user mode in node 22 scope, or does node 12 phase C own it?
5. **View placement.** Restyle the one host view, or add a teleport library? A teleport needs a spike on RN 0.88.
6. **Highlight Pay.** Drop it for the alpha, or add a native highlight by rect?
7. **UPI.** Keep `NavigationRule` blocking `upi:` and show static fallback text, or wait for node 12 phase C?
8. **Release 5 mirror.** Who cuts the app release 5 contract PR before the first staging run?
9. **Review card flags.** Compute only cap flags from the task, or extend `StepView` with `cart_total_inr`?
10. **Composer during a task.** Disable it, or let messages go and show `tool_pending`?
11. **Sign-out prompt.** The alpha forgets always and keeps cookies. Does the alpha need the "Remove merchant logins" prompt and a native data store removal?
12. **Step feed source.** Keep a list of `lastStep` changes in UI state, show the activity lines, or both?

---

## 11. Where Things Live

### App (`kyaloon-app`)

| Area | Path |
|---|---|
| Root layout and the host mount | `app/_layout.tsx` |
| Client API for the UI | `src/agent/client/api.ts`, `src/agent/client/index.ts` |
| Client implementation | `src/agent/client/agentClient.ts`, `src/agent/client/results.ts` |
| Production factory and host | `src/agent/client/production.ts` |
| Import boundary test | `src/agent/client/boundary.test.ts` |
| Test kit | `src/agent/client/testing/` (`client-rig.ts`, `world.ts`, `fake-worker.ts`, `fake-native.ts`, `lab-worker.ts`) |
| Lab | `app/(dev)/agent-lab.tsx`, `src/agent/lab/AgentLab.tsx`, `src/agent/lab/lab-driver.ts`, `scripts/agent-lab/worker.mjs` |
| Browser lab | `app/(dev)/browser-lab.tsx` |
| Browser wrapper and data store | `src/agent/browser/agentBrowser.ts`, `src/agent/browser/dataStore.ts`, `src/agent/browser/lab.ts` |
| Expo module | `modules/agent-browser/index.ts`, `modules/agent-browser/ios/AgentBrowserModule.swift`, `AgentBrowserView.swift` |
| Swift controller and WebKit | `modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/` (`AgentBrowserController.swift`, `SceneObserver.swift`, `TouchPauseRecognizer.swift`, `HighlightOverlay.swift`, `WebKitPageDriver.swift`) |
| Swift logic | `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/` (`Ports.swift`, `StepRunner.swift`, `NavigationRule.swift`, `RuntimeSettings.swift`) |
| Chat state | `src/components/chat/ChatProvider.tsx`, `src/lib/chat/reduce-entry.ts`, `src/lib/chat/agent-steps.ts`, `src/lib/chat/agent-binding.ts` |
| Chat screen and cards | `src/components/chat/ChatScreen.tsx`, `ToolCards.tsx`, `ProductSheet.tsx`, `HistoryDrawer.tsx` |
| Frames to events | `src/lib/chat/stream/DirectChatSession.ts`, `src/lib/chat/stream/worker-frames.ts`, `src/lib/chat/history-decode.ts` |
| UI guards | `src/ui-guard.test.ts`, `src/theme-palette.test.ts` |
| Contracts mirror | `src/agent/contracts/agent-contracts.ts`, `src/agent/contracts/contracts.lock.json` |
| Node 21 docs | `docs/superpowers/specs/2026-10-15-node-21-agent-client-design.md`, `docs/superpowers/specs/2026-10-15-node-21-agent-client-context.md` |

### Worker (`kyaloonAI`, `b50f110`)

| Area | Path |
|---|---|
| Buying tool specs | `kyaloonAI:src/buying/tools.ts` |
| Surface, admission, screens | `kyaloonAI:src/buying/runtime.ts`, `kyaloonAI:src/buying/hooks.ts` |
| Transitions and deadlines | `kyaloonAI:src/buying/transitions.ts` |
| Task spec and caps | `kyaloonAI:src/buying/task-spec.ts` |
| Start grant | `kyaloonAI:src/buying/start-grant.ts` |
| Buying prompt | `kyaloonAI:src/buying/prompt.ts` |
| Task snapshots | `kyaloonAI:src/buying/effects.ts`, `kyaloonAI:src/buying/task-store.ts` |
| Tool loop and delivery | `kyaloonAI:src/llm/tool_loop.ts`, `kyaloonAI:src/llm/model-step.ts`, `kyaloonAI:src/llm/validate-call.ts`, `kyaloonAI:src/llm/server-outcomes.ts` |
| Socket fan-out | `kyaloonAI:src/direct/broadcast.ts`, `kyaloonAI:src/direct/agent.ts` |
| Resume and agreement | `kyaloonAI:src/durable-objects/chat-direct.ts`, `kyaloonAI:src/durable-objects/chat.ts` |
| Gate | `kyaloonAI:wrangler.jsonc` |
| Contracts and lock | `kyaloonAI:src/contracts/agent-contracts.ts`, `kyaloonAI:src/contracts/contracts.lock.json` |
| Node 14 design | `kyaloonAI:docs/superpowers/specs/2026-10-14-node-14-browser-tools-design.md` |
