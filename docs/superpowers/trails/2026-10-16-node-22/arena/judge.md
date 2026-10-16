# Node 22 arena: judge report

Date: 2026-10-16. Inputs: `brief.md`, the context doc sections 1 to 11, `candidate-1.md` (one pure model), `candidate-2.md` (routes are the state), `candidate-3.md` (the chat is the surface). I checked the claims against the code at `5322b8e` and the Worker at `b50f110`.

Code facts that decide the breaks below:

- `askControl` binds an ask to the port that is attached at that time (`agentClient.ts:485-502`). A port that attaches later never sees the old ask. A rejection without an abort sends `cancelled` (`:494-495`).
- Each delivery runs in a per-key `serial` queue (`agentClient.ts:293-307`, `:778`). A port promise that never settles holds that queue and the client `asks` entry for the life of the process.
- The `request_handoff` ladder ends with `cancelled` plus the same `user_ms` (`results.ts:164-172`). A `user_ms` outside 0 to 86,400,000 fails every rung. Then `buildResultFrame` throws and `serial` halts the client.
- The native work queue is concurrent (`AgentBrowserModule.swift:4`). `takeOver()` and `resume()` can run at the same time.
- Every existing native call has a backstop (`agentBrowser.ts:56-77`, `QUICK_CALL_BACKSTOP_MS = 15_000`). The codebase treats a native call that never returns as a real failure.
- Swift sends `onModeChange` only when the mode changes (`Ports.swift:22-29`). `getMode()` returns `no_view` before a view attaches (`AgentBrowserModule.swift:49-53`).
- HeroUI puts `PortalHost` after all children of `HeroUINativeProvider` (`heroui-native/.../provider.js:77`). A HeroUI sheet draws above the agent host.

---

## 1. Scores

Scale 1 to 5. The criteria are the six rubric items of the brief.

| Criterion | C1 one pure model | C2 routes are the state | C3 the chat is the surface |
|---|---|---|---|
| 1. Safety and contract truth | 5 | 4 | 3 |
| 2. Web view integrity | 4 | 4 | 3 |
| 3. Fit with existing code | 4 | 3 | 2 |
| 4. Interface depth and reader load | 4 | 3 | 3 |
| 5. Testability | 5 | 4 | 4 |
| 6. Scope discipline | 5 | 3 | 2 |
| **Total** | **27** | **21** | **17** |

### Evidence, candidate 1

1. Safety 5. The `commit` family has no `approve` choice (Type sketch `FamilyChoices`). One `modeCall` allows one native mode call at a time (Transition table, mode rows). "End task" has no `modeCall` guard, so a slow native call never blocks it. Normalization sends `[resume, answer]` for every exit from user mode (Transition table, normalization). A backstop clears a mode call that never returns (Open questions 7). The clamp of `user_ms` is explicit (Type sketch notes).
2. Web view 4. One layer above the `Stack`, no unmount, no `zIndex` change, and the view keeps one size in hidden and Watch (The browser layer, `frameOf` table). Test 6 makes "the size changes only in user mode" a property. Minus one: the cold-start mode read leaves `mode = 'unknown'`, and that disables the Take over button (break C1-1).
3. Fit 4. `ChatProvider` does not change. `ChatScreen` gets one case and the composer lock (Call site 2). Minus one: it moves `AgentBrowserHost` out of `production.ts` into a component. That is allowed (context 1.1 point 4), but it is a move that candidate 3 shows is not necessary.
4. Depth 4. Each field has one writer event (The data structure first). The tables use `satisfies` over the contract enums (`HANDOFF_FAMILY`, `APPROVAL_FAMILY`, `STATUS_RULES`). Minus one: one reducer holds asks, mode, Start, consent, feed and route. A reader must learn the normalization rule and the `modeCall` owners before a change.
5. Testability 5. A pure reducer, fast-check properties for "one answer per key", D5, D7 and the frame rule (Test plan, model tests 3 to 6). `fake-native.ts` gets a real mode that refuses steps in user mode (Test plan, last paragraphs). `fast-check` is already a dev dependency (`package.json:70`).
6. Scope 5. Only the alpha list. One Swift method. No package. The lab change sits behind a switch (Module map, Device check).

### Evidence, candidate 2

1. Safety 4. The port rejects on abort, so the client returns `ABORTED` and frees its queue (The keyed registry, port pseudocode). `AnswerRule<'resolved'>` forces `before: 'resume_required'` in the type (Families, copy tables and answer rules). Minus one: a swipe hides an ask, and a hidden ask can run to the device deadline (Dismissal per kind, Tradeoffs). `busy` blocks every choice, also "End task", while `resume()` waits with no backstop (The session, `choose`).
2. Web view 4. The host never changes its parent, and `SafePresentation` keeps `fullScreenModal` out of the route table by type (The route table, The one web view). Minus one: the first Watch changes the view from full screen to 55 % while the agent can act, and the host lags behind a push or a pop (Tradeoffs, Open questions 3).
3. Fit 3. The `ChatScreen` diff is small (Call site 1). But the design adds three routes, one nested `formSheet` route, a presenter that drives the router, a change to `worker-frames.ts`, and a lab that loses its own view (Module map, Edits).
4. Depth 3. The session has 17 methods (Interface depth). State lives in five stores (Data structures first). The derived navigation needs a mental simulation of the presenter, and break C2-1 shows the cost. `LOCK_STATUSES` is a `Set`, not a total map over `TaskStatus` (The run stage).
5. Testability 4. A good table test of `routeIntent` (Test plan, navigation). Minus one: `fakeMode` does not connect to the fake step engine, and the consent test is red on purpose (Test plan, consent test 2). The repo needs `npm test` green before each commit (context constraint 23).
6. Scope 3. The `hidden` and `left` attention model, the strip with rows for other chats, and the lab rework are more than the alpha needs (Shape, Attention state).

### Evidence, candidate 3

1. Safety 3. The outcome tables have per-policy types, and one loop checks every button against `validateControlResult` (Type sketch `ask-rules.ts`, Test plan 1). The `noticeReady` gate is good (Type sketch `consent.ts`). Minus two: `act` sets stage `takeover` before `takeOver()` replies and has no single-flight rule (break C3-1). `working` blocks "End task" while `resume()` waits with no backstop (break C3-2). `userMs` has no stated clamp. `BUYING_AGENT_NOTICE.links` has a privacy URL and an email that no source gives.
2. Web view 3. One host, style only, no `zIndex` (The view: one host, one stage, style only). Minus two: the page height changes between split, Watch route and take-over while the agent can act (Tradeoffs, Open questions 3). The host covers the chat screen, so the drawer and `ProductSheet` need suspend rules (Layout math of the split).
3. Fit 2. It keeps `AgentBrowserHost` in `production.ts`, which is the smallest host change. But it has the largest chat diff: `chat-types.ts`, `history-decode.ts`, `reduce-entry.ts`, eight additions to `ChatScreen.tsx`, and a drawer swipe rule. It also deletes `labUiPort`, `LAB_ANSWERS` and `autoStart` from node 21 code (Module map).
4. Depth 3. Four pure files, but three owners join at read time: the anchor message, the store ask and the client task (Data structures first). `act` is imperative async code, not a pure transition.
5. Testability 4. The contract loop, the rig tests and the decode tests are good (Test plan). The fake `ModePort` lives in the test file and does not model step refusal.
6. Scope 2. The split Watch on the chat screen, the anchors, `AskChip`, the history decode and the lab-driver deletion are outside the alpha list (Module map).

---

## 2. Break search

I traced each break class of the judge brief through the candidate state machines and the client code. "None found" means I searched and found no path.

### Candidate 1

**C1-1. Take over button stays off after every cold start.** Class: take-over, not on the brief list, but real.

1. Sign-in creates the agent. `ChatAgentUi` creates the store in `useMemo` (The provider).
2. The store runs `BOOT_EFFECTS` at once: `read_mode` calls `getMode()`.
3. The data store loads in an effect after that, so no view is attached. `withBridge` returns `no_view` (`AgentBrowserModule.swift:49-53`).
4. The `read` row sets `mode = 'unknown'` (Transition table, mode rows).
5. Swift sends `onModeChange` only on a change (`Ports.swift:22-29`). No event comes.
6. `canTakeOver` and the `free_take_over` row need `mode === 'agent'` (Selectors, `runViewOf`). The run screen "Take over" button does nothing.

A touch on the page still works, and the ask-level Take over still works. Open question 8 of the candidate says "Take over stays available". That is not true for the free button. Fix: read the mode again when the view mounts, or treat `unknown` as `agent` for this guard (the candidate 2 rule).

**C1-2. An abort leaves the port promise open.** Class: no wire break.

1. A login ask is open. The waiter is in the store.
2. The Worker sends a final `task_state`. `endTask` aborts the ask (`agentClient.ts:395-398`).
3. The store removes the waiter and applies `ask_aborted`. It never rejects (Type sketch `agent-ui-store.ts`, pseudocode).
4. `askControl` waits forever. The client `asks` entry and the `serial` queue of that key stay in memory.

Nothing goes to the Worker, so the abort stays silent. Fix: reject on abort, as candidate 2 does.

Other classes:

- No answer or two answers: none found. Each kind has a choice path (Selectors, `choicesOf`). The model removes the ask before the `answer` effect, so a second tap finds no ask.
- `validateControlResult` refusal: none found. `HANDOFF_FAMILY` matches `RESOLVE_HANDOFF_KINDS` (`agent-contracts.ts:3241`). `host_approved` comes only from `approve` on `outside_host`. `user_ms` is clamped.
- `resolved` in user mode or after `no_view`: none found that is particular to C1. The shared race is in section 2.4.
- `approved` for `commit_method_selected`: none found. The family has no `approve`.
- `no_view` after a route change, sheet, chat switch, take-over or relaunch: none found. The view never unmounts and never moves.
- Start without consent: none found. `consent_agreed` sends `[save_consent, start]` in order.
- `max_total_inr` above the cap: none found. `startRequestOf` takes `min(5000, caps.max_total_inr)`.
- Page data in user mode: none found.
- Recovered ask: it always shows, as a sheet over the current screen. It does not show the chat name. On a phone with two chats, the user can answer it while another chat is on screen (the candidate's open question 4). The answer goes to the right call.
- Hidden host stops: none found. The layer stays in the window at opacity 0.

### Candidate 2

**C2-1. The presenter drops a repeated intent, so a new ask does not open.** Class: request waits.

1. The user taps Start in chat A. The task goes `running`.
2. At `/`, `routeIntent` gives `open_run(A)`. The presenter stores stamp S = `"/" + "" + open_run(A)` and pushes the run route (Navigation, presenter pseudocode).
3. At `/task/A` no ask is open, so the intent is `stay`. A `stay` does not change the stamp.
4. The user goes back. `leave(A)` adds A to `left`. At `/` the intent is `stay`.
5. `request_handoff` kind `login` arrives. The port clears `left` for A.
6. At `/` the intent is `open_run(A)` again. The stamp equals S. The presenter returns and pushes nothing.
7. Call site 1 says that the strip lists the asks of another chat. The dismissal table says that the strip shows the ask. The design does not settle this. In both readings, the presenter does not open the login sheet. The user must find it and tap it.

In the foreground, heartbeats renew the call, so it waits with no end. Fix: clear the stamp on `stay`, or put the session version in the stamp.

**C2-2. A swipe hides an ask, and the ask can expire.** Class: no answer until the 30-minute wait.

1. A `request_handoff` sheet opens. The user swipes it down.
2. `closed` marks the ask `hidden` (Attention state). The user leaves the run route, so the chat is in `left`.
3. The user puts the app in the background. Heartbeats stop (`agentClient.ts:240-243`).
4. After 30 minutes the Worker closes the call `no_response`, and the task goes `expired`.

The candidate accepts this in Tradeoffs. Candidates 1 and 3 never let an open ask leave the screen.

**C2-3. A slow `resume()` locks the ask, also "End task".** Class: no answer.

1. The user taps Done. `choose` adds the key to `busy` and awaits `mode.resume()` (The session, `choose`).
2. The native call does not return. The design has no backstop (Mode section).
3. Each later `choose` on that key returns `busy`, also `end_task`.

The codebase backstops every native call (`agentBrowser.ts:56-77`), so this case is in scope.

**C2-4. Process break.** The consent test fails on purpose until the owner gives `PROVIDER_RETENTION` (Test plan, consent test 2). That blocks every commit (context constraint 23).

Other classes:

- Two answers: none found. `settle` succeeds once per key, and `busy` stops a double tap.
- `validateControlResult` refusal: none found. The contract-truth test runs every choice.
- `resolved` after `no_view`: none found. `resume_required` checks `ok` and mode `agent`.
- `approved` for `commit_method_selected`: none found. `FamilyOutcomes['method']` has no `approved`.
- `no_view` after a route change or sheet: none found. Only `card`, `formSheet` and `modal` are allowed, and the presenter view stays in the window.
- Start without consent, cap above the spec: none found. The design also resumes user mode before `start()` (`runStart`), because `loadUrl` fails in user mode.
- Page data in user mode: none found.
- Recovered ask: it shows for the active chat and in the strip for other chats. After a UPI kill, a user who paid must tap "I will pay" and then "I paid". That works but is slow.
- Hidden host stops: none found.

### Candidate 3

**C3-1. Two native mode calls can run at the same time.** Class: `resolved` while the browser is in user mode. The window is small. The design has no rule against it.

1. A `login` ask is at stage `card`. The user taps Take over.
2. `act` sets stage `takeover` and emits before it awaits `mode.takeOver()` (Type sketch `agent-ui.ts`, `act` pseudocode).
3. The overlay shows "Resume agent" at once. The user taps it.
4. `planAction` refuses only stage `working`. Stage `takeover` passes, so `act` calls `mode.resume()`.
5. Both calls run on the concurrent native queue (`AgentBrowserModule.swift:4`). If the `resume` block and its `getMode` run first, the reply is `agent`.
6. `settle` sends `resolved`. Then the `takeOver` block sets `.user`.
7. The client observes a withheld page and sends `resolved` with it.

Fix: one native mode call at a time (candidate 1 `modeCall`), and set the hand stage only after the `takeOver` reply says `user`.

**C3-2. A slow `resume()` locks the ask, also "End task".** Class: no answer.

1. The user taps Resume. `act` sets stage `working` and awaits `mode.resume()`.
2. The native call does not return. `nativeModePort` has no backstop.
3. `planAction` returns null for every action in stage `working`, also `end`.

**C3-3. `user_ms` has no stated clamp.** Class: answer refused. This is a risk, not a proven path.

1. A `login` ask is in stage `takeover` with `since` from the wall clock.
2. The user moves the phone clock back. Resume gives a negative `userMs(since, now)`.
3. Every rung of the ladder fails, also the final `cancelled` rung, because it reuses `user_ms` (`results.ts:171`).
4. `buildResultFrame` throws. `serial` halts the client (`agentClient.ts:298-300`).

**C3-4. An abort leaves the port promise open.** The same leak as C1-2. The port returns "a promise that never settles" after an abort (`agent-ui.ts` pseudocode).

Other classes:

- Two answers: none found for the answer plans. `working` blocks a second tap.
- `approved` for `commit_method_selected`: none found. `COMMIT_METHOD_OUTCOME` is `'declined' | 'cancelled'`.
- `no_view`: none found. The host changes style only.
- Start without consent, cap above the spec: none found. `noticeReady` also stops a Release Start until the owner value exists.
- Page data in user mode: none found. `release_after` answers the payment before the hand-back, and no page is read.
- Recovered ask: none found. The card or the banner shows it. A recovered payment shows "I paid" first.
- Hidden host stops: none found.

### 2.4 Shared residual risks

These apply to all three. No candidate makes them worse than the others, except where noted.

1. Resume to observe race. `resume()` replies `agent`. A touch sets `user` before the client observes. The client sends `resolved` with a withheld page (`agentClient.ts:500`). D51 holds and the contract accepts it. Candidate 3 names it (Open questions 8) and turns touches off while a resume is in flight.
2. WebKit at opacity 0 above the `Stack`. All three move the host from behind the `Stack` to above it at opacity 0. The device lab must run one full step with the host hidden.
3. Two live tasks in two chats share one web view. Each candidate assumes one live task. Candidate 2 asks the owner (Open questions 5).

---

## 3. Base pick

**Base: candidate 1, one pure model.**

Reasons:

1. The safety rules live in one pure transition table. A maintainer adds a kind to a `satisfies` table, and the compiler and the property tests show each place that must change.
2. `modeCall` is the one owner of "a native mode call is in flight". This rule stops C3-1. "End task" stays free of that guard, so C2-3 and C3-2 cannot occur.
3. The frame rule "the view changes size only in user mode" protects the step engine. A property test keeps it true.
4. It has the smallest change to the chat code and no new route. A sheet that cannot close has no dismiss path to map to an answer.
5. Its two defects (C1-1, C1-2) are local. Each fix is one row or one line.

---

## 4. Grafts into the base

From candidate 2:

1. Reject the port promise on abort (The keyed registry, port pseudocode). This fixes C1-2. The client then returns `ABORTED` and frees its queue.
2. Treat `mode: 'unknown'` as `agent` for the Take over guard, and read the mode again when the view mounts (Navigation note). This fixes C1-1.
3. Encode D7 in a type: `AnswerRule<'resolved'>` with `before: 'resume_required'` (Families, copy tables and answer rules). In the base, derive the `resolve` rows of the reducer from one typed answer table.
4. Resume user mode before `start()` (`runStart`). The base frame makes this path hard to reach, but the guard costs one effect and removes a failed first `loadUrl`.
5. A Give control back choice in the payment take-over (`give_back`), so a wrong "I will pay" tap can return to the review card without an answer.

From candidate 3:

1. The `noticeReady(PROVIDER_RETENTION, debug)` gate (Type sketch `consent.ts`). A Release build cannot start until the owner value exists, a Debug build shows a marker, and the tests stay green.
2. For a recovered `stop_at_payment`, show "I paid" and "I did not pay" first (buttonsFor, "payment card recovered"). This covers an app kill during the UPI switch.
3. Turn page touches off while a resume is in flight. In the base, `frameOf` sets `touches = false` while `modeCall` is a `resume`. This makes the shared race of 2.4 item 1 smaller.
4. The Start result decode in `history-decode.ts` (`startResults`), so a reloaded Start card shows "started" or "cancelled", not "waiting".
5. The "Another chat needs you" line with an Open button (`AgentBanner`). Put it on the base sheet when the ask chat is not the active chat. This answers open question 4 of the base.

---

## 5. Rejects

Candidate 2:

1. Routes as the state: the presenter, the stamps and the two-step push. Break C2-1 shows that a dedupe rule in an effect can drop a real ask. The base shows each ask with no router step.
2. Swipe to hide an ask. Break C2-2 shows that an ask can leave the screen and expire. An approval must stay on screen until a button answers it.
3. The consent test that is red on purpose. It blocks every commit. Use the candidate 3 gate.
4. Removal of the Start card from the transcript (`worker-frames.ts`). The card loses its place in the chat, and the change touches shared stream code.

Candidate 3:

1. The split Watch on the chat screen. The page height changes while the agent acts, and the host covers a screen that has a drawer and sheets. The alpha scope puts Watch on the run route (D11 and the alpha list of the brief).
2. Control activities as chat messages in `reduce-entry.ts` and `history-decode.ts`. Three owners join at read time, and the chat reducer gets buying logic.
3. Deletion of `labUiPort`, `LAB_ANSWERS` and `autoStart`. That is node 21 code and `lab-driver.test.ts` uses it. Keep it behind the lab switch, as the base does.
4. `BUYING_AGENT_NOTICE.links` with `https://kyaloon.com/privacy` and `support@kyaloon.com`. No source gives these values. A legal notice must not hold invented values. Ask the owner, as base open question 1 does.
5. A hand stage that starts before the native reply (C3-1). The stage must follow the confirmed mode.

Candidate 1 (keep the shape, change these):

1. The boot `read_mode` before a view exists (C1-1). Read on view mount.
2. The pending port promise after an abort (C1-2). Reject.
3. Keep the Watch clip of a full-height page, but check it on a device. The highlight box of an action below the clip line is not visible in Watch.
