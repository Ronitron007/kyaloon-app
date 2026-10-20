# Node 22 design arena brief

## The artifact

One candidate design package for node 22, "Human-in-the-loop UI and settings", alpha subset, in kyaloon-app (TypeScript, Expo SDK 58, React Native 0.88, Expo Router, HeroUI Native with Uniwind). Write it as one Markdown file shaped per the architect rationale template: Problem, Usage (caller's view, written first), Shape, Tradeoffs accepted, Alternatives considered, Open questions and risks, Next implementation step. Include a module map (file paths), the type sketch (TypeScript, bodies `throw new Error('not implemented')`), the copy tables, and a test plan.

Goal of node 22 (Notion): the user watches, takes over, approves, and pays with native screens. Every approval is a native control, never a web control or model text (D35).

## Grounding (read in full before you design)

1. `docs/superpowers/specs/2026-10-16-node-22-hitl-ui-context.md` in the app worktree. It is the traced model of the app, the node 21 client, the node 12 module and the Worker. Its constraints section binds every design.
2. `.audit/node-22-notion.md`, the node 22 plan page. The context doc lists where it is stale.
3. `.audit/node-08-consent-excerpt.md`, the consent copy and rules.
4. The explorer reports `.audit/explore-A-app-ui.md`, `.audit/explore-B-agent-client.md`, `.audit/explore-C-worker-contracts.md` when you need a detail.
5. The code, read-only: app worktree `/Users/abhaygodara/Documents/Projects/kyaloon-app/.worktrees/abhay/node-22-hitl-ui`, Worker worktree `/Users/abhaygodara/Documents/Projects/kyaloonAI/.worktrees/abhay/node-22-read` (staging b50f110). Start with `src/agent/client/api.ts`, `src/agent/client/agentClient.ts`, `src/agent/client/production.ts`, `src/components/chat/ChatProvider.tsx`, `src/components/chat/ChatScreen.tsx`, `src/lib/chat/reduce-entry.ts`, `modules/agent-browser/index.ts` and the Swift files under `modules/agent-browser/ios`.

## Alpha scope (what node 22 builds now)

- The run route with Watch and Take-over, and the StepFeed (tick only on an ok action result, #15).
- The Start card: product, pack, merchant, quantity, caps. Start or Cancel answers the open Start through `AgentControls.start` and `cancelStart`.
- The review card from `stop_at_payment`: lines, fees, discount, coupon, total, address label, slot, phone-computed flags. "I will pay" switches to user mode and full screen.
- The login and OTP handoff sheet, the take-over, and Resume.
- The UPI fallback text.
- The consent screen with the node 08 buying agent notice, before the first task.
- A minimal native answer for every other control request the alpha Worker can send (see D4). No request may wait 30 minutes for a UI that does not exist.

Out of scope: Mini mode, the profile and delivery-pin screens, Settings (limits, Connected stores, consent withdrawal, licenses, Live Activity), tool cards with "Buy with agent", the sign-out prompt, the Stop button (node 10), the order confirmation card and order capture (node 23), background mode (node 24).

## Fixed decisions

Do not reopen these. The parent set them as defaults for the owner questions. The owner can change any of them in review.

- D1. Node 22 owns only the UI. It uses `AgentControls` and `AgentUiPort` from `src/agent/client/index.ts` as they are. A change to the node 21 client API needs a written reason in the design, and the smaller change wins.
- D2. Consent is a phone-only gate in the alpha. The app holds the buying agent notice 1.0 (node 08 section 4.1) as typed `NoticeBlock[]` data with its SHA-256, and stores the grant on the phone per signed-in user. The gate sits on the Start button: a tap on Start without a grant opens the notice first, and only "I agree" continues to `start()`. "Not now" returns to the Start card. The port stays attached for every signed-in agent, so the Worker can offer the buying tools and the Start card can arrive. This meets 08-R3 (no browser tool before the grant, because `start()` does the first page load) and 08-R12 (the notice shows when the user taps a feature that needs it). The context doc section 8 assumed the other placement (attach the port only after the grant). Do not use that placement: the alpha has no entry point before the user asks to buy. The server record (`agent_consents`, `/api/consents`) and the proxy gate are a follow-up outside node 22. `MODEL_PROVIDER` becomes "Cloudflare Workers AI". `PROVIDER_RETENTION` stays an owner input: one named constant, and the PR asks the owner for the value. Withdrawal is out (Settings is after the alpha).
- D3. One `AgentBrowserView` for the whole app, the one that `AgentBrowserHost` mounts. Never mount a second view with the same data store. The context doc shows why: a second view takes the web view and leaves `no_view` when it unmounts. No react-native-teleport and no TrueSheet in the alpha. No new native package unless the design proves the need.
- D4. Control requests in the alpha. `confirm_listing` with verdict `exact` answers `auto_accepted` with no UI. Every other request gets a native card or sheet with fixed copy per kind, built from typed tables keyed by the contract enums (`HandoffKind`, `ApprovalKind`, the verdict enum), so the compiler fails when a kind is missing. Resolve kinds (`login`, `otp`, `captcha`, `location`, `identity_check`, `cart_cta`, `stuck`) offer Take over, then Resume (answer `resolved`), plus "I cannot do this" (`declined`) and "End task" (`cancelled`). Approve kinds (`address`, `approval`, `outside_host`) offer Approve, Decline and End task, with the facts the phone has verified. The model `reason` is secondary text only.
- D5. Safety rule. The UI never answers `approved` for `request_handoff` kind `approval` with approval `commit_method_selected` (COD, wallet, saved card or UPI Reserve Pay preselected). That card offers Take over (the user changes the method or taps Continue by hand, then Resume answers `declined`) and End task (`cancelled`). This is review focus 2 of the build plan.
- D6. Entering user mode. Node 22 adds one native call `takeOver()` to the Expo adapter and the controller. It sets the mode to `user` and returns the mode envelope, like `resume()`. Take over, Pause and "I will pay" use it. A touch on the page in Watch also enters user mode through the existing touch recognizer.
- D7. Resume. Before a `request_handoff` answer `resolved`, the UI calls `AgentBrowserModule.resume()` and checks the reply. On `no_view` the UI does not answer `resolved`.
- D8. Payment. The alpha never answers `confirmation_seen`, because that sends a confirmation page (order capture is node 23). After "I will pay" the take-over banner shows the UPI fallback text and two buttons: "I paid" (`user_says_ordered`) and "I did not pay" (`user_says_not_ordered`). The review card before "I will pay" offers "Do not buy" (`abandoned`). No highlight of the Pay control: the contract gives no ref for it. The banner says to tap Pay on the page.
- D9. UPI fallback text: "If no UPI app opens, choose the QR code or UPI ID option on the page." It shows on every payment take-over. No signal exists for "no UPI app opened", and node 12 blocks `upi:` links today.
- D10. Start settings: `DEFAULT_TASK_SETTINGS` with `max_total_inr` clamped to `spec.caps.max_total_inr`. The target is the first target with `policyMode === 'agent'` in spec order (the spec sorts by price).
- D11. The run route path is `app/task/[id].tsx`, and `id` is the chat ID, because every `AgentControls` method takes the chat ID.
- D12. The composer: while the chat's task holds the lock (`created`, `running`, `needs_user`, `at_payment`, `user_paying`), sending is off and the field says the agent is shopping. The design may pick another rule with a reason.
- D13. Tests run in vitest's node environment on `.ts` files. No React render harness and no new test package. UI logic that needs tests lives in plain `.ts` modules. The node 21 rig (`src/agent/client/testing`) is available. New UI files join `src/ui-guard.test.ts` `MIGRATED`.
- D14. The device check: a Debug-only lab path shows every sheet and card on the simulator with the real node 22 components, driven by the scripted lab Worker. The lab Worker gains commands for `confirm_listing`, `request_handoff` (each kind) and `stop_at_payment`.
- D15. Repo rules: no code comments in TS, JS or Swift (a linter blocks the commit). Never edit `src/agent/contracts/`. Strict TypeScript, no `as any`, no `@ts-ignore`, no casts that lie. HeroUI Native only, theme classes, no hex colors. Never edit `ios/`. The contract release 5 mirror is a separate change outside node 22.

## Your direction

The parent gives each runner one direction. Build the best design in your direction. Do not hedge toward the others.

{DIRECTION}

## Output

Write your design to `{OUTPUT_PATH}`. One Markdown file. Do not write any other file. Do not edit any repo file. Return a 10-line summary as your final message.

## Rubric the judge will use (you do not need to address it by name)

1. Safety and contract truth. Every control request gets exactly one answer that `validateControlResult` allows. `resolved` only after a good `resume()`. No `approved` for `commit_method_selected`. Consent before the first Start. No UI code sends page data while the user is in control (D51). Approvals are only native controls (D35).
2. Web view integrity. One view. No path leaves the agent with `no_view` after a mode change, a route change, a sheet, or a chat switch. A touch on the page in Watch enters user mode. The hidden host keeps working for a task whose chat is not on screen.
3. Fit with existing code. Uses `AgentControls` and `AgentUiPort` as they are, keeps the `ChatProvider` and `ChatScreen` diff small, follows HeroUI Native, Expo Router and the import boundary test.
4. Interface depth and reader load. One owner for each piece of UI state. A short path from `port.answer` to the visible card and back. Kind tables derived from the contract enums, not hand-synced lists. Few files, no pass-through layers.
5. Testability. The answer rules, the presentation state and the consent gate are pure `.ts` and testable in node with the rig. The lab path shows each sheet on a device.
6. Scope discipline. The alpha subset plus the minimal answers of D4. The smallest Swift change. No new package without proof.
