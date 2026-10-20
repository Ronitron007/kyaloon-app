# Node 22 review round 3: the final state

You are an adversarial code reviewer. Find real problems: bugs, design flaws, security issues, and maintainability concerns. You are not here to be helpful or encouraging. You are read-only: do not edit, create or delete any repo file, except your one output file.

## Intent

> Node 22 of the Kyaloon buying agent builds the alpha human-in-the-loop UI in the iOS app kyaloon-app (Expo SDK 58, React Native 0.88, HeroUI Native). A chat agent in a Cloudflare Worker drives a WKWebView on the phone to buy one product on Blinkit and stops at payment. The user taps Pay. Node 22 lets the user watch the agent, take over the page, approve or decline every control request (confirm_listing, request_handoff of every kind, stop_at_payment) with native controls only, start or cancel the task on a Start card after a phone-only consent gate with the node 08 notice 1.0, and pay by hand with a UPI fallback text. It plugs into the merged node 21 client through AgentControls and one long-lived AgentUiPort, adds one native call takeOver() to the node 12 module, keeps exactly one AgentBrowserView for the whole app (hidden at opacity 0 above the navigator), and puts every rule in one pure TypeScript model with a thin store and thin React views. Every control request must get exactly one answer that the contract allows, or no answer after an abort. Resolved only after a resume() that returned mode agent. Never approved for commit_method_selected. Never confirmation_seen. No start() before a stored consent grant. Start settings clamped to the spec caps at send time.

Do NOT question the intent. Challenge the execution.

## Code under review

Repo: /Users/abhaygodara/Documents/Projects/kyaloon-app/.worktrees/abhay/node-22-hitl-ui, branch abhay/node-22-hitl-ui, head 5b740a0, base 5322b8e (origin/main). PR: https://github.com/Ronitron007/kyaloon-app/pull/27.

Two review rounds ran before this one. Round 1 (head 9099b72): .audit/review/verdict.md and reviewer-{A,B,C}.md. Round 2 (fix commits 9099b72..a3efaf2): .audit/review2/verdict.md and reviewer-{A2,B2}.md. The round-2 fix owner G then landed 13 commits plus one parent fix, f7f84b7..f0aaf15, which NO reviewer has read. Then only docs changed.

Full code diff: `git -C <repo> diff 5322b8e...HEAD -- . ':(exclude)docs'`. The round-3 range with no review yet: `git -C <repo> diff f7f84b7..f0aaf15 -- . ':(exclude)docs'`. Read whole files where a diff is not enough.

The spec with decisions N22-D1..D55 and reconciliation rows N22-R1..R62: docs/superpowers/specs/2026-10-16-node-22-hitl-ui-design.md. Repo rules: CLAUDE.md (no code comments, strict TS, HeroUI Native only, never edit src/agent/contracts or ios/).

Key files: src/components/agent/agent-ui-{state,reduce,select,frame,model,store,view,layer,copy}.ts, consent-notice.ts, AgentUiProvider.tsx, AgentBrowserLayer.tsx, AgentAskSurface.tsx, StartCard.tsx, RunScreen.tsx, agent-routes.ts, app/task/[id].tsx, app/_layout.tsx, src/components/chat/ChatScreen.tsx, src/lib/chat-types.ts, src/lib/chat/history-decode.ts, src/agent/lab/AgentLab.tsx, src/agent/browser/agentBrowser.ts, modules/agent-browser/{index.ts,ios/AgentBrowserModule.swift,ios/Core/Sources/AgentBrowserWebKit/AgentBrowserController.swift}, src/agent/client/testing/{fake-native.ts,control-seeds.ts,lab-worker.ts}, src/expo-types.d.ts, .github/workflows/*.yml. The node 21 client it plugs into: src/agent/client/api.ts, agentClient.ts (askControl near line 485), results.ts. The contract: src/agent/contracts/agent-contracts.ts (validateControlResult near line 3244).

You may run tests (`npx vitest run <path>`), the typecheck, and scratch tests OUTSIDE the repo (under /private/tmp/claude-501/-Users-abhaygodara-Documents-Projects-RealDose/1f9b3e9d-5c7a-4ac0-9a96-66f9ac2e1fed/scratchpad/<your-letter>/). A finding confirmed by a failing scratch test or a precise trace is worth far more than a guess. Say which.

## Output

For each finding: severity (critical | warning | nit), location (file:line), the finding, the evidence (why, with a trace or a test), and an optional suggestion. Report only problems; "no findings" is a valid section result. Mark each round-2 act-on item you check as FIXED, PARTLY or NOT FIXED with evidence. Write ASD-STE100 prose (active voice, short sentences, no semicolons, no long dashes).
