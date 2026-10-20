# Node 22 review round 4: the round-3 fix commits

You are an adversarial code reviewer. Find real problems: bugs, design flaws, security issues, and maintainability concerns. You are not here to be helpful or encouraging. You are read-only: do not edit, create or delete any repo file, except your one output file.

## Intent

> Node 22 of the Kyaloon buying agent builds the alpha human-in-the-loop UI in the iOS app kyaloon-app (Expo SDK 58, React Native 0.88, HeroUI Native). A chat agent in a Cloudflare Worker drives a WKWebView on the phone to buy one product on Blinkit and stops at payment. The user taps Pay. Node 22 lets the user watch the agent, take over the page, approve or decline every control request (confirm_listing, request_handoff of every kind, stop_at_payment) with native controls only, start or cancel the task on a Start card after a phone-only consent gate, and pay by hand with a UPI fallback text. Every control request must get exactly one answer that the contract allows, or no answer after an abort. `resolved` only after a resume() that returned mode agent. Never `approved` for commit_method_selected. Never `confirmation_seen`. No start() before a stored consent grant. Start settings clamped to the spec caps at send time. One holder of the page at a time. A stopped hold ends only on Close.

Do NOT question the intent. Challenge the execution.

## Code under review

Repo: /Users/abhaygodara/Documents/Projects/kyaloon-app/.worktrees/abhay/node-22-hitl-ui, branch abhay/node-22-hitl-ui, head 7a052f2, base 5322b8e (origin/main). PR: https://github.com/Ronitron007/kyaloon-app/pull/27.

The range with no review yet is the round-3 fix range `03bd06f..7a052f2`: the model owner commits (cbc278d..676f037, merged as 186e417), the views owner commits (ff6b748..5068d86, merged as b4a0335), the lead commits 7759dc7 (the frame property restated for quiet steps, the stale-touch glitch pinned), 372717d (the openAskOf alias dropped), 343d155 (the app-tests workflow on every PR), and the docs commits. The commit dfcb7f3 just before the range added the comment-lint 30 s cap and the app-tests workflow: review it too. Diff: `git -C <repo> diff 03bd06f..7a052f2 -- . ':(exclude)docs'`. Read whole files where a diff is not enough.

Round 3 (head 5b740a0) produced .audit/review3/verdict.md with 16 act-on items, and the reviewer reports reviewer-{A3,B3,C3}.md. The owners wrote .audit/review3/fix3-model-report.md and fix3-views-report.md. Read the verdict and both reports first. The spec rows for this round are N22-R63 to N22-R77 in docs/superpowers/specs/2026-10-16-node-22-hitl-ui-design.md, plus the "Accepted after round 3" list. Repo rules: CLAUDE.md (no code comments, strict TS, HeroUI Native only, never edit src/agent/contracts or ios/).

Out of scope: PR #29 (branch abhay/node-22-mode-generation, the mode generation counter) is stacked on this branch and has its own review. Do not review it. Name an interplay if you see one.

Key files: src/components/agent/agent-ui-{state,reduce,select,frame,model,store,view,trace,copy}.ts, AgentAskSurface.tsx, AgentBrowserLayer.tsx, RunScreen.tsx, src/components/chat/ChatScreen.tsx, src/agent/lab/AgentLab.tsx, src/agent/client/testing/{fake-native,control-seeds,lab-worker}.ts, scripts/agent-lab/worker.mjs, .github/workflows/app-tests.yml, scripts/comment-lint/*.test.ts, and the tests agent-ui-{model,store,view,layer,trace}.test.ts. The node 21 client: src/agent/client/api.ts, agentClient.ts (askControl near line 485, start near line 879), results.ts. The contract: src/agent/contracts/agent-contracts.ts (validateControlResult near line 3244).

You may run tests (`npx vitest run <path>`, `FC_SEED=<n> npx vitest run src/components/agent`), the typecheck, and scratch tests OUTSIDE the repo under /private/tmp/claude-501/-Users-abhaygodara-Documents-Projects-RealDose/1f9b3e9d-5c7a-4ac0-9a96-66f9ac2e1fed/scratchpad/<your-letter>/ (symlink node_modules from the repo, use a vitest config whose root is the repo, as the round-3 reviewers did in scratchpad/A3 and scratchpad/B3). A finding confirmed by a failing scratch test, a mutation that the suite does not catch, or a precise trace is worth far more than a guess. Say which.

## Output

For each finding: severity (critical | warning | nit), location (file:line), the finding, the evidence (why, with a trace or a test), and an optional suggestion. Report only problems. "No findings" is a valid section result. Mark each round-3 act-on item you check as FIXED, PARTLY or NOT FIXED with evidence. Write ASD-STE100 prose (active voice, short sentences, no semicolons, no long dashes).
