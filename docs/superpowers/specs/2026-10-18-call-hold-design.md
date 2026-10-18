# The 60 s call hold

Date: 2026-10-18. Stacked on PR #30 (control hand-back). Source: owner rule 4 of `2026-10-16-control-hand-back-design.md`, second half: "A device call that arrives while the user has control waits on the phone, for 60 s at most, and then runs. It does not fail." PR #30 left it out (HB-D11) and named its place: after `active.claim` in `runStep`, outside `native()`. The owner asked for it on 2026-10-18.

## Problem

Today a `browser_step` that arrives while the user holds the page runs at once. Swift refuses every action with `refused_user_control` and returns a withheld page. The model then sees a refusal for a step that only had to wait. In node 22 this happens during a free hold: the user tapped the Watch area or Take over, and the agent keeps working.

## Usage (caller's view)

> A browser step that arrives while the page is in user mode waits on the phone. When the user gives the page back (Resume agent, a hand-back, a chore return), the step runs at once. After 60 s it runs anyway, and Swift refuses its actions as today. If the task ends during the wait, the step never reaches Swift.

```ts
const end = await holdForAgent({ getMode: deps.browser.getMode, now: deps.now, sleep, stopped: () => !tasks.has(chatId) || closedTask(chatId, call.taskId) })
if (end === 'stopped') return CLOSED
return native(async () => { /* configureTask + step, unchanged */ })
```

## Shape

- A new pure-ish helper `holdForAgent` in `src/agent/client/call-hold.ts`. Its inputs are injected: `getMode`, `now`, `sleep`, `stopped`, and the limits. It returns `'agent' | 'timed_out' | 'stopped' | 'unknown'`.
  - It reads the mode once. Mode `agent` returns `'agent'` at once, with no sleep.
  - Otherwise it polls every 500 ms until the mode is `agent`, `stopped()` is true, or 60 s pass from the start of the hold.
  - A failed `getMode` (no view, timeout) returns `'unknown'`, and the step runs. Swift decides.
- `runStep` calls it after the task and request checks and before `native()`. `'stopped'` returns `CLOSED`. Every other end runs the step as today.
- The client logs `agent.call_hold` with the chat, the tool use ID, the end and the held time, only when the step waited.
- No new UI. The free banner already says "You are in control. The agent waits." After 60 s the copy of `refused_user_control`, "Waited while you were in control.", becomes true.

## Decisions

| ID | Decision | Why |
|---|---|---|
| CH-D1 | The hold is in the client, after `active.claim` in `runStep`, outside `native()`. | The place PR #30 named. Outside the mutex, so other chats, the chore read and `observe` go on. |
| CH-D2 | The mode comes from polling `browser.getMode()` every 500 ms. No new event feed. | `getMode` exists, skips the native queue and costs a few ms. An event feed needs the generation ordering a second time. A tap waits at most 500 ms more. |
| CH-D3 | Only `browser_step` holds. `loadUrl` at Start does not. | A Start runs after the Start resume, so the page is in agent mode. The spec of PR #30 named `runStep`. |
| CH-D4 | After 60 s the step runs and Swift refuses it. | Owner rule 4: "then runs". The refusal is the honest result. |
| CH-D5 | The hold does not share a budget with `challengeWaitMs`. | The client step backstop (deadline 30 s + 70 s) starts at the native call, after the hold. Swift can take 30 s + 60 s (challenge wait) = 90 s, under the 100 s backstop, with or without a hold. The worst device call is 60 + 90 = 150 s, far under the 30 min Worker device wait. The "one budget" note in PR #30 came from a native placement that this design does not use. |
| CH-D6 | A kill during the hold recovers as `outcome_unknown/app_restarted`, as for any claimed step. | The ledger claims before `perform`. Claiming after the hold would let a duplicate delivery run the step twice. |
| CH-D7 | The free-hold store test changes: a step during a free hold waits, then runs `ok` after Resume agent. A second test keeps the refusal after 60 s. | The behavior changes on purpose. |

## Plan

Each task ends with its own check. Commit after each task. `npm run typecheck` and `npm test` pass before each commit.

1. `src/agent/client/call-hold.ts` and its unit tests with fake time: agent at once (one read, no sleep), user then agent, user for 60 s (`'timed_out'` at exactly 60 s, not before), stopped, a failing read (`'unknown'`).
2. Wire it into `runStep` with `deps.now` and a `setTimeout` sleep, and add the log line. Rig tests: a step during a free hold reaches Swift only after the mode is agent and returns `ok`. With no resume, it runs after 60 s and is refused. An end of the task during the hold sends no native step. A kill during the hold recovers as `outcome_unknown`.
3. Update the node 22 store test for the free hold (CH-D7).
4. Docs: one row in the hand-back spec (HB-D11 points here) and the decision log.

## Implementation reconciliation

Accepted by the lead on 2026-10-18.

- `stopped` also ends the hold when the client is no longer running (`phase !== 'running'`). Without it, a stop or a sign-out during a hold reads the mode for up to 60 s.
- `CALL_HOLD_MS` and `HOLD_POLL_MS` are module constants. The tests inject `now` and `sleep`, not the limits.
- The store test change of CH-D7 is in the commit that wires the hold, because that commit fails the old test on purpose. The 60 s store test is in the next commit.
- The log line goes out only when the hold slept at least once, so a step in agent mode logs nothing.
- The 60 s limit is checked after each mode read. A read can take up to its 15 s backstop, so the longest hold is about 75 s. This stays far under the 30 min Worker device wait.
- The step uses the task context read before the hold. A task keeps its spec and settings after Start, so the context is still current after the hold.
- Device run on the iPhone 17e: a step during a free hold waited 17 s and ran `ok` after Resume agent. A step with no resume waited 60.6 s, and Swift refused it. Evidence: `docs/superpowers/trails/2026-10-18-call-hold/`.

## Verification

- The tests above, the full suite, both comment linters.
- Simulator: the agent lab with the lab Worker. Take over the page, send `step`, check that no step runs while the user holds the page. Tap Resume agent, and check that the step runs `ok`. Then let a step wait 60 s, and check the refusal.
