# Spec v1 · Node 12 · Agent browser (Swift core and Expo adapter) · 2026-10-05

- Status: draft for owner review.
- Repo: kyaloon-app. Module path: `modules/agent-browser/`.
- Inputs:
  - Parity plan: Notion "Browser parity plan (Minis) · 12 · 2026-10-05" (local copy `~/Documents/Rohan/kyaloon-browser-parity-plan.md`). Where this spec and the old node 12 page disagree, this spec wins.
  - Node 06 contract `agent-contracts@1`, release `4a67737`, section 12 (`NativePageController`).
  - Minis study `~/Documents/Rohan/minis-browser-parity-study.md` (OpenMinis 1.14, GPL-3.0: behavior only, no code).
  - Probes of 2026-10-05 (`~/Documents/Rohan/updated.md`): untrusted JavaScript clicks change the server cart on Blinkit and Zepto. The Blinkit failures came from a direct URL load of `/checkout`, which started a payment transaction and locked the cart.

## 1. Purpose and scope

### 1.1 Purpose

Give the Kyaloon agent an in-app browser that can do everything the Minis browser does, on a real iPhone, with public APIs only. The user watches it and can take control at any time. Safety gates run in Swift, on top of each action.

### 1.2 In scope

- A plain Swift core (`Core/`, no Expo import) and a thin Expo adapter.
- The browser view, tabs, the per-user data store, cookies and cookie backup, user agent and viewport.
- The step runner: one `step` call runs 1 to 4 actions in order, with gates, deadlines, settle, and one result.
- The native actions of the parity plan (section 5), and the bridge to the page runtime (node 13).
- Navigation policy, dialogs, popups, downloads, screenshots with masks, geolocation, process death, dead-tab rebuild.
- Agent mode and user mode, and the first-touch takeover.
- A developer screen to run any action by hand (the parity test bench).

### 1.3 Out of scope

| Item | Owner |
|---|---|
| Page reading, element refs, click and typing ladders, scroll and collect, settle and DOM-change summary (JavaScript) | Node 13 |
| Turning a `browser_step` tool call into a `step` call, the phone ledger, sending the result | Node 21 |
| The Start card, handoff sheets, the watch UI around the view | Node 22 |
| The screenshot upload endpoint and storage | Node 14 |
| Keep-alive in the background, Live Activity | Node 24 |
| The tool registry text the model reads, site memory | Nodes 06 release 4, 14 |

### 1.4 Fixed rules

1. Public APIs only. No private UIKit, IOKit, or WebKit symbol, and no private policy value. (App Review guideline 2.5.1. Minis keeps its real-tap code in a DEBUG-only file for the same reason.)
2. Raw cookie values, session storage, and screenshot bytes never cross into JavaScript or to the model.
3. Every wait uses a GCD timer on `DispatchTime`, never `Task.sleep`. Minis measured a 10 s `Task.sleep` at about 42 s in the background.
4. The model never calls Swift directly. Node 21 calls the adapter. The adapter calls the core.
5. iOS 17.0 minimum. Expo SDK 58, React Native 0.88, CNG (no edits in `ios/`).

## 2. Architecture

```
React Native (node 21 executor, node 22 UI)
   │  AgentBrowser adapter (Expo module): configureTask, loadUrl, observe,
   │  step, cancel, snapshot, clearTask, getMode, events
   ▼
Core/  (plain Swift, XCTest target)
   ├─ AgentBrowserController   one per Kyaloon user session, owns everything below
   ├─ TabPool                  1..3 tabs, one serial lock per tab, dead-tab rebuild
   ├─ StepRunner               the order of section 4, gates, deadlines, results
   ├─ PolicyGate               scope, order gate, secret gate, power rules, session lock
   ├─ RuntimeBridge            callAsyncJavaScript into the agent world (node 13 RPC)
   ├─ NavigationPolicy         scope, schemes, universal links, redirects, content mode
   ├─ SessionStore             data store per user, cookie backup and audit, UA and viewport
   ├─ DialogRouter, PopupRouter, DownloadRouter
   ├─ SnapshotMasker           capture, mask, encode, upload
   ├─ ModeController           agent or user mode, first-touch takeover
   ├─ Deadline                 GCD timer races
   └─ SceneObserver            background, foreground, process death
```

Decision D1: the step runner is in Swift, not in TypeScript. Reasons:
- One bridge call per `browser_step`, not one per action.
- Swift timers keep wall-clock time when the React Native JavaScript thread is slow or paused.
- The gates and the order of actions sit in one place that the page and the model cannot reach.

## 3. Adapter interface

The adapter implements the node 06 `NativePageController` exactly. JSON crosses the bridge as strings, and the core parses them with Codable types that mirror the contract.

| Method | Contract type | Notes |
|---|---|---|
| `configureTask(json)` | `NativeTaskContext` → `ConfigureTaskReply` | Installs the task scope, targets, and caps in native memory. Does not navigate. Idempotent. |
| `loadUrl(json)` | `LoadUrlRequest` → `LoadUrlReply` | Code-only: the granted first URL, or an authorized recovery. |
| `observe(json)` | `ObserveRequest` → `PageSnapshot` | Calls the node 13 `observe`. Empty and `withheld` in user mode. |
| `step(json)` | `StepRequest` → `StepReply` | Section 4. |
| `cancel(json)` | `CancelRequest` → `CancelReply` | Stops before the next action. Never stops an action halfway. |
| `snapshot(json)` | `SnapshotRequest` → `SnapshotReply` | Section 9. |
| `clearTask(json)` | `ClearTaskRequest` → `ClearTaskReply` | Drops the task context. Keeps tabs and logins. |
| `getMode()` | `NativeMode` | `agent` or `user` |

Every adapter method returns one JSON envelope: `{"ok":true,"value":...}` or `{"ok":false,"error":"<code>"}`. Error codes: `invalid_call`, `no_running_task`, `busy`, `no_view`. The TypeScript wrapper unwraps the envelope and checks the value with the node 06 schema.

Events: `onModeChange`, `onNavigation`, `onNavBlocked`, `onDialog`, `onPopup`, `onDownload`, `onProcessTerminated`, `onTabRebuilt`, `onUserTouch`.

Decision D2 (actions beyond contract v1): the core implements every action in section 5. The core parses a superset of the v1 `NativeAction` union. Node 21 sends only the actions that the pinned contract allows. Contract release 4 then turns on the rest without a native change. A build flag `AGENT_BROWSER_PARITY_ACTIONS` lets the developer screen use all actions before release 4.

The adapter has no cookie read or write method. A unit test checks the export list.

## 4. The step runner

### 4.1 Order of one `step`

1. Parse the request. A parse failure rejects the whole step with the error `invalid_call`. No action runs. Node 21 renders the rejected `[last]` line (node 06 `StepRejectReason`). `invalid_call` is not an `ActionResult` reason.
2. Check the task: `task_id` matches the configured task. A mismatch rejects the step with `no_running_task`.
3. Check the mode. In user mode, every action is `refused_user_control`, and the page is `withheld`.
4. Take the step lock. A second `step` while one runs is rejected at once with the error `busy`, before any effect.
5. Start the step deadline: `deadline_ms` from the request, timed by GCD.
6. Mark the DOM-change baseline (node 13 `mark`).
7. For each action, in order:
   1. **Gate.** `PolicyGate.check(action, page state)`. A block gives `scope_blocked` or `commit_blocked` and stops the batch.
   2. **Run.** Native actions run in Swift (section 5). Page actions go to node 13 through the bridge. The action deadline is the smaller of the action default (section 5) and the time left on the step.
   3. **Settle.** After an action that can change the page: wait for a navigation to commit, then node 13 `settle` (DOM quiet 300 ms, cap 2 s), unless the action has an `expect`. With `expect`, node 13 checks it, and a failed `expect` gives `no_effect` with reason `expect_failed`.
   4. **Record** one `ActionResult`: status, reason, detail (code text only, never page text), `ms`.
   5. **Stop rule.** A status other than `ok` stops the batch. Each remaining action gets `not_run` with an `after_*` reason (`after_failure`, `after_navigation`, `after_dialog`, `after_new_tab`, `after_stage_change`).
8. Read the final page once (node 13 `observe`), with the DOM-change summary since step 6.
9. Release the lock. Return one `StepReply` with `timings` (`act_ms`, `settle_ms`, `observe_ms`, `bridge_ms`).

### 4.2 Takeover during a step

- The first user touch in agent mode switches to user mode at once.
- The action that runs at that moment finishes or reports `outcome_unknown`. The remaining actions are `refused_user_control`. No page data goes back (`withheld`).
- When the user gives control back, node 21 calls `observe`, and the result goes out once.

### 4.3 Cancel

`cancel` sets a flag. The runner checks it before each action. The answer is `cancelled_before_start`, `stopping_after_current`, or `not_running`. The current action is never cut, because a half-run click can still change the server.

### 4.4 Deadlines and dead tabs

The timeout ladder goes from the shortest inside to the longest outside (Minis lesson, issue #245):

| Level | Limit |
|---|---|
| One read call into the page | 10 s |
| One action | Section 5 default, capped by the step |
| `execute_js` | 45 s, capped by the step |
| One step | `deadline_ms` from the request (1 to 30 s) |
| Dead tab | 120 s with no answer from the page |

A timeout frees our wait only. WebKit keeps the script running. If a tab does not answer for 120 s, the core drops that `WKWebView`, opens a new one on the last committed GET URL, sends `onTabRebuilt`, and reports `outcome_unknown` with reason `no_response` for the action in flight.

## 5. Native actions

"Where" says which side does the work: Swift (S) or the node 13 page runtime (R). Every action goes through the step runner.

| Action | Where | Default deadline | Settle | Gate | Notes |
|---|---|---|---|---|---|
| `navigate` (target or URL) | S | 30 s, plus up to 60 s for a bot challenge | Yes | Scope, order gate | `load(URLRequest)`. A timeout returns `ok` with the note `load_incomplete`, as in Minis. A URL that matches a checkout or payment route of the site policy returns `commit_blocked` with reason `cart_cta` and detail `checkout_route`. A failed load returns `no_effect` with reason `no_change` and detail `load_failed`. |
| `go_back`, `go_forward`, `reload` | S | 15 s | Yes | Scope | `goBack()`, `goForward()`, `reload()` |
| `observe` | R | 10 s | No | Redact | Node 13 tree with refs |
| `get_text`, `get_readable`, `find_elements`, `get_page_info` | R | 10 s | No | Redact | Minis output caps (10,000 and 15,000 characters) |
| `extract` | R | 10 s | No | Redact | v1 action |
| `screenshot` | S | 5 s | No | Mask | Section 9 |
| `click` | R | 10 s | Yes | Order gate | Node 13 click ladder. Swift draws the highlight box first. |
| `input_text` | R | 10 s | Yes | Secret gate | Node 13 typing ladder, OTP boxes |
| `select_option`, `hover`, `press_key` | R | 10 s | Yes | Order gate (`press_key` Enter) | |
| `answer_dialog` | S | 5 s | Yes | Order gate | Section 7 |
| `scroll`, `scroll_to_text` | R | 5 s | Yes | None | |
| `scroll_and_collect` | R | 30 s | No | Redact | Max 20 scrolls, 30,000 characters |
| `wait_for` | R | Up to 10 s | No | None | Text, URL, ref gone, DOM stable |
| `new_tab`, `switch_tab`, `close_tab`, `list_tabs` | S | 5 s | `new_tab` yes | Scope | Max 3 tabs |
| `get_cookies` | S | 5 s | No | Secret | Names, domains, lengths, HttpOnly flag. Never values. |
| `set_cookies` | S | 5 s | No | Secret | Host in scope only |
| `set_user_agent`, `set_viewport` | S | 30 s | Yes | Session lock | Section 6.3 |
| `execute_js` | S | 45 s | Yes | Power | Section 8 |
| `fetch` | S + page | 30 s | No | Power | Page-context `fetch`, same site only, 5 MB cap. Bytes stay on the phone. The model gets status, type, size, and a short text preview. |
| `get_location` | S | 10 s | No | Consent | CoreLocation, When In Use. Returns rounded lat and lon, accuracy. |

## 6. Session

### 6.1 Data store

- One `WKWebsiteDataStore(forIdentifier:)` per Kyaloon user. The identifier is a random UUID in SecureStore. It never equals the auth user ID.
- Sign-out keeps the store. "Delete my data" removes it with `WKWebsiteDataStore.remove(forIdentifier:)`.
- Popups share the opener's configuration, so `window.opener` works for OAuth and payment pages.

### 6.2 Cookie backup and audit (Minis method)

- Before an action, at most once each 60 s, the core saves all cookies of the store, with full metadata, to one encrypted file per domain.
- Files sit in Application Support, excluded from iCloud backup, with file protection `completeUntilFirstUserAuthentication`.
- After the save, the core puts back any backed-up cookie that the live store lost (ITP removal). A live cookie always wins.
- Domains not visited for 30 days drop out. Cap: 1,000 domains.
- An audit observer (`WKHTTPCookieStoreObserver`) logs changes with names, lengths, and expiry. Never values.

### 6.3 User agent and viewport

- Default: mobile Safari user agent of the device, plus `Agent/Kyaloon` at the end (D23).
  - WebKit writes the platform part. `applicationNameForUserAgent` replaces the WebKit tail `Mobile/15E148`. It does not add to it.
  - So the core sets `applicationNameForUserAgent` to the full Safari tail plus the token: `Version/<major>.<minor> Mobile/15E148 Safari/604.1 Agent/Kyaloon`. The version comes from the OS version (`UserAgent.applicationName`).
  - Result on iOS 18.7: `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1 Agent/Kyaloon`.
  - Until 2026-10-18 the value was `Agent/Kyaloon` alone. The user agent then had no `Version`, `Mobile` or `Safari` token (run 5).
- `set_user_agent` and `set_viewport` rebuild the tab's `WKWebView` and reload the URL (Minis method).
- **Session lock** (Blinkit lesson): after the first login on a host, the core refuses a user-agent or viewport change on that host with `scope_blocked`, detail `session_lock`. The lock clears when the user logs out of that host or the user asks for it in settings.
- Content mode per navigation with `preferredContentMode`: mobile by default. Payment hosts are always mobile.

## 7. Navigation, dialogs, popups, downloads

- **Checkout routes.** The agent never opens a checkout or payment route by URL. `navigate`, `execute_js` location changes, and `fetch` to a route in the site policy list (Blinkit: `/checkout`) are refused with `commit_blocked`. The agent reaches checkout only through the site's own cart button. Reason: a direct load of Blinkit `/checkout` started a payment transaction that locked the cart (2026-10-05).
- **Bot challenges.** When node 13 reports the `challenge` signal (for example the Zepto AWS WAF page), the settle waits up to 60 s for the page to clear, past the step deadline, and the result notes `challenge_wait`. The step reply then carries the time used. Node 21 sends the result late, never twice.
- **Scope.** A main-frame or new-window navigation to a host outside the task scope is cancelled with `scope_blocked`. Scope comes from node 06 `configureTask`: the target hosts, their server redirects, the payment-provider list, user-approved hosts.
- **Schemes.** Only `https`, `about:blank`, and `blob`. `upi:`, `tez:`, `phonepe:`, `paytmmp:`, `credpay:`, `bhim:` open only in user mode, through `UIApplication.open`. `tel:`, `mailto:`, App Store links: cancelled.
- **Universal links.** Public method only (D25): cancel a cross-host main-frame navigation and load it again with `load(request)`. The private policy value that Minis uses is not allowed (rule 1.4.1).
- **Dialogs.** `alert`, `confirm`, `prompt`: the core holds the completion handler and reports `[dialog]` in the next page read. `answer_dialog` resolves it. The page script waits while a dialog is open. If no answer comes within the step deadline, `confirm` is answered "no" and `prompt` is cancelled (Minis default).
- **Popups.** `createWebViewWith` opens a real tab (max 3). At the limit, the popup loads in the current tab.
- **Downloads.** `WKDownload` into the app's per-user folder. The next result reports name and size. Max 20 MB.
- **Media and files.** Camera and microphone: denied. File pickers: denied in agent mode.
- **Geolocation.** Web pages get location through WebKit's own prompt when the app has When In Use permission (node 04). `get_location` gives the agent the coordinates directly.

## 8. `execute_js`

Decision D3: `execute_js` runs in the page world (`WKContentWorld.page`) for parity with Minis. All other node 13 code runs in the private agent world.

Rules in Swift before the script runs:
1. The host of the page is in scope.
2. The stage is not `login` or `payment`, and no secret field is focused.
3. The script length is at most 8,000 characters.
4. 45 s deadline, capped by the step.
5. The return value goes through a normalizer: DOM nodes become `{nodeName, id, text}`, rects and dates become plain objects, cycles are marked, depth max 32, arrays max 1,000 items. (A raw `DOMRect` return crashed WebKit's deserializer in Minis.)
6. The result passes the Redact filter (no password, OTP, card, or cookie value) and a 15,000-character cap with head and tail.
7. Every script and its result size go to the local audit log. The script text is kept for 7 days on the phone.

Risk: a page can try to steer the model into a script that reads the session. Rules 1, 2, and 6 lower this risk. Spike S5 must test it.

## 9. Screenshots

- `takeSnapshot` of the viewport at 1x CSS width (320 to 430 px), JPEG, at most 307,200 bytes (node 06 section 12.2).
- Before capture, node 13 returns the rects of secret fields (password, OTP, card, CVV, UPI PIN). Swift draws opaque boxes over them on the image.
- No capture in user mode, on `login` or `payment` stages, or when masked boxes are fewer than secret fields on screen (e2e rule `MASKING_UNPROVEN`).
- Swift uploads the image to the node 14 endpoint with a token from the app's refresh coordinator. Only the opaque `screenshot_id` goes back.
- Full-page capture (Minis `full_page`) is in the developer screen only until contract release 4.

## 10. Mode and takeover

- Agent mode: an overlay shows "Kyaloon is shopping" and a Take over button (node 22 draws it). A pass-through gesture recognizer (`cancelsTouchesInView = false`) switches to user mode on the first touch.
- User mode: the core refuses every action and withholds page data (D51). The user drives the page.
- Back to agent mode only by an explicit tap on Resume (node 22). `onModeChange` fires both ways.
- The highlight box: a native `UIView` drawn over the target rect before each `click` and `input_text`. Nothing goes into the page DOM.

## 11. Background and process death

- `SceneObserver` watches `willDeactivate`, `didEnterBackground`, `willEnterForeground`.
- An action that runs when the app goes to the background reports `outcome_unknown` with reason `app_backgrounded`. On return, node 21 observes first.
- `webViewWebContentProcessDidTerminate`: the core reloads the last committed GET URL, sends `onProcessTerminated`, and reports `outcome_unknown` with reason `process_terminated` for the action in flight.
- `inactiveSchedulingPolicy = .none` on the agent web view, so it keeps running when the watch view is small or off screen (prove in S1 and SP5).

## 12. Developer screen (parity test bench)

A screen in development builds only (`app/(dev)/browser-lab.tsx`):
- A URL bar, the live view, a mode switch.
- A form that builds any section 5 action and runs it through the same `step` path.
- The raw `StepReply`, timings, the DOM-change summary, and the cookie audit log.
- A "canary" helper for write tests: run a click, then load a check URL (for example `/cart`) and show the result.

The parity test (plan section 1) runs on this screen before node 21 exists.

## 13. Files

```
modules/agent-browser/
  expo-module.config.json
  index.ts                        adapter types, re-exports the node 06 types
  ios/
    AgentBrowserModule.swift      Expo adapter only
    AgentBrowserView.swift        ExpoView that hosts the core view
    Core/
      AgentBrowserController.swift
      TabPool.swift
      StepRunner.swift
      PolicyGate.swift
      RuntimeBridge.swift
      NavigationPolicy.swift
      SessionStore.swift
      CookieBackup.swift
      CookieAudit.swift
      DialogRouter.swift
      PopupRouter.swift
      DownloadRouter.swift
      SnapshotMasker.swift
      ModeController.swift
      Deadline.swift
      SceneObserver.swift
      JSNormalizer.swift
      Contract/                   Codable mirrors of the node 06 native types
    Tests/                        XCTest, no Expo import
      Fixtures/                   local HTML pages
```

Create with `npx create-expo-module --local agent-browser`. Harvest the view shell from `@expo/dom-webview` (MIT) and delegate edge cases from react-native-webview (MIT), with their notices. OpenMinis is GPL-3.0: ideas only.

## 14. Node 13 bridge (the runtime RPC)

Node 12 defines the calls. Node 13 implements them in `runtime.js`. All calls run with `callAsyncJavaScript` in the agent world and return JSON.

| Call | Input | Output |
|---|---|---|
| `__ky.mark()` | none | baseline id |
| `__ky.observe({maxChars})` | limits | observation text, stage, signals, refs count |
| `__ky.act(action)` | one page action (section 5, R rows) | status, reason, method used, note |
| `__ky.settle({expect, quietMs, capMs})` | wait rule | `ok`, `expect_failed`, or `timeout` |
| `__ky.summary(baselineId)` | baseline | DOM-change summary line |
| `__ky.secretRects()` | none | rects of secret fields, count of secret fields |
| `__ky.read(kind, args)` | `get_text`, `get_readable`, `find_elements`, `get_page_info`, `scroll_and_collect` | text |

Swift checks that each reply comes from the agent world and from a frame in scope, and drops anything else.

## 15. Tests

XCTest on `Core/`, with local fixture pages:

1. The steps of one `step` run in order. A failed action makes the rest `not_run` with `after_failure`.
2. A step in user mode returns `refused_user_control` for every action, and the page is `withheld`.
3. A takeover after action 2 of 4 returns `ok`, `ok`, then `outcome_unknown` or `ok` for the third, then `refused_user_control`.
4. A page script that never answers returns `timeout` at the deadline, also with the app in the background.
5. A tab that does not answer for 120 s is rebuilt, and the action is `outcome_unknown` with `no_response`.
6. A page-world script cannot read the agent world and cannot post to the agent reply handler. A post from a cross-origin frame is dropped.
7. A navigation outside the scope is `scope_blocked`. A cross-host link to a merchant app domain loads in the view, and no app opens.
8. `upi:` in agent mode is blocked. In user mode it opens.
9. A `navigate` to a checkout route from the site policy returns `commit_blocked`, and no request goes out.
10. A fixture page that shows a challenge for 20 s, then the real page: the settle waits, the result has `challenge_wait`, and the read shows the real page.
11. The session lock refuses `set_user_agent` after a login on the same host.
12. Cookie backup restores a deleted cookie. A live cookie is never replaced.
13. `get_cookies` never returns a value. The adapter export list has no cookie function.
14. `execute_js` on a `payment` stage is refused. A `DOMRect` return value does not crash. A password value in the result is redacted.
15. A screenshot with an unmasked secret field is refused.
16. A process termination reloads the page and reports `process_terminated`.

On a real iPhone (developer screen):

17. The parity test: plan section 1 pass line.
18. Spike S1 checks (node 26): isolation, observe p50 under 500 ms, masked snapshot p95 at most 1.5 s, native-call p95 at most 20 ms.

## 16. Done when

- All XCTest cases in section 15 pass with no Expo import in `Core/`.
- The parity test passes on a real iPhone on Blinkit and on the merchants whose canary probes pass.
- Spike S1 passes.
- `npm run typecheck` and `npm test` pass. No private symbol in the binary: a CI step runs `nm` on the built framework and fails on a symbol from a deny list (`_setLocationInWindow`, `_addTouch`, `_touchesEvent`, `IOHIDEvent`, `_WKTouchEventGenerator`).

## 17. Phases

| Phase | Content | Estimate |
|---|---|---|
| A | Module, view, adapter, tabs, step runner, deadlines, navigate, back, reload, mode, developer screen | 1 week |
| B | Bridge to node 13 (with a stub runtime until node 13 lands), click, input, read actions, settle | 1 week |
| C | Session: data store, cookie backup and audit, UA and viewport with the lock, popups, dialogs, downloads | 1 week |
| D | `execute_js`, `fetch`, `get_location`, screenshots and masks | 1 week |
| E | Policy gates, XCTest suite, the parity test on device, S1 | 1 week |

Total: about 5 weeks for one engineer with AI agents. Node 13 runs in parallel from phase B.

## 18. Open questions

1. D3: `execute_js` in the page world (this spec, for parity) or in the agent world (safer, no React fallback)?
2. Dead-tab limit: 120 s here, 300 s in Minis. A shorter limit gives the user faster recovery but can drop a slow checkout page.
3. Canary probes: Blinkit and Zepto pass (no `isTrusted` check). Instamart and Amazon.in are not tested. If one of them checks `isTrusted`, the fallback is "the agent highlights, the user taps", and node 22 needs that card.
4. The challenge wait goes past the step deadline (section 7). Node 07 and node 21 must accept a late result for that case, or the deadline must grow to 90 s for a `navigate`.
