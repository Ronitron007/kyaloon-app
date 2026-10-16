# Node 22 · Human-in-the-loop UI and settings (Notion copy, read 2026-10-16)

Source: https://bedecked-ring-e12.notion.site/22-Human-in-the-loop-UI-and-settings-3e90f33f442e8167aeb0c15e3626cf09
Read in the browser pane on 2026-10-16. The Notion API has no access to this workspace.

Blocks: 25 Amazon flow, 24 Background/notifications/Live Activity, 36 App Store readiness, 23 Order capture, 28 Alpha acceptance.
Decisions: #3, #15, #17, #26, #29, #30, #36, #38, #43, #46, #61, #62, #71, #72, D35, D51, P8, P9
Depends on: 08 Consent, privacy, and legal foundation; 12 Swift AgentBrowser module; 21 Phone agent client (socket, call ledger, executor).
Evidence: Not started. The alpha subset is marked on the page.
Order 22 · Phase Alpha · Repo kyaloon-app · Size L · Status Not started · Workstream App · UI

## State on 2026-10-13 · Phase: Alpha · Not started

Alpha subset (marked Alpha in the steps):
- the run route with Watch and Take-over, and StepFeed;
- the Start card and the review card ("I will pay" switches to user mode);
- the login and OTP handoff sheet, and Resume;
- the UPI fallback text;
- the consent screen before the first task.

After the alpha: Mini mode, the other handoff sheets and approval cards, the profile and delivery-pin screens, settings, tool cards with "Buy with agent", the licenses screen.

Merged in on 2026-10-13:
- the Connected stores screen and the sign-out prompt (from node 20);
- the Start card (from node 19);
- the licenses screen with the vendored NOTICE files (from node 13).

Moved out: the Stop button → node 10. The order confirmation card → node 23.

## Goal

The user watches, stops, takes over, approves, and pays with native screens. Every approval is a native control, never a web control or model text (D35).

Why here: needs the phone agent client (21), the module (12), and the consent copy (08).

## Routes and components

Routes: app/task/[id].tsx (run), app/consent/agent.tsx, app/settings/stores.tsx, app/settings/agent.tsx (limits, speech, Live Activity), app/settings/licenses.tsx, app/settings/delivery-pin.tsx.

Components: BrowserPane, MiniBrowser, TakeoverBanner, StepFeed, HandoffSheet, ApprovalCard, StartCard, ReviewCard, ConfirmationCard, StopButton.

## Modes

- Watch: the browser in the top 55% of the screen, the step feed below. A native box highlights each target before the action. Stop replaces Send while a turn runs.
- Mini: a floating in-app card with the live page while the user reads chat (system Picture in Picture takes no touches).
- Take-over: full-screen browser, a "You are in control" banner, and a "Resume agent" button. Resume starts from a fresh read and tells the agent "the user acted by hand, do not assume state".
- Pause triggers: the Pause button, a touch on the page, the app going to the background. Stop ends the task. A pause keeps it.

## Handoff sheets (the agent stops and asks)

- Login / OTP: "The agent cannot see what you type." The Keychain key icon offers saved passwords. Google sign-in and passkeys do not work here.
- CAPTCHA / challenge: the user solves it or cancels. The agent never solves one.
- Location: pick the saved address or type the pincode. "Use my location" can work with the delivery pin (#2).
- Identity check: "The page asks whether a human or an agent acts. The agent was in control." The user answers or cancels (D44).
- Outside host: a page leads to a host outside the task. The user approves it for this task or cancels.
- Cart commit label: a cart button says "Place order" but only opens checkout. The user taps it (#38).
- Stuck: a control ignores the agent's clicks. The user taps that one control.

## Approval cards (native, block the agent until answered)

- Task start (the Start card).
- confirm_listing verdict other than exact.
- Unit price above max_unit_price, or total above the task cap.
- More than one saved address with no match, or none. For a new address, show the address the agent will type (#71).
- A cart line the task did not add.
- A substitute item, another pack, or another seller.
- A coupon that adds items or starts a subscription.
- COD, wallet balance, a saved card, or UPI Reserve Pay is selected: the user taps the next Continue. On Amazon this is the usual case (#44).

## Mini steps

- Alpha: Run route with Watch and Take-over modes, StepFeed with status lines (tick only on an ok result, #15).
- Alpha: StartCard (from node 19): product, pack, merchant, quantity, caps. Start or Cancel returns the start_purchase_task result.
- Alpha: ReviewCard: item, pack, quantity, unit price, seller, fees, coupon, total, address label, slot, flags. "I will pay" switches to user mode, goes full screen, and highlights Pay.
- Moved to node 10. StopButton wired to the abort frame.
- Mini mode.
- Alpha: the login and OTP handoff sheet, driven by request_handoff.
- After the alpha: all other handoff sheets and approval cards above, driven by request_handoff, confirm_listing, and the node 18 gate results.
- Alpha: UPI: if no UPI app opens, the card points to the page's QR code or UPI ID option.
- Alpha: Consent screen with the node 08 copy, before the first task.
- Profile screen (#71, #72): name, phone, email, and saved addresses with their pins, saved to the one user-details store through /user/profile (putProfile in src/lib/profile-api.ts).
- Delivery-pin screen: a map pin prefilled from GPS, confirmed once per address (#3). It is saved with the address in the user-details store on our server (#72).
- Settings: limits (auto-pick the matching saved address, auto-apply the best coupon, ₹5,000 cap per task, #30), Connected stores (from node 20: one row per merchant with data, and a Forget button), consent withdrawal, "Talk me through it" (off, #46), Live Activity on with privacy mode on (#61, #62), licenses.
- Sign-out (from node 20): ask "Remove merchant logins from this phone?" with Yes as the default. Node 12 removes the store.
- Tool cards: "Buy with agent" replaces Linking.openURL (ToolCards.tsx:38). No tagged Amazon link anywhere in the app.
- When a merchant is off (#43), show "We can't shop here right now" and the merchant link.

## Done when

Every handoff kind and approval card appears in a device run, and a user can Stop, take over, and resume at any step.

## Traps

While the user is in control, nothing about the page leaves the phone (D51), except order capture.

## Existing solutions: OSS scan (#76, 2026-10-02)

Plumbing verdict: Native sheets (TrueSheet, or the expo-router form sheet for routes), react-native-teleport for one live browser across Watch, Mini, and Take-over, and react-native-legal for licenses remove most UI plumbing. The cards, the step feed, and the consent, profile, and settings screens stay ours.

| Sub-problem | Candidate | License | Last release | Replaces | Fit and risk | Verdict |
|---|---|---|---|---|---|---|
| One live WKWebView across Watch, Mini, and Take-over | react-native-teleport | MIT | 1.2.2, 2026-09-10 | A reload, or a second web view, on each mode change. | Moves the native view between hosts with no unmount. Fabric only, which we use, and it works in a dev client. Test: move AgentBrowserView between 3 hosts on RN 0.88 and check that page state and scripts stay. Do not move the view out of a window, because WebKit suspends a web view outside a window by default. | spike |
| Handoff sheets and approval cards | @lodev09/react-native-true-sheet | MIT | 3.11.17, 2026-09-30 | A custom sheet. | A native sheet on Fabric. Reanimated is optional. Opens from a tool call with no route change. Test: with an undimmed detent, the user can still touch the page for login and OTP. | spike |
| Route sheets (consent, settings) | expo-router formSheet | MIT | 58.0.11, 2026-10-01 | A sheet package for route screens. | Already installed with react-native-screens. Supports sheetAllowedDetents and sheetLargestUndimmedDetentIndex. | adopt |
| Bottom sheet (the usual JS choice) | @gorhom/bottom-sheet | MIT | 5.2.14, 2026-05-09 | Nothing. | A JS sheet that needs Reanimated and Gesture Handler. The two native options above give the iOS system sheet. | skip |
| Approval card and tool timeline views | @assistant-ui/react-native | MIT | 0.1.44, 2026-09-24 | Nothing. Design input for ApprovalCard and StepFeed. | Needs AssistantRuntimeProvider. Our chat state lives in ChatProvider, and its API is still 0.1.x. Read it for card states. | reference |
| Mini card drag and snap | react-native-gesture-handler with react-native-reanimated | MIT | 3.3.0, 2026-09-11 and 4.7.0, 2026-09-18 | Hand-written touch code. | Reanimated 4.7 lists RN 0.86 to 0.88 and needs react-native-worklets 0.13. Both packages are new to the app. | adopt |
| Keyboard for the composer and the profile forms | react-native-keyboard-controller | MIT | 1.22.6, 2026-09-29 | Hand-tuned keyboard avoidance. | Needs Reanimated. Its table says 1.18+ for RN 0.81+, and does not name 0.88. Test the composer and the address form on RN 0.88. | spike |
| Licenses screen | react-native-legal | MIT | 1.8.1, 2026-09-16 | A hand-kept license list. | An Expo config plugin and a native screen. Vendored Swift code is not a dependency, so add its notices by hand (DuckDuckGo NOTICE, TLDExtractSwift). | spike |
| Delivery-pin map | react-native-maps | MIT | 1.29.11, 2026-09-27 | A web map. | Supports Fabric. Apple Maps on iOS needs no API key. Do a build check on RN 0.88. | spike |
| Delivery-pin map (first-party option) | expo-maps | MIT | 58.0.3, 2026-09-29 | A web map. | Apple Maps through Expo, on our SDK line. The docs say alpha, with frequent breaking changes. | spike |
| Map pin to pincode | expo-location reverseGeocodeAsync | MIT | 58.0.9, 2026-09-29 | A geocoding service. | Already installed. The result includes postalCode. | adopt |
| Profile and address forms | react-hook-form | MIT | 7.89.0, 2026-09-26 | Hand-rolled form state. | Pure JS. Can use the zod schemas. Optional for 2 small forms. | adopt |

Searched with no fit: StepFeed, StartCard, ReviewCard, TakeoverBanner, and the consent screen ("react native human-in-the-loop agent UI components approval card step feed timeline library"). The results are web kits and assistant-ui.

## Plan changes from the OSS scan (#80)

Mini mode and take-over need node 12's inactiveSchedulingPolicy = .none. By default, WebKit pauses a web view that is off screen.

## Build plan rules that apply (from the board page, read 2026-10-16)

- MVP (owner, 2026-10-06): one targeted purchase on Blinkit, the app in the foreground, ends at payment. The user taps Pay. Friends and family test on their own phones and accounts.
- Alpha path, in build order: 05 accounts and devices, 12 dialogs/popups/execute_js/UPI hand-off, 14 Worker browser tools (merged kyaloonAI#43), 21 phone agent client (merged kyaloon-app#23), 22 alpha UI, 34 logs and traces, 36 TestFlight, 28 acceptance run.
- Alpha bar (owner, 2026-10-06): on 10 attempts across different Kyaloon-mapped Blinkit products, at least 8 reach the payment review card. Each attempt has at most one handoff (login or OTP) and takes under 15 minutes.
- No order gate in the alpha (owner, 2026-10-10). The system prompt is the only control against an order-placing click. The gate comes in node 18.
- After the alpha, owner order: Stop (10), order capture (23), background mode (24), Amazon.in (25), the vault (17), safety guardrails and Jev (18).
- Fixed rule. Look before you build (#75).
- Fixed rule. Licenses (#78). MIT, Apache-2.0, BSD-2/3, ISC, 0BSD and Zlib are fine with their notices. MPL-2.0 needs a separate package or whole vendored files. GPL, LGPL, AGPL, SSPL and BSD-4 give ideas only.
- Fixed rule. iOS only, India, iOS 17 minimum, Expo SDK 58, RN 0.88.
- Fixed rule. The browser runs on the phone (WKWebView).
- Fixed rule. The agent fills checkout. The user taps Pay.
- Fixed rule. No site search.
- Fixed rule. One agent (option A). Every browser tool call gets exactly one result.
- Fixed rule. Migration-ready: every Swift module is a plain Swift core plus a thin Expo adapter.
- Fixed rule. Specs and plans live in the repos under docs/superpowers/.
- Fixed rule. A node that changes agent-contracts ships the release in all three repos together (I11).
- Fixed rule. User personal data lives in one user-details store, in the agent context at all times (#71, #72).
- Fixed rule. Secrets never reach the model (#73).
- Review focus 1. A reconnect or replay repeats a click (nodes 07, 21, 28).
- Review focus 2. A checkout with COD, wallet or a saved card preselected lets the agent press Continue and place the order (nodes 14, 18, 25).
- Review focus 3. Page text steers the agent (prompt injection, nodes 13, 14, 16, 18).
- Review focus 4. iOS kills the page process during the UPI switch (nodes 12, 23, 24).
- Review focus 5. A secret leaks into an outgoing body or a log (nodes 07, 13, 16, 34).
- Node 14 tool table, start_purchase_task. Kind human_input, executor frontend. The app shows the native Start card. The started or cancelled result starts the next turn.
- Node 14 tool table, browser_step. Kind device_action, executor frontend.
- Node 14 tool table, confirm_listing. Any verdict other than exact opens an approval card and waits.
- Node 14 tool table, request_handoff. Opens a handoff sheet and waits. Kinds: login, OTP, CAPTCHA, location, identity check, outside host, cart CTA, stuck.
- Node 14 tool table, stop_at_payment. Shows the review card with the summary line. Ends the agent part of the task.
- Node 14 tool table, abort_task. Kind internal, executor worker.
- Node 14 task states: created, running, needs_user, running, at_payment, user_paying, awaiting_confirmation, then ordered or abandoned. Also aborted, expired and failed.
