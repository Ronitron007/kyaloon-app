# Removed code comments, 2026-10-13

This file keeps the code comments that came to `main` after the comment ban started (PRs #17 and #22).
The comment linter (`scripts/comment-lint`) found them at commit `f5136ae`, when `main` merged into this branch.
The same data is in `2026-10-13-removed-comments.json`.

- Comments: 109 (22 TypeScript, 87 Swift)
- Files: 20
- Not removed: the contracts mirror (`src/agent/contracts/`), the generated `src/uniwind-types.d.ts` and `RuntimeSource.generated.swift`, the third-party code in `src/agent/runtime/vendor/` and `tests/runtime/pages/vendor/`, the `/// <reference` directive and the `// swift-tools-version:` line.

## app/(dev)/browser-lab.tsx

Line 1:

```ts
// Node 12 developer screen (spec section 12). Development builds only.
```

Line 2:

```ts
// Open it with: xcrun simctl openurl kyaloon-agent-browser kyaloon://browser-lab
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

Line 9:

```ts
/** A well-formed hash. The native layer does not check it in phase A. */
```

Line 14:

```ts
/** A task id in the node 06 format: `task_`, one of 0-7, then 25 Crockford base32 characters. */
```

Line 22:

```ts
/** One lab task for an https page, or null for any other URL. */
```

Line 154:

```ts
/** The actions text box of the lab screen: a JSON array of 1 to 4 actions, checked as one StepRequest. */
```

## src/agent/runtime/act/index.ts

Line 46:

```ts
/** The rect of the target where it is now. It never scrolls: Swift draws the box after an ok act, where act left the element. */
```

## src/agent/runtime/act/keys.ts

Line 8:

```ts
/** `press` runs the default action of the key. A key that scrolls says whether anything moved. */
```

## src/agent/runtime/act/scroll.ts

Line 60:

```ts
/** Scrolls by `screens` × 90 % of the viewport. True when something moved. */
```

Line 66:

```ts
/** Scrolls to the top (`up`) or the bottom (`down`). True when something moved. */
```

Line 71:

```ts
/**
 * Moves the page, or the inner scroll box in view when the page is locked or already at its edge. A shop locks the
 * page with `overflow: hidden` while a sheet or a drawer is open, and a script can still move such a page, but the
 * user sees no change, so a locked page never counts as a move.
 */
```

Line 91:

```ts
// The viewport takes the overflow of the root element, or of the body when the root element shows its overflow.
```

Line 96:

```ts
/**
 * The inner scroll box that a thumb would move: the nearest one around the center of the viewport, else the one that
 * covers the most of the viewport. Only a box that can still move in the direction counts.
 */
```

## src/agent/runtime/act/wait.ts

Line 44:

```ts
/** A `ref_gone` with a ref that this document never gave (another document, or no such number) does not run (spec 5.1). */
```

## src/agent/runtime/blocks.ts

Line 10:

```ts
/** Every read and every text match goes through this walker. A field gives no block, so a value never reaches the model as page text and a guess never matches one. */
```

## src/agent/runtime/reader/items.ts

Line 165:

```ts
// A secret select sends no options: the selected flag would show the choice.
```

## src/agent/runtime/refs.ts

Line 40:

```ts
/** True when this document gave the ref, even when its element is gone. */
```

## tests/runtime/act.spec.ts

Line 367:

```ts
// Ref 12 has no document base, 200001 belongs to document 2, and 300001 is the first ref of this document before any read gives it.
```

## tests/runtime/secrets.spec.ts

Line 219:

```ts
// Word bounds: a short value such as 07 also occurs inside a ref number.
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/ContractTypes.swift

Line 3:

```swift
// Codable mirrors of the node 06 native types (agent-contracts@1, release 4, e13c35c, section 12).
```

Line 4:

```swift
// Swift names are camelCase. ContractCoding converts them to the snake_case JSON keys.
```

Line 5:

```swift
// The decoder ignores keys that phase A does not read.
```

Line 230:

```swift
/// The target fields that native code checks. TaskSpec keys are camelCase in the contract.
```

Line 271:

```swift
/// The errors that reject a whole call. Node 21 maps them (spec section 3).
```

Line 293:

```swift
/// Decodes one request. Any failure is `invalid_call`.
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

Line 45:

```swift
/// User mode: no page data leaves the phone (D51).
```

Line 58:

```swift
/// The host and the raw path of an HTTPS page, or nil when the contract cannot carry it.
```

Line 70:

```swift
/// Two or more DNS labels of lowercase ASCII, and a top label that is not all digits.
```

Line 82:

```swift
/// The contract path characters, and every `%` followed by two hex digits.
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/PageString.swift

Line 3:

```swift
/// Page text rules of observation format 2 (node 06 `sanitizePageText` and `quote`).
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

## modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/Ports.swift

Line 4:

```swift
/// Agent mode or user mode (spec section 10).
```

Line 10:

```swift
/// The current mode. The first user touch sets `.user`. Only Resume sets `.agent` again.
```

Line 58:

```swift
/// The web content process of the tab died before the navigation ended (spec section 11).
```

Line 62:

```swift
/// The native browser that the step runner drives. Node 12 implements it with WKWebView.
```

Line 63:

```swift
/// The runner calls it on its own queue, never on the main thread.
```

Line 68:

```swift
/// The URL of the back item of the active tab, or nil when there is no history.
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

Line 96:

```swift
// MARK: Task
```

Line 98:

```swift
/// Installs the task scope. It does not navigate. A second call replaces the task.
```

Line 109:

```swift
// MARK: Calls
```

Line 117:

```swift
/// Code-only load of a pinned target URL (node 06 section 12.1).
```

Line 210:

```swift
// MARK: Actions
```

Line 316:

```swift
// The box follows an ok action, so it lands where act left the element. A refused action gets no box.
```

Line 424:

```swift
/// Contract I04: each result carries the ref of its action, and the target_id of a navigate
```

Line 425:

```swift
/// action, for every status. The check of a result against its call needs both.
```

Line 439:

```swift
// The navigation may or may not have reached the server, so the outcome is unknown.
```

Line 444:

```swift
// MARK: State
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

Line 29:

```swift
/// Called on the main thread when the active tab changes.
```

Line 31:

```swift
/// Called on the main thread after a web content process dies. The Bool says if the driver reloaded the page.
```

Line 34:

```swift
/// The number of pending navigations. Main thread only. The tests use it.
```

Line 37:

```swift
/// Call on the main thread.
```

Line 48:

```swift
/// The web view of the active tab. Main thread only.
```

Line 51:

```swift
// MARK: PageDriver
```

Line 144:

```swift
// MARK: WKNavigationDelegate
```

Line 173:

```swift
/// Spec section 11 and owner decision of 2026-10-05: the web content process died.
```

Line 174:

```swift
/// End every pending navigation of this web view, and reload the last committed GET page
```

Line 175:

```swift
/// only when `TabRecovery.mayReload` allows it for that page and for the page on screen.
```

Line 176:

```swift
/// Never reload a checkout, payment or cart-add page.
```

Line 192:

```swift
/// Phase A: `NavigationRule` decides. Phase C adds the full navigation policy.
```

Line 193:

```swift
/// The method of each main-frame navigation is kept, so a POST page is never reloaded.
```

Line 203:

```swift
// MARK: Private
```

Line 214:

```swift
/// Starts a navigation on the main thread and waits for its finish or failure.
```

Line 215:

```swift
///
```

Line 216:

```swift
/// `settlesAt`: WebKit sends no `didFinish` for a back navigation to an entry that
```

Line 217:

```swift
/// `history.pushState` made (a single-page site). So the wait also ends when the web view
```

Line 218:

```swift
/// shows that URL and does not load. Both properties are public and observable.
```

Line 260:

```swift
/// The observations of one wait. Main thread only.
```

## modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/WebKitRuntime.swift

Line 101:

```swift
// The Objective-C forms (`__evaluateJavaScript`, `__callAsyncJavaScript`) do not link libswiftWebKit.dylib.
```

Line 102:

```swift
// A build for iOS 17 links the Swift forms to that library, and the iOS 18.5 simulator does not have it.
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
// Release 4 has 14 valid native request fixtures and 53 valid Action fixtures.
```

## modules/agent-browser/ios/Core/Tests/AgentBrowserWebKitTests/AgentBrowserWebKitTests.swift

Line 61:

```swift
// UIKit ignores a state change outside a real touch event, so the state stays `.possible`
```

Line 62:

```swift
// here. The test checks the settings that let every touch through to the page instead.
```

Line 94:

```swift
// Process death. The tests call the public delegate method directly, the same call that
```

Line 95:

```swift
// WebKit makes. `shop.example` never resolves, so a reload sends no request to a real merchant.
```

Line 118:

```swift
// Terminate as soon as the navigation is pending, before the network can fail it.
```

Line 133:

```swift
// Final review fixes.
```
