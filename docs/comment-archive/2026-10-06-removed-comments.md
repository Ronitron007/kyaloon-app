# Removed code comments, 2026-10-06

This file keeps the code comments that the repo had before the comment ban.
The comment linter (`scripts/comment-lint`) found them at commit `a0a0769`.
The same data is in `2026-10-06-removed-comments.json`.

- Comments: 466 (275 TypeScript, 191 Swift)
- Files: 91
- Not removed: the contracts mirror (`src/agent/contracts/`), the generated `src/uniwind-types.d.ts`, the `/// <reference` directive and the `// swift-tools-version:` line.

## app/_layout.tsx

Line 14:

```ts
// The app is light only (spec 04c R9).
```

## app/(dev)/browser-lab.tsx

Line 1:

```ts
// Node 12 developer screen (spec section 12). Development builds only.
```

Line 2:

```ts
// Open it with: xcrun simctl openurl kyaloon-agent-browser kyaloon://browser-lab
```

## modules/agent-browser/index.ts

Line 1:

```ts
// Node 12: the native agent browser (Swift, modules/agent-browser/ios).
```

Line 2:

```ts
// App code uses the typed client in src/agent/browser/agentBrowser.ts, not these raw methods.
```

Line 8:

```ts
/** Gives control back to the agent. Returns the mode envelope. */
```

Line 11:

```ts
/** After the web content process dies. `reloaded` is false on a checkout or payment page (owner decision, 2026-10-05). */
```

Line 18:

```ts
/** A random UUID from SecureStore (src/agent/browser/dataStore.ts). Never the auth user ID. */
```

## modules/agent-browser/ios/AgentBrowserModule.swift

Line 3:

```swift
/// The Expo adapter of the agent browser (spec section 3). Every method takes one JSON
```

Line 4:

```swift
/// string and returns one JSON envelope. The work runs on a background queue, because the
```

Line 5:

```swift
/// step runner blocks while it waits for WebKit on the main thread.
```

Line 18:

```swift
// Node 21 and node 22 use this event: after `reloaded: false` the tab stays as it is,
```

Line 19:

```swift
// and the user or the agent decides the next action (owner decision, 2026-10-05).
```

## modules/agent-browser/ios/AgentBrowserView.swift

Line 3:

```swift
/// The React Native view that hosts the browser. The `dataStoreId` prop picks the
```

Line 4:

```swift
/// per-user data store (spec section 6.1). The first valid ID attaches the browser.
```

## modules/agent-browser/ios/Core/Package.swift

Line 2:

```swift
// The plain Swift core of the agent browser (node 12).
```

Line 3:

```swift
// AgentBrowserLogic has no UIKit or WebKit import, so it builds and runs on macOS
```

Line 4:

```swift
// with the command line tools: `swift run logic-checks`.
```

Line 5:

```swift
// AgentBrowserWebKit and its tests need Xcode and an iOS simulator.
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/BrowserBridge.swift

Line 3:

```swift
/// The string API that the Expo adapter calls. Each method takes one JSON request and returns
```

Line 4:

```swift
/// one JSON envelope: `{"ok":true,"value":...}` or `{"ok":false,"error":"<code>"}` (spec section 3).
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/ContractTypes.swift

Line 3:

```swift
// Codable mirrors of the node 06 native types (agent-contracts@1, release 4a67737, section 12).
```

Line 4:

```swift
// Swift names are camelCase. ContractCoding converts them to the snake_case JSON keys.
```

Line 5:

```swift
// The decoder ignores keys that phase A does not read.
```

Line 19:

```swift
/// One model action as JSON fields. Page actions keep every field, so node 13 can run them later.
```

Line 80:

```swift
/// Phase A sends no signals. Node 13 fills this type later.
```

Line 206:

```swift
/// The target fields that native code checks. TaskSpec keys are camelCase in the contract.
```

Line 247:

```swift
/// The errors that reject a whole call. Node 21 maps them (spec section 3).
```

Line 269:

```swift
/// Decodes one request. Any failure is `invalid_call`.
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/Deadline.swift

Line 4:

```swift
/// The result of a wait that has a deadline.
```

Line 10:

```swift
/// Races a piece of work against a GCD timer (`DispatchSourceTimer`).
```

Line 11:

```swift
///
```

Line 12:

```swift
/// Spec rule 1.4.3: never use `Task.sleep` for a deadline. Minis measured a 10 s
```

Line 13:

```swift
/// `Task.sleep` at about 42 s in the background. The timer uses the monotonic `DispatchTime`
```

Line 14:

```swift
/// clock, so a change of the device clock does not move it. This clock stops while the device
```

Line 15:

```swift
/// sleeps. Phase B sets the background rules (spec section 11).
```

Line 17:

```swift
/// Starts `work`, then blocks the calling thread until `work` calls its completion
```

Line 18:

```swift
/// or `milliseconds` pass. The first of the two wins. A late completion is ignored.
```

Line 19:

```swift
///
```

Line 20:

```swift
/// Never call this on the main thread when `work` needs the main thread.
```

Line 42:

```swift
/// Keeps the first outcome only.
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/NavigationRule.swift

Line 3:

```swift
/// The phase A navigation rule of the web view (spec section 7, phase A part).
```

Line 4:

```swift
/// Phase C adds the full navigation policy: scope, app schemes and universal links.
```

Line 6:

```swift
/// Only `https`, `about` and `blob` pages load.
```

Line 7:

```swift
/// A form resubmission never loads. It is a back or a reload to a page that a POST request
```

Line 8:

```swift
/// made, and WebKit then sends the form again. The form can be an order or a payment.
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/ObservationBuilder.swift

Line 3:

```swift
/// What the native layer knows about the active tab.
```

Line 9:

```swift
/// True after the web content process of the tab dies, until the next navigation commits.
```

Line 21:

```swift
/// Builds the phase A page snapshot. Node 13 replaces the content block later.
```

Line 22:

```swift
/// Until then the content is `unavailable reason=loading`, which format v1 allows.
```

Line 23:

```swift
/// After the web content process dies, the content is `unavailable reason=process_terminated`.
```

Line 30:

```swift
// The content reason and the observation_meta fallback must agree (node 06 invariant I06).
```

Line 52:

```swift
/// User mode: no page data leaves the phone (D51).
```

Line 65:

```swift
/// The host and the raw path of an HTTPS page, or nil when the contract cannot carry it.
```

Line 77:

```swift
/// Two or more DNS labels of lowercase ASCII, and a top label that is not all digits.
```

Line 89:

```swift
/// The contract path characters, and every `%` followed by two hex digits.
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/PageString.swift

Line 3:

```swift
/// Page text rules of observation format v1 (node 06 `sanitizePageText` and `quote`).
```

Line 5:

```swift
/// The cap of a label, such as the page title, in UTF-16 code units (`LABEL_UNITS`).
```

Line 8:

```swift
/// Replaces page `<` with U+2039 and page `{` with U+FF5B.
```

Line 13:

```swift
/// Keeps at most `units` UTF-16 code units. It never cuts a surrogate pair.
```

Line 26:

```swift
/// One JSON string literal with the same bytes as JavaScript `JSON.stringify`,
```

Line 27:

```swift
/// plus `\u` escapes for U+007F to U+009F, U+2028 and U+2029.
```

Line 51:

```swift
/// A page string for the observation: sanitize, cap, quote.
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/PolicyGate.swift

Line 3:

```swift
/// The hosts and targets of the configured task (node 06 `configureTask`).
```

Line 15:

```swift
/// A scope host, or a subdomain of one.
```

Line 22:

```swift
/// Site rules that native code enforces, whatever the model asks.
```

Line 24:

```swift
/// Never open these routes by URL. A direct load of Blinkit `/checkout` started a payment
```

Line 25:

```swift
/// transaction that locked the cart (probe, 2026-10-05). The agent reaches checkout only
```

Line 26:

```swift
/// through the site's own cart button.
```

Line 29:

```swift
/// A path segment that is a checkout word, at any depth: `/checkout`, `/shop/checkout/address`.
```

Line 30:

```swift
/// A segment must equal the word, so `/prn/checkout-cookies` does not match.
```

Line 35:

```swift
/// The Amazon cart-add URL of a contract target (entry `amazon_cart_add`). A load of it adds
```

Line 36:

```swift
/// the item again, so native code never repeats it by itself.
```

Line 42:

```swift
/// Payment provider hosts. A suffix matches the host itself and its subdomains.
```

Line 43:

```swift
/// The list is broad on purpose: a wrong match only stops an automatic reload.
```

Line 54:

```swift
/// A checkout route of any site, or any page of a payment provider.
```

Line 65:

```swift
/// The phase A policy gate. Phase C adds the order gate for clicks, the secret gate and the power rules.
```

Line 67:

```swift
/// A `navigate` must name a pinned target, use that target's URL, stay in scope,
```

Line 68:

```swift
/// and must not be a checkout route.
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/Ports.swift

Line 4:

```swift
/// Agent mode or user mode (spec section 10).
```

Line 10:

```swift
/// The current mode. The first user touch sets `.user`. Only Resume sets `.agent` again.
```

Line 54:

```swift
/// The web content process of the tab died before the navigation ended (spec section 11).
```

Line 58:

```swift
/// The native browser that the step runner drives. Node 12 implements it with WKWebView.
```

Line 59:

```swift
/// The runner calls it on its own queue, never on the main thread.
```

Line 63:

```swift
/// The URL of the back item of the active tab, or nil when there is no history.
```

Line 81:

```swift
/// The page runtime (node 13). It runs page actions inside the page.
```

Line 86:

```swift
/// Phase A has no page runtime. Every page action is `not_run` until node 13 lands.
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/Recovery.swift

Line 3:

```swift
/// Recovery settings (spec section 4.4). Owner decision, 2026-10-05: the dead-tab limit is
```

Line 4:

```swift
/// 120 s, as a setting. A dead tab shows only on page calls, so the phase B watchdog reads it.
```

Line 15:

```swift
/// The one place that decides if native code may load a page again by itself.
```

Line 17:

```swift
/// Owner decision, 2026-10-05: never rebuild or reload a tab on a checkout or payment page.
```

Line 18:

```swift
/// A direct load of Blinkit `/checkout` started a payment transaction and locked the cart
```

Line 19:

```swift
/// (probe, 2026-10-05). An automatic reload of such a page can do the same harm.
```

Line 24:

```swift
/// The page on screen can differ from the reload target: a script can move the page to
```

Line 25:

```swift
/// `/checkout` with `history.pushState`, and that makes no new committed page. Native code
```

Line 26:

```swift
/// reloads only when the target may reload and the page on screen is not a checkout,
```

Line 27:

```swift
/// payment or cart-add page. With no page on screen, the target rule decides.
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/StepRunner.swift

Line 4:

```swift
/// Runs native calls in the order of spec section 4.1. Each call blocks the calling thread,
```

Line 5:

```swift
/// so the adapter calls it on a background queue.
```

Line 29:

```swift
// MARK: Task
```

Line 31:

```swift
/// Installs the task scope. It does not navigate. A second call replaces the task.
```

Line 42:

```swift
// MARK: Calls
```

Line 49:

```swift
/// Code-only load of a pinned target URL (node 06 section 12.1).
```

Line 128:

```swift
// MARK: Actions
```

Line 163:

```swift
/// Contract I04: each result carries the ref of its action, and the target_id of a navigate
```

Line 164:

```swift
/// action, for every status. The check of a result against its call needs both.
```

Line 178:

```swift
// The navigation may or may not have reached the server, so the outcome is unknown.
```

Line 183:

```swift
// MARK: State
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/AgentBrowserController.swift

Line 8:

```swift
/// One browser for one data store ID: the driver, the step runner, the bridge and the mode.
```

Line 9:

```swift
/// Create and attach it on the main thread. The bridge methods run on a background queue.
```

Line 11:

```swift
/// The controller of the mounted browser view. The Expo module reads it.
```

Line 13:

```swift
/// Called with each mode change of any controller. The Expo module sends it as an event.
```

Line 15:

```swift
/// Called on the main thread after a web content process dies. The Bool says if the page was reloaded.
```

Line 27:

```swift
/// One controller for each data store ID, so a remount reuses the same browser and logins.
```

Line 51:

```swift
/// Shows the active tab in `container` and starts to watch for the first user touch.
```

Line 52:

```swift
/// A second attach moves the browser to the new container.
```

Line 61:

```swift
/// Resume: the user gives control back to the agent (node 22 draws the button).
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/TouchPauseRecognizer.swift

Line 5:

```swift
/// Sees the first touch on the browser and never blocks it (spec section 10).
```

Line 6:

```swift
/// The touch still reaches the page. The recognizer only reports it.
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/WebKitPageDriver.swift

Line 8:

```swift
/// The WKWebView side of `PageDriver` (spec sections 2, 6.1 and 7, phase A part).
```

Line 9:

```swift
///
```

Line 10:

```swift
/// Every WebKit call runs on the main thread. The step runner calls this class on its own
```

Line 11:

```swift
/// queue and waits with `Deadline`. A call on the main thread returns `.failed` at once,
```

Line 12:

```swift
/// because a wait on the main thread would block WebKit itself.
```

Line 17:

```swift
/// Pending navigations, keyed by the navigation, with the web view that started each one.
```

Line 19:

```swift
/// The HTTP method of the latest main-frame navigation of each web view.
```

Line 21:

```swift
/// The last committed page of each web view that a GET request made. A POST page is never kept.
```

Line 23:

```swift
/// Web views whose content process died. A commit clears the mark.
```

Line 26:

```swift
/// Called on the main thread when the active tab changes.
```

Line 28:

```swift
/// Called on the main thread after a web content process dies. The Bool says if the driver reloaded the page.
```

Line 31:

```swift
/// The number of pending navigations. Main thread only. The tests use it.
```

Line 34:

```swift
/// Call on the main thread.
```

Line 45:

```swift
/// The web view of the active tab. Main thread only.
```

Line 48:

```swift
// MARK: PageDriver
```

Line 85:

```swift
// MARK: WKNavigationDelegate
```

Line 109:

```swift
/// Spec section 11 and owner decision of 2026-10-05: the web content process died.
```

Line 110:

```swift
/// End every pending navigation of this web view, and reload the last committed GET page
```

Line 111:

```swift
/// only when `TabRecovery.mayReload` allows it for that page and for the page on screen.
```

Line 112:

```swift
/// Never reload a checkout, payment or cart-add page.
```

Line 128:

```swift
/// Phase A: `NavigationRule` decides. Phase C adds the full navigation policy.
```

Line 129:

```swift
/// The method of each main-frame navigation is kept, so a POST page is never reloaded.
```

Line 139:

```swift
// MARK: Private
```

Line 150:

```swift
/// Starts a navigation on the main thread and waits for its finish or failure.
```

Line 151:

```swift
///
```

Line 152:

```swift
/// `settlesAt`: WebKit sends no `didFinish` for a back navigation to an entry that
```

Line 153:

```swift
/// `history.pushState` made (a single-page site). So the wait also ends when the web view
```

Line 154:

```swift
/// shows that URL and does not load. Both properties are public and observable.
```

Line 196:

```swift
/// The observations of one wait. Main thread only.
```

## modules/agent-browser/ios/Core/Sources/logic-checks/Checker.swift

Line 3:

```swift
/// A small check runner. XCTest needs Xcode, so the logic checks run as a plain program.
```

## modules/agent-browser/ios/Core/Sources/logic-checks/Fixture.swift

Line 4:

```swift
/// The node 06 fixture `nat-context` (examples/native.json), as the Worker sends it.
```

## modules/agent-browser/ios/Core/Sources/logic-checks/GoldenChecks.swift

Line 4:

```swift
/// The golden replies in modules/agent-browser/golden/. The app test
```

Line 5:

```swift
/// src/agent/browser/nativeGolden.test.ts checks every file with the node 06 schema,
```

Line 6:

```swift
/// so these files prove that the Swift output is contract-valid.
```

Line 8:

```swift
// logic-checks
```

Line 9:

```swift
// Sources
```

Line 10:

```swift
// Core
```

Line 11:

```swift
// ios
```

Line 12:

```swift
// agent-browser
```

Line 27:

```swift
// The request goes next to the reply, so the app test can check the reply against its call (contract I04).
```

## modules/agent-browser/ios/Core/Sources/logic-checks/main.swift

Line 3:

```swift
// Run: `swift run logic-checks` in modules/agent-browser/ios/Core.
```

Line 4:

```swift
// Add `--write-golden` to write the golden replies in modules/agent-browser/golden/ again.
```

## modules/agent-browser/ios/Core/Sources/logic-checks/MirrorFixtureChecks.swift

Line 4:

```swift
/// The repository root, found from the path of this file.
```

Line 6:

```swift
// logic-checks
```

Line 7:

```swift
// Sources
```

Line 8:

```swift
// Core
```

Line 9:

```swift
// ios
```

Line 10:

```swift
// agent-browser
```

Line 11:

```swift
// modules
```

Line 12:

```swift
// the repository root
```

Line 14:

```swift
/// Owner decision, 2026-10-05: drift in the Swift types must fail a check.
```

Line 15:

```swift
/// Every valid native request fixture of the app mirror must decode in Swift.
```

Line 16:

```swift
/// A request that is invalid only by a bound (a deadline, a cap, an extra key) is the job of the
```

Line 17:

```swift
/// TypeScript client: it refuses such a request before the request reaches native code (Task 7).
```

Line 53:

```swift
// Release 3 has 7 valid native request fixtures and 16 valid Action fixtures.
```

## modules/agent-browser/ios/Core/Sources/logic-checks/PolicyChecks.swift

Line 50:

```swift
// Final review I1: a checkout word in any path segment, and the Amazon cart-add URL of the contract.
```

Line 57:

```swift
// Final review I1: the page on screen can differ from the reload target (history.pushState).
```

Line 71:

```swift
// Final review M4: a form resubmission (a back or reload to a POST page) sends the form again.
```

## modules/agent-browser/ios/Core/Sources/logic-checks/StepRunnerChecks.swift

Line 8:

```swift
// 1. Order and the stop rule.
```

Line 33:

```swift
// 2. Phase A runtime.
```

Line 42:

```swift
// 3. Navigate outcomes.
```

Line 85:

```swift
// 4. User mode and takeover.
```

Line 116:

```swift
// 5. Cancel.
```

Line 130:

```swift
// 6. Busy, task and request checks.
```

Line 151:

```swift
// 7. Deadline across actions.
```

Line 163:

```swift
// 8. loadUrl.
```

Line 183:

```swift
// 9. Contract I04: every result echoes the ref and the target_id of its action, for every status.
```

Line 187:

```swift
/// True when each result has the ref of its action, and the target_id of a navigate action.
```

## modules/agent-browser/ios/Core/Tests/AgentBrowserWebKitTests/AgentBrowserWebKitTests.swift

Line 7:

```swift
/// Runs on an iOS simulator through xcodebuild. The driver blocks its caller, so each test
```

Line 8:

```swift
/// calls it from a background queue and waits with an expectation. The wait keeps the
```

Line 9:

```swift
/// main run loop free for WebKit.
```

Line 22:

```swift
/// Loads `html` as the response of a GET request for `base`. `loadHTMLString` adds no
```

Line 23:

```swift
/// back-forward item, so the helper uses `loadSimulatedRequest`, which acts as a real page load.
```

Line 38:

```swift
/// Moves the page to `path` with `history.pushState`, as a single-page site does, and waits for the URL.
```

Line 106:

```swift
// UIKit ignores a state change outside a real touch event, so the state stays `.possible`
```

Line 107:

```swift
// here. The test checks the settings that let every touch through to the page instead.
```

Line 139:

```swift
// Process death. The tests call the public delegate method directly, the same call that
```

Line 140:

```swift
// WebKit makes. `shop.example` never resolves, so a reload sends no request to a real merchant.
```

Line 163:

```swift
// Terminate as soon as the navigation is pending, before the network can fail it.
```

Line 178:

```swift
// Final review fixes.
```

## src/agent/agent-contracts.test.ts

Line 34:

```ts
// JSON.parse keeps a "__proto__" key as data. A JSON module import would not.
```

## src/agent/agent-contracts.ts

Line 1:

```ts
// Node 06: the only import path for the shared agent contracts in the app.
```

Line 2:

```ts
// src/agent/contracts/ is a byte-identical mirror of kyaloonAI src/contracts/. Never edit it.
```

Line 3:

```ts
// To update it, run kyaloonAI `pnpm contracts:sync -- --source-ref <release sha> --app <this repo> --write`.
```

## src/agent/browser/agentBrowser.ts

Line 1:

```ts
// Node 12: the typed client of the agent-browser Expo module.
```

Line 2:

```ts
// The native module takes one JSON string and returns one JSON envelope (spec section 3).
```

Line 3:

```ts
// This client checks each request and each reply with the node 06 schemas.
```

Line 23:

```ts
/** The JSON-string methods of `modules/agent-browser`. */
```

Line 34:

```ts
/** The codes that the native bridge sends in an error envelope. */
```

Line 39:

```ts
/**
 * Owner decision, 2026-10-05: Swift is the only clock for a step. The client waits for the
 * Swift reply and gives up only when Swift does not answer by `deadline_ms + BACKSTOP_EXTRA_MS`.
 * The 70 s cover the bot-check wait of up to 60 s (spec section 7) plus 10 s of margin.
 */
```

Line 45:

```ts
/** The backstop of a call that carries no deadline: configureTask, cancel, clearTask, getMode. */
```

Line 92:

```ts
/** Waits for the native reply. Only a missing reply at the backstop ends the wait. A late reply is ignored. */
```

Line 109:

```ts
/** Reads one native envelope. Anything that is not a valid envelope is `invalid_reply`. */
```

## src/agent/browser/dataStore.ts

Line 1:

```ts
// Node 12, spec 6.1: one WKWebsiteDataStore per Kyaloon user, named by a random UUID
```

Line 2:

```ts
// in SecureStore. The UUID is never the auth user ID.
```

Line 8:

```ts
/** The two SecureStore methods this module needs. */
```

Line 14:

```ts
/** Returns the stored data store ID. Makes and stores a new one when it is missing or not a UUID. */
```

## src/agent/browser/lab.ts

Line 1:

```ts
// Node 12: request builders for the developer screen (app/(dev)/browser-lab.tsx).
```

Line 2:

```ts
// Development builds only. The lab task is a copy of the node 06 fixture `nat-context`
```

Line 3:

```ts
// with the page URL as its one target.
```

Line 7:

```ts
/** A well-formed hash. The native layer does not check it in phase A. */
```

Line 12:

```ts
/** A task id in the node 06 format: `task_`, one of 0-7, then 25 Crockford base32 characters. */
```

Line 20:

```ts
/** One lab task for an https page, or null for any other URL. */
```

Line 60:

```ts
/** The actions text box of the lab screen: a JSON array of 1 to 4 actions, checked as one StepRequest. */
```

## src/agent/browser/nativeGolden.test.ts

Line 13:

```ts
// modules/agent-browser/golden/ holds replies that the Swift logic writes (`swift run logic-checks`).
```

Line 14:

```ts
// The file name starts with the node 06 schema name. Every file must pass that schema.
```

Line 33:

```ts
// Contract I04 to I07: a step reply must also match the call that made it. The Swift logic writes
```

Line 34:

```ts
// StepRequest.<case>.json next to each StepReply.<case>.json for this check.
```

Line 40:

```ts
/** The phone StepResult that node 21 sends for a reply: the page with its [last] section, and the results. */
```

## src/agent/golden/golden.test.ts

Line 1:

```ts
// Node 06 golden harness (spec 13.1). It checks the fixture, the page file and the
```

Line 2:

```ts
// normalization rules. It does not claim browser parity: node 16 runs these pages in
```

Line 3:

```ts
// Playwright WebKit and in a real WKWebView.
```

## src/agent/vite-glob.d.ts

Line 1:

```ts
// Vitest (Vite) loads every matching file as text with import.meta.glob and the ?raw query.
```

## src/components/chat/chat-failure.ts

Line 5:

```ts
/** What a failed turn changes in the chat entry (spec 1 section 9, failure handling). */
```

Line 8:

```ts
// The server can have rows of a failed turn that this entry never got.
```

Line 15:

```ts
/** A new turn must not resume from a stale cursor, or the replay puts rows of other turns into it. */
```

Line 20:

```ts
/** Load a chat that is not in memory, and load again a chat whose last load failed with a retryable error. */
```

Line 25:

```ts
/** The app forgets the saved last chat only when the server says that the chat is not there. */
```

## src/components/chat/ChatHeader.tsx

Line 8:

```ts
/** The title of the open chat. Null shows "Kyaloon". */
```

Line 10:

```ts
/** Spec chat shell R4: the New chat button shows only for a dirty chat. */
```

Line 12:

```ts
/** Spec chat shell R6: the "…" menu shows only when End chat is possible. */
```

Line 19:

```ts
/** The top bar of the chat screen (spec chat shell R1 to R6). The history drawer opens from the right. */
```

Line 25:

```ts
/* First in the tree, so the buttons on top of it get the taps. */
```

## src/components/chat/ChatMarkdown.tsx

Line 8:

```ts
// Nested Text inherits the parent font and color, so each inline part sets only what it changes.
```

## src/components/chat/ChatProvider.tsx

Line 63:

```ts
/** Unsent text for each chat, in memory only (spec chat shell R19 to R22). */
```

Line 95:

```ts
// The composer reads a draft right after it saves one, before React renders again.
```

Line 149:

```ts
// An empty history list still leaves the composer usable.
```

Line 220:

```ts
/* send() cold-opens */
```

Line 228:

```ts
/** Spec 1 section 8: load the server history again, so a new turn does not resume from a stale cursor. */
```

Line 313:

```ts
// On failure, the send goes ahead. The session drops replayed rows that are not part of the new turn.
```

Line 432:

```ts
/** Spec 1 section 9: send the failed turn again with the same turn id, so the server can dedupe it. */
```

## src/components/chat/ChatScreen.tsx

Line 40:

```ts
// Spec 04b R10: the gap between the composer and the keyboard.
```

Line 149:

```ts
// KeyboardController.dismiss() blurs the enriched field. Keyboard.dismiss() does not (spec 04b R11).
```

Line 151:

```ts
// The composer moves up by the keyboard height less this value, so the gap above the keyboard is KEYBOARD_GAP.
```

Line 160:

```ts
/* Spec chat shell R7 and R8: the history lives on the right and pushes the chat aside. The drawer takes no className. */
```

Line 168:

```ts
// The drawer calls Keyboard.dismiss(), which does not blur the enriched field (spec 04b R11).
```

Line 303:

```ts
/* Spec chat shell R18: an ended chat keeps the composer mounted, so the draft switch still runs. */
```

## src/components/chat/composer/ChatComposer.tsx

Line 16:

```ts
// About 5 lines of 16 pt text (spec 04b R2).
```

Line 23:

```ts
/** The draft key of the open chat (spec chat shell R19). */
```

Line 25:

```ts
/** The open chat has ended. Its field clears, and it keeps no draft (spec chat shell R18). */
```

Line 36:

```ts
// The switch below reads the text after an await, so it needs the value of now, not of the last render.
```

Line 38:

```ts
// Null until the first run, so a new composer loads the draft of the open chat.
```

Line 59:

```ts
// Reads the field as a draft. If the HTML read fails, the plain text is the draft, without its mentions.
```

Line 70:

```ts
// Spec chat shell R18 and R20: keep the draft of the chat the user leaves, and show the draft of the next chat.
```

Line 71:

```ts
// The steps run one after another, so a fast second switch reads the field after the first one.
```

Line 88:

```ts
// A rejected step must not stop the later steps.
```

Line 124:

```ts
/* Spec chat shell R15: one round field, with the send button inside it on the right. */
```

## src/components/chat/composer/MentionPickList.tsx

Line 8:

```ts
/** The @ pick list above the field (spec 04b R4, R5). */
```

## src/components/chat/HistoryDrawer.tsx

Line 22:

```ts
/** The content of the history drawer on the right side (spec chat shell R9 to R14). */
```

Line 33:

```ts
// Spec chat shell R10: the list goes back to the short list when the drawer closes.
```

Line 72:

```ts
/* Mirrored from the reference for a drawer on the right: the gear at the inner edge, "Chat" at the outer edge. */
```

## src/components/chat/ProductSheet.tsx

Line 9:

```ts
// Text colors for a score on a light surface. Full class names, so Tailwind finds them.
```

Line 23:

```ts
/** The product sheet (spec 04b R16). No buy button and no web link. */
```

Line 40:

```ts
// While the sheet closes, productId is null. Keep the last content, so the sheet does not go blank.
```

## src/components/chat/ScrollToEndButton.tsx

Line 8:

```ts
/** Centered control above the composer. A tap scrolls to the newest line. */
```

## src/components/chat/UserMessageText.tsx

Line 8:

```ts
/** A sent user message. Mentions show in the field colors, and a product mention opens the sheet (spec 04b R15). */
```

Line 21:

```ts
// The package gives the attributes without the data- prefix.
```

## src/components/chat/useStickToEnd.ts

Line 25:

```ts
/**
 * Keeps the transcript on the newest line while that line stays on screen.
 * Spec: docs/superpowers/specs/2026-10-04-chat-stick-to-end-design.md
 */
```

## src/components/icons/ChatIcons.tsx

Line 3:

```ts
// Line icons on a 24 pt grid, drawn to match the reference chat app (spec chat shell R23, R24).
```

Line 4:

```ts
// The caller gives the color from a theme CSS variable.
```

Line 19:

```ts
/** Two lines, the lower line shorter. Opens the chat history. */
```

Line 24:

```ts
/** A rounded square with a pencil. Starts a new chat. */
```

Line 37:

```ts
/** Three dots. Opens the chat actions. */
```

Line 48:

```ts
/** An arrow up. Sends the message. */
```

Line 53:

```ts
/** A small pencil. Marks a chat that has an unsent draft. */
```

Line 58:

```ts
// A gear with 8 teeth around a ring, as one closed path.
```

Line 77:

```ts
/** A gear. Opens the account menu. */
```

## src/css.d.ts

Line 1:

```ts
// Metro loads global.css through Uniwind. TypeScript needs this line to accept the import.
```

## src/lib/api-base.ts

Line 1:

```ts
/** Same shape as the web client's NEXT_PUBLIC_API_URL: already includes `/api`. */
```

## src/lib/app-lifecycle.ts

Line 4:

```ts
/** AppState gives 'active', 'inactive', 'background' or no value yet. Only 'background' stops the socket timers. */
```

Line 9:

```ts
/** Foreground and background changes for the direct chat socket (spec 1 section 9). */
```

## src/lib/auth-user.ts

Line 1:

```ts
/** Keep the same user object when the id did not change, so token refresh cannot reload chat. */
```

Line 7:

```ts
/** Chat init reloads only when this key changes. A new session object with the same id does not. */
```

Line 12:

```ts
/**
 * A signed-in account leaves when the next key is no account (null) or a different account.
 * A sign-in from the signed-out state does not leave.
 * The previous key is undefined at app start.
 */
```

## src/lib/catalog-api.ts

Line 113:

```ts
/** GET /autocomplete. The query is cut to 100 characters. No auth header. */
```

Line 120:

```ts
/** GET /product/:id/chat-context. 404 means the product is no longer listed. */
```

## src/lib/chat-api.ts

Line 17:

```ts
/** The chat screen registers this. A failed auth retry shows sign-in. */
```

Line 22:

```ts
/** Spec 1 section 11: one value selects one transport for the socket, the list and the get. */
```

Line 54:

```ts
/** An invalid EXPO_PUBLIC_CHAT_API_URL makes chat unavailable. It never falls back to Railway. */
```

Line 128:

```ts
// Phase 1: the RealDose get. Its version is a safe start, because the Worker clamps it to the stable boundary.
```

Line 196:

```ts
/** POST /chat/get on the RealDose API. Phase 1 keeps chat HTTP there in both modes. */
```

## src/lib/chat-types.ts

Line 190:

```ts
/** Seq of the stored row that holds this message. A local message has none until the server echoes it. */
```

Line 193:

```ts
/** Seqs of deltas that built this bubble. Used to replace it from block_end. */
```

Line 195:

```ts
/** Set when block_end has closed this bubble. Later deltas start a new one. */
```

Line 199:

```ts
/** A turn that the user can send again with the same turn id (spec 1 section 9). */
```

Line 238:

```ts
/** The entry can miss server rows, so the app loads the history again before the next send (spec 1 section 8). */
```

## src/lib/chat/agent-steps.ts

Line 19:

```ts
/**
 * Data tools the proxy executes. The browser never sees their tool_use frames
 * live; history can still contain them, and those blocks collapse into steps.
 * The set matches api/src/chat/workerProxy.ts WORKER_PROXY_DATA_TOOLS.
 */
```

## src/lib/chat/auth-coordinator.ts

Line 1:

```ts
/**
 * One token source for every chat HTTP call and every chat socket (spec 1 section 9).
 * A forced refresh runs once at a time. Callers that come while it runs get the same result,
 * so they do not all rotate the same refresh token.
 */
```

Line 10:

```ts
/** Unix seconds. */
```

Line 20:

```ts
/** The current session. Supabase refreshes it first when it expires within 90 seconds. */
```

Line 22:

```ts
/** A new access token from the refresh token. */
```

Line 33:

```ts
/** A token for this user that stays valid for 60 seconds or more, when the server issues one. */
```

Line 35:

```ts
/** One forced refresh at a time. */
```

Line 49:

```ts
/** A session of another account is never used. The caller stops, because the account changed. */
```

Line 71:

```ts
// A short-lived refreshed token is still the newest token. Do not refresh in a loop.
```

## src/lib/chat/chat-shell.ts

Line 3:

```ts
/** The unsent text of one chat. The HTML keeps the mentions (spec chat shell R19 to R22). */
```

Line 9:

```ts
/** The draft key of a chat that has no chat id yet. */
```

Line 12:

```ts
/** The history drawer shows this many chats before "See all…" (spec chat shell R10). */
```

Line 19:

```ts
/** Returns the same map when nothing changes, so React does not render again. */
```

Line 37:

```ts
/** Spec chat shell R5: the New chat button shows for a saved chat or a chat with messages. */
```

Line 42:

```ts
/** Spec chat shell R6: End chat needs messages, no turn in progress, and a chat that has not ended. */
```

## src/lib/chat/direct-http.ts

Line 5:

```ts
/** Spec 1 section 5. Status 0 means that no HTTP response came back. */
```

Line 24:

```ts
/** All public content at or below this seq is settled (spec 1 section 8). */
```

Line 45:

```ts
/** Called when no session is left, or a refreshed token is also rejected. The app shows sign-in. */
```

Line 52:

```ts
/** Diagnose a failed socket upgrade. Uses the given token. Does not refresh it (spec 1 section 9). */
```

Line 135:

```ts
/** One forced refresh after a 401. A second 401 shows sign-in. */
```

## src/lib/chat/history-decode.ts

Line 6:

```ts
/**
 * Decode the Worker chat history envelope into the frontend's `ChatMessage[]`.
 * Used for history replay (switchConversation) and 409 version-conflict resync.
 *
 * Worker returns Anthropic-style blocks (`{type:'text'}`, `{type:'tool_use'}`,
 * `{type:'tool_result'}`, `{type:'thinking'}`).
 * We flatten this to the legacy ChatMessage shape so the existing renderer can display it.
 *
 * Blocks skipped or collapsed in UI:
 *   - thinking: hidden by default. Surfaced as a "Thinking" dropdown when
 *     NEXT_PUBLIC_CLAUDE_TRACE=1 (TRACE_ENABLED).
 *   - data toolUse (search_products, etc.) and agent_activity blocks: collapsed
 *     into a single agent_steps row per assistant message.
 *   - toolResult: internal dummy ack or real data result; not user-facing.
 */
```

Line 39:

```ts
/** Direct route only: all public content at or below this seq is settled (spec 1 section 8). */
```

Line 44:

```ts
/**
 * Render-tool name → frontend dispatcher `tool_type`.
 * Must stay in sync with the Worker frontend tool surface.
 *
 * `show_user_profile_form` intentionally absent — per ADR 2026-04-14 decision 4,
 * the form is triggered by a future `form_request` SSE event, not a render tool.
 */
```

Line 128:

```ts
/** Decode a full `{version, messages}` envelope into {version, messages: ChatMessage[]}.
 *  Second pass pairs `show_multiple_choice_questions` toolUse blocks with their
 *  matching tool_result (by tool_use_id) and attaches the answers for read-only render.
 */
```

Line 134:

```ts
/** The resume cursor: resume_seq on the direct route, else version. */
```

Line 138:

```ts
// Pass 1: collect MCQ tool_results by tool_use_id.
```

Line 151:

```ts
// Pass 2: decode messages, inject `submitted` into MCQ blocks when paired,
```

Line 152:

```ts
// and synthesize one collapsed agent_steps row for worker/proxy tool activity.
```

Line 246:

```ts
// tool_result / thinking / unknown — skip.
```

## src/lib/chat/history-entry.ts

Line 4:

```ts
/** The last question card that has no answers yet. */
```

Line 16:

```ts
/** A chat entry from a decoded history. The entry version is the resume cursor. */
```

## src/lib/chat/reduce-entry.ts

Line 64:

```ts
/**
 * A delta appends only to an open bubble. block_end finalizes one bubble:
 * the one already carrying this seq, else the open prefix/same-seq bubble,
 * else a new finalized bubble. A later block therefore cannot erase the previous one.
 */
```

Line 146:

```ts
/** A replay can resend a row that the history or an earlier turn already shows. Show it once. */
```

Line 157:

```ts
/** Spec 1 section 8: remove the provisional content of this turn above the replay start. */
```

## src/lib/chat/socket.ts

Line 3:

```ts
/** RN WebSocket accepts `{ headers }` as a third argument. DOM lib types stop at two. */
```

Line 10:

```ts
/**
 * React Native always sends Origin (the socket URL rewritten to http/https).
 * A physical device pointed at a LAN or tunnel API is rejected unless that
 * origin is on the proxy allow-list. In dev, EXPO_PUBLIC_WS_ORIGIN overrides it.
 * Release builds leave the header unset.
 */
```

## src/lib/chat/stick-to-end.ts

Line 1:

```ts
/** Gap under the viewport that still counts as the end (the old pin used 80). */
```

Line 11:

```ts
/** The end was on screen before this event. */
```

Line 13:

```ts
/** A drag or a fling from the user is in progress. */
```

Line 22:

```ts
/** Points of content below the viewport. An unmeasured list counts as flush. */
```

Line 28:

```ts
/** True when the newest line is still on screen. The gap is the leave-follow threshold. */
```

Line 33:

```ts
/** A finger sets follow mode. It never asks for a programmatic scroll. */
```

Line 38:

```ts
/**
 * Content grew.
 * Scroll to the end only when follow mode is on and the user did not move the list.
 * A follow scroll runs when the newest line is not flush with the bottom.
 */
```

Line 49:

```ts
/** A scroll event from scrollToEnd, layout, or the keyboard. It does not scroll again, and it keeps follow mode. */
```

Line 54:

```ts
/** The down button shows only while an answer streams off screen. */
```

## src/lib/chat/stream/ChatSession.ts

Line 22:

```ts
/** Called before every new socket, including reconnect. Return the current access token. */
```

Line 24:

```ts
/** Called once, before the auth retry. Return a newly issued access token. */
```

Line 26:

```ts
/** Called when the auth retry also fails. The app shows the sign-in screen. */
```

Line 55:

```ts
/** Highest seq confirmed by block_end, tool_use, or a turn-matching turn_end. Deltas do not move this. */
```

Line 59:

```ts
/** Bookkeeping for seqs seen as deltas. Not the resume cursor. */
```

Line 112:

```ts
/** Issue a new access token, then close so the one auth retry opens with it. */
```

Line 137:

```ts
/** Proxy treats any non-string turn_id as the resume sentinel, including null. */
```

Line 169:

```ts
/** Proxy getUser can drop the first resume. Close so the retry path runs. */
```

Line 174:

```ts
/* onclose retries */
```

Line 253:

```ts
/* already closed */
```

Line 332:

```ts
/* onclose retries once */
```

Line 342:

```ts
/* onclose retries */
```

Line 415:

```ts
// onclose drives retry.
```

Line 525:

```ts
/* onclose reopens once */
```

Line 531:

```ts
/* stay closed */
```

Line 537:

```ts
/* onclose resets idle state */
```

Line 557:

```ts
/* send() is the backstop */
```

Line 593:

```ts
/* already closed */
```

## src/lib/chat/stream/ChatTransportSession.ts

Line 9:

```ts
/** Wire turn id. The direct session uses it, and a retry sends the same id again. The legacy session makes its own. */
```

Line 13:

```ts
/**
 * Per-chat persistent session abstraction. Implementations:
 * - ChatSession: the Railway proxy socket (legacy transport)
 * - DirectChatSession: the Worker direct route (spec 1)
 */
```

Line 25:

```ts
/** Highest seq confirmed by block_end, tool_use, or a turn-matching turn_end. */
```

## src/lib/chat/stream/direct-frames.ts

Line 4:

```ts
/** Direct socket protocol, spec 1 sections 6, 8 and 10. */
```

Line 11:

```ts
/** Unix seconds. The server closes the socket with 4401 at this time. */
```

Line 17:

```ts
/** Replay starts after this seq. The app rebuilds its provisional content above it. */
```

Line 91:

```ts
/** A direct terminal turn_end carries the stable cursor. Null when it has none. */
```

Line 107:

```ts
/** Spec 1 section 9, failure handling table. */
```

Line 140:

```ts
/** Spec 1 section 10. The server closes the socket with 1008 for a frame that fails these checks. */
```

## src/lib/chat/stream/direct-test-kit.ts

Line 7:

```ts
/** Fakes for the DirectChatSession tests. No test runs in this file. */
```

Line 33:

```ts
/** A close that the app asks for. */
```

Line 41:

```ts
/** A close that the server or the network causes. */
```

Line 58:

```ts
/** Open the socket and send session_ready. */
```

Line 128:

```ts
/** Run pending promise work and zero-delay timers under fake timers. */
```

## src/lib/chat/stream/DirectChatSession.node07.test.ts

Line 45:

```ts
// The Worker runs the late continuation under the submission ID, so it streams in this turn.
```

## src/lib/chat/stream/DirectChatSession.ts

Line 22:

```ts
/** A turn that ended with no answer. The kind tells the chat screen what to offer. */
```

Line 39:

```ts
/** HTTPS origin of the Worker, from EXPO_PUBLIC_CHAT_API_URL. */
```

Line 46:

```ts
/** GET /v1/chat/access with the token of the failed upgrade. Phase 2 only. */
```

Line 48:

```ts
/** resume_seq of a new history get. The session uses it once after invalid_cursor. */
```

Line 55:

```ts
/** Structured events only. Never pass a token, a header, or a frame body. */
```

Line 87:

```ts
/** after_seq of resume_begin. The rebuild waits for resume_complete. */
```

Line 89:

```ts
/** Replayed rows. They wait for resume_complete, which says whether they belong to the open turn. */
```

Line 99:

```ts
/** Texts of the user row, used to drop its echo while its seq is not known. */
```

Line 101:

```ts
/** Seq of the user row of this turn, from turn_begin or the first echo. */
```

Line 106:

```ts
/** One recovery cycle ends at the next resume_complete. */
```

Line 131:

```ts
/**
 * Chat session on the Worker direct route (spec 1 sections 6, 8 and 9).
 * One socket at a time. The Connection object is the generation guard:
 * a callback of a replaced or closed socket finds `this.conn !== conn` and does nothing.
 */
```

Line 169:

```ts
/** The stable resume cursor. Only resume_seq values move it. */
```

Line 199:

```ts
// A retry of a turn that went out before: ask the server for its status on a new socket.
```

Line 204:

```ts
// A socket in setup asks for the turn status at resume_complete.
```

Line 279:

```ts
/* onclose decides */
```

Line 296:

```ts
// wrong_user: the account changed. ChatProvider closes this session.
```

Line 361:

```ts
// Replay content waits for resume_complete. A preconnect without a turn drops it.
```

Line 383:

```ts
// The server has no trigger for this turn, so no replayed row is part of it.
```

Line 386:

```ts
// Replay content does not reset the turn timer.
```

Line 491:

```ts
/** A loss that the app did not ask for. Spec 1 section 9, failure handling. */
```

Line 520:

```ts
/** A native socket hides the HTTP status of a failed upgrade. Ask the access route once per cycle. */
```

Line 553:

```ts
/** At most one forced refresh in one recovery cycle. A second auth rejection shows sign-in. */
```

Line 601:

```ts
// Too late to renew: the server closes with 4401 at expiry, and the auth recovery runs.
```

Line 625:

```ts
// A suspended app reads no frames. The turn and setup limits count foreground time only.
```

Line 667:

```ts
/** Closes the socket on purpose. Its later callbacks do nothing, because this.conn changes first. */
```

Line 680:

```ts
// The socket is already closing.
```

Line 700:

```ts
// onclose starts the recovery.
```

## src/lib/chat/stream/events.ts

Line 1:

```ts
/**
 * Events streamed over one chat turn, from the Fastify proxy or from the Worker direct route.
 * Every turn ends with exactly one of {type:'done'} or {type:'error'}
 * from the client's point of view. A transport failure rejects the turn
 * promise instead of emitting either event.
 */
```

Line 23:

```ts
/** Wire seq. Deltas share a seq with the later block_end under the Worker doc. */
```

Line 31:

```ts
/** Wire seq. Deltas share a seq with the later block_end under the Worker doc. */
```

Line 55:

```ts
/** Row seq from the frame. */
```

Line 64:

```ts
/** Row seq from the frame. */
```

Line 72:

```ts
/** Row seq from the frame. */
```

Line 83:

```ts
/**
 * Direct route only (spec 1 section 8). Replay starts after `after_seq`.
 * The app removes its provisional content of the turn above that seq before the replay arrives.
 */
```

## src/lib/chat/stream/worker-frames.ts

Line 41:

```ts
/**
 * Build a Worker DO turn frame. The frame carries only the messages.
 * It does not include `category` from ChatTransportSendRequest.
 * The proxy reads the profile of the signed-in user from Supabase, and the Worker DO adds it to each turn.
 */
```

Line 115:

```ts
// Resume replays persisted rows as block_end. Display tools then still become cards.
```

## src/lib/chat/transport-config.ts

Line 1:

```ts
/**
 * Which server the chat socket and the chat HTTP calls use (spec 1 section 11).
 * One value selects the socket transport. In phase 1 the chat HTTP calls stay on the RealDose API in both modes.
 */
```

Line 11:

```ts
/** EXPO_PUBLIC_CHAT_API_URL. Empty or unset keeps the Railway transport. */
```

Line 13:

```ts
/** The resolved EXPO_PUBLIC_API_URL. The legacy transport uses it. */
```

Line 15:

```ts
/** True only in a development build. Only a development build can use http. */
```

Line 23:

```ts
/** An invalid value makes chat unavailable. It never selects Railway. */
```

## src/lib/css-color.ts

Line 1:

```ts
/** Uniwind returns a CSS variable as a string or a number. A React Native color must be a string. */
```

## src/lib/device-store.ts

Line 5:

```ts
/** Older builds kept a copy of the profile (health data) on the phone. The server copy is now the only copy. */
```

Line 13:

```ts
/** The chat that the app opens at launch. A different account does not get it. */
```

Line 34:

```ts
/**
 * Removes the device state of a signed-in account that left.
 * Add each new per-account key here. If you do not, the key survives a sign-out.
 */
```

Line 42:

```ts
/** The app calls this at each start, with or without a session, so an old copy cannot outlive a lost session. */
```

## src/lib/mentions/draft.ts

Line 12:

```ts
/** What Send does with the draft (spec 04b R6, R7, R8, R17, R18). Length is in UTF-16 units, as String.length counts. */
```

Line 25:

```ts
/** False when the field already holds 10 mentions (spec 04b R6). */
```

Line 34:

```ts
/** The counter from 7,500 characters on, for example "7,600 / 8,000". Null below that. */
```

## src/lib/mentions/html.ts

Line 37:

```ts
/**
 * Read mention tags from the editor HTML.
 * One item per tag, in text order. The label is the text attribute without the leading @.
 */
```

Line 92:

```ts
/**
 * Build the HTML a sent bubble can give to EnrichedText.
 * Mentions are applied in list order. Each @label must stand on its own.
 */
```

## src/lib/mentions/items.ts

Line 9:

```ts
/** Keep items the history and the send frame can both trust. */
```

Line 24:

```ts
/** One item per type and id, in first-seen order. Stops at max items. */
```

Line 38:

```ts
/** Read the first mentions block with v equal to 1. */
```

## src/lib/mentions/rules.ts

Line 1:

```ts
/** Limits and copy from Spec v3. The composer reads these. It does not invent its own. */
```

## src/lib/mentions/search.ts

Line 18:

```ts
/** Search for the text after @. A newer call replaces an older one (spec 04b R4). */
```

Line 20:

```ts
/** Stop all work and report idle. */
```

## src/lib/mentions/sensitive.ts

Line 154:

```ts
/** Kinds present in the text. Mention labels are not checked. */
```

Line 171:

```ts
/** Body of the send alert. The title is SENSITIVE_ALERT_TITLE. */
```

## src/lib/preconnect-flag.ts

Line 1:

```ts
/** Preconnect is on unless the public flag is exactly `0`. */
```

## src/lib/score-scale.ts

Line 1:

```ts
/** A v3 rubric score is out of 10. Every other rubric is out of 5. */
```

Line 12:

```ts
/**
 * Color band from the score as a fraction of its scale. Same bands as RealDose.
 * The theme classes score-<tone> and score-<tone>-ink hold the colors (spec 04c R8).
 */
```

## src/lib/secure-store-adapter.ts

Line 4:

```ts
/** Keychain items are about 2 KB. Supabase sessions are larger, so values are split. */
```

Line 26:

```ts
// Private mode and quota failures leave the session in memory for this tab.
```

Line 34:

```ts
// Already gone.
```

Line 108:

```ts
// The unchunked key is absent when the previous value was already split.
```

Line 130:

```ts
// The unchunked key is absent when the value was stored in parts.
```

Line 147:

```ts
// Ignore quota and availability failures.
```

Line 155:

```ts
// Already gone.
```

## src/lib/trace-flag.ts

Line 1:

```ts
/** Reasoning bubbles stay hidden unless this public flag is exactly `1`. */
```

## src/opus-code-review-attack.test.ts

Line 1:

```ts
// Adversarial scenarios from internal/opus-code-review.md (subagent bc-d817d896-36f2-5589-b9a2-7e4d78010286).
```

Line 2:

```ts
// Ran against kyaloon-ios-chat@d30d5d6 via absolute imports: A1, A2, C, D, E fail; the positive case passes.
```

Line 3:

```ts
// Drop into src/ as-is; imports are relative to src/.
```

Line 140:

```ts
// Needs preconnect(lastSeq) to pass the first half.
```

## src/raw.d.ts

Line 1:

```ts
// Vitest (Vite) loads a file as text when the import path ends in ?raw.
```

## src/sign-out.test.ts

Line 10:

```ts
// The Keychain is the only native part. A map takes its place.
```

Line 19:

```ts
/** The raw Keychain value that older builds wrote under `kyaloon_user_profile`. */
```

## src/theme-palette.test.ts

Line 12:

```ts
/** Spec 04c, table 5.1: HeroUI variable and Kyaloon value (light theme). */
```

Line 37:

```ts
/** Kyaloon colors that HeroUI Native does not define (spec 04c R8, spec 04b R3). */
```

Line 65:

```ts
// Spec 04c AC4: a phone in dark mode still shows the light Kyaloon colors.
```

## src/ui-guard.test.ts

Line 17:

```ts
/**
 * Spec 04c R11 and R12: these files use kit components and theme classes only.
 * styles = how many style={{ … }} blocks the file may keep. Each one holds a safe-area inset or flex: 1,
 * or styles an enriched-html view, which takes no className. Colors in a style come from CSS variables.
 */
```

Line 46:

```ts
// Spec 04c R18: gesture-handler 3 has no TextInput, so this component fails when it renders.
```

## vitest.config.mts

Line 7:

```ts
// Load global.css as text for the palette test. Vitest returns other CSS files empty.
```
