# Node 12 Phase A: Agent Browser Core Implementation Plan

> **Superseded (2026-10-05).** Do not run this plan. Use `docs/superpowers/plans/2026-10-05-node-12-phase-a-agent-browser-v2.md`. The v2 plan keeps every part of this plan that still holds and adds the owner decisions of 2026-10-05.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the phase A agent browser: a plain Swift step runner with deadlines and gates, a WKWebView driver, the Expo adapter, a typed TypeScript client, and a developer screen that drives a real merchant page.

**Architecture:** A Swift package `AgentBrowserCore` holds two parts. `AgentBrowserLogic` is plain Swift with no UIKit or WebKit. It holds the contract types, the observation builder, the policy gate, the step runner and the JSON bridge, and it runs on macOS with `swift run logic-checks`. `AgentBrowserWebKit` holds the WKWebView driver and the touch takeover, and it needs Xcode. The Expo module compiles both parts into one pod. The app talks to it through `src/agent/browser/agentBrowser.ts`, which checks every request and reply with the node 06 schemas.

**Tech Stack:** Swift 6 compiler in Swift 5 language mode, WebKit, Expo Modules API (SDK 58), React Native 0.88, TypeScript strict, vitest, zod via the node 06 mirror.

**Spec:** `docs/superpowers/specs/2026-10-05-node-12-agent-browser-design.md` (branch `abhay/node-12-agent-browser-spec`). Notion: "Spec v1 · 12 Agent browser · 2026-10-05". Parity plan: Notion "Browser parity plan (Minis) · 12 · 2026-10-05".

## Scope of this plan

This plan is spec phase A (spec section 17). Phases B to E get their own plans. Phase A ends with:

- The step runner of spec section 4.1, with user mode, takeover, cancel, busy, deadlines and the stop rule.
- The contract v1 native actions: `navigate`, `go_back`, `switch_tab`. Every page action (`click`, `input_text` and the rest) returns `not_run` with reason `not_sent` and detail `runtime_unavailable` until node 13 lands in phase B.
- A minimal v1 observation: the page line, `[content] unavailable reason=loading`, and empty signals.
- The WKWebView driver, the first-touch takeover, the Expo adapter and the developer screen.

Changes from the spec in this phase (recorded here and in the spec):

- `go_forward`, `reload`, `new_tab`, `close_tab`, `list_tabs` move to the plan that lands contract release 4. Every phase A reply then passes `agent-contracts@1` as it is.
- A whole-step rejection is an error envelope (`invalid_call`, `no_running_task`, `busy`, `no_view`), not an `ActionResult` reason. The spec now says this (commit `ab74662`).
- `loadUrl` also refuses a checkout route, so the lab screen cannot open Blinkit `/checkout` by URL.
- The CI check for private symbols in the built framework (spec section 16) moves to the phase E plan, with the rest of the release checks. The public-API rule in the Global Constraints still applies to every task here.

## Global Constraints

- iOS 17.0 minimum. Expo SDK 58. React Native 0.88. CNG: never edit `ios/`. Change native settings only in `app.json` or a config plugin.
- Public APIs only. No private UIKit, IOKit or WebKit symbol, and no private navigation policy value (App Review guideline 2.5.1).
- Every wait uses a GCD timer through `Deadline`. Never use `Task.sleep` for a deadline.
- Raw cookie values, session storage and screenshot bytes never cross into JavaScript.
- Every adapter method returns one JSON envelope: `{"ok":true,"value":...}` or `{"ok":false,"error":"<code>"}`. Codes: `invalid_call`, `no_running_task`, `busy`, `no_view`.
- The node 06 contract `agent-contracts@1` (release `4a67737`) is the source of truth. Never edit `src/agent/contracts/`. Import it only through `src/agent/agent-contracts.ts`.
- TypeScript strict mode. No `any`, no `as` casts to silence a type, no `@ts-ignore`. Run `npm run typecheck && npm test` before each commit.
- Swift: tools version 6.0, language mode 5, `swift run logic-checks` must pass before each commit that touches `modules/agent-browser/ios/Core`.
- HeroUI Native is the only UI kit.
- Write comments and docs in ASD-STE100 Simplified Technical English.
- Branch: `abhay/node-12-agent-browser`. The repo `CLAUDE.md` asks for the `rohan/` prefix. The other node branches use `abhay/`. Ask the owner if this matters before you push.

## Review Focus

1. A navigation that never finishes or fails (a page that stalls, an address that never answers). Expected: the call returns by its deadline with `timedOut` or `failed`, and the step reports `ok` with detail `load_incomplete`. Test: Task 9 `testALoadThatCannotFinishReturnsByTheDeadline`.
2. A future caller runs the step runner on the main thread. Expected: the driver fails at once and the app does not freeze. Test: Task 9 `testACallOnTheMainThreadFailsAtOnce`.
3. The browser view mounts twice (Fast Refresh, a screen that remounts). Expected: one controller for each data store, logins kept, and the web view moves to the new container. Test: Task 9 `testOneControllerForEachDataStoreAndAttachMovesTheBrowser`.
4. A request from a newer contract with extra fields. Expected: native code ignores unknown keys and runs the known action. Test: Task 2 check "unknown fields from a newer contract are ignored".
5. A user touch while a `navigate` loads. Expected: the load finishes and reports `ok`, and the page in the reply is withheld. Test: Task 5 check "a touch during a load withholds the page".

---

### Task 0: Branch and baseline

No code. This task makes the branch and proves that the starting point is green. Xcode can install at the same time. Tasks 1 to 8 need no Xcode.

**Files:** none.

- [ ] **Step 1: Make the worktree from the node 06 mirror branch**

```bash
cd ~/Documents/Projects/kyaloon-app
git worktree add -b abhay/node-12-agent-browser .worktrees/abhay/node-12-agent-browser abhay/node-06-agent-contracts-mirror
cd .worktrees/abhay/node-12-agent-browser
git merge --no-edit abhay/node-12-agent-browser-spec
```

Expected: the merge adds the spec and this plan under `docs/superpowers/`.

- [ ] **Step 2: Install the packages**

```bash
npm ci
grep -c '"node_modules/@rolldown/binding-' package-lock.json
```

Expected: `npm ci` ends with no error. The grep prints `15`.

- [ ] **Step 3: Run the baseline**

```bash
npm run typecheck && npm test
swift --version
```

Expected: typecheck passes, every vitest file passes (the node 06 mirror tests included), and Swift prints version 6.x.

---

### Task 1: Swift package, check runner and Deadline

XCTest needs Xcode, so the plain Swift logic uses a small check program. `swift run logic-checks` exits with code 1 when a check fails.

**Files:**
- Create: `modules/agent-browser/ios/Core/Package.swift`
- Create: `modules/agent-browser/ios/Core/.gitignore`
- Create: `modules/agent-browser/ios/Core/Sources/logic-checks/Checker.swift`
- Create: `modules/agent-browser/ios/Core/Sources/logic-checks/main.swift`
- Create: `modules/agent-browser/ios/Core/Sources/logic-checks/DeadlineChecks.swift`
- Create: `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/Deadline.swift`
- Create: `.github/workflows/agent-browser.yml`

**Interfaces:**
- Produces: `Checker` with `check(_:_:_:)` and `equal(_:_:_:)`. `enum DeadlineOutcome<Value> { case value(Value); case timedOut }`. `Deadline.wait<Value>(milliseconds: Int, work: (@escaping (Value) -> Void) -> Void) -> DeadlineOutcome<Value>`.

- [ ] **Step 1: Write the package, the runner and the failing checks**

`modules/agent-browser/ios/Core/Package.swift`:

```swift
// swift-tools-version: 6.0
// The plain Swift core of the agent browser (node 12).
// AgentBrowserLogic has no UIKit or WebKit import, so it builds and runs on macOS
// with the command line tools: `swift run logic-checks`.
import PackageDescription

let package = Package(
  name: "AgentBrowserCore",
  platforms: [.macOS(.v14), .iOS(.v17)],
  products: [
    .library(name: "AgentBrowserLogic", targets: ["AgentBrowserLogic"]),
  ],
  targets: [
    .target(name: "AgentBrowserLogic"),
    .executableTarget(name: "logic-checks", dependencies: ["AgentBrowserLogic"]),
  ],
  swiftLanguageModes: [.v5]
)
```

`modules/agent-browser/ios/Core/.gitignore`:

```
.build/
```

`modules/agent-browser/ios/Core/Sources/logic-checks/Checker.swift`:

```swift
import Foundation

/// A small check runner. XCTest needs Xcode, so the logic checks run as a plain program.
final class Checker {
  private(set) var failures = 0
  private(set) var passes = 0

  func check(_ name: String, _ condition: Bool, _ detail: @autoclosure () -> String = "") {
    if condition {
      passes += 1
      print("PASS \(name)")
    } else {
      failures += 1
      let extra = detail()
      print("FAIL \(name)\(extra.isEmpty ? "" : "\n     \(extra)")")
    }
  }

  func equal<T: Equatable>(_ name: String, _ actual: T, _ expected: T) {
    check(name, actual == expected, "expected: \(expected)\n     actual:   \(actual)")
  }
}
```

`modules/agent-browser/ios/Core/Sources/logic-checks/main.swift`:

```swift
import Foundation

// Run: `swift run logic-checks` in modules/agent-browser/ios/Core.
// Add `--write-golden` to write the golden replies in modules/agent-browser/golden/ again.
let checker = Checker()
deadlineChecks(checker)
print("\(checker.passes) passed, \(checker.failures) failed")
exit(checker.failures == 0 ? 0 : 1)
```

`modules/agent-browser/ios/Core/Sources/logic-checks/DeadlineChecks.swift`:

```swift
import Dispatch
import Foundation
import AgentBrowserLogic

func deadlineChecks(_ c: Checker) {
  let fast: DeadlineOutcome<Int> = Deadline.wait(milliseconds: 1_000) { finish in finish(7) }
  if case .value(let value) = fast { c.equal("deadline: work that finishes returns its value", value, 7) } else {
    c.check("deadline: work that finishes returns its value", false, "timed out")
  }

  let start = Date()
  let hung: DeadlineOutcome<Int> = Deadline.wait(milliseconds: 150) { _ in }
  let elapsed = Date().timeIntervalSince(start)
  if case .timedOut = hung { c.check("deadline: work that never finishes times out", true) } else {
    c.check("deadline: work that never finishes times out", false)
  }
  c.check("deadline: the timeout comes near 150 ms", elapsed >= 0.14 && elapsed < 0.6, "elapsed \(elapsed) s")

  let late: DeadlineOutcome<Int> = Deadline.wait(milliseconds: 50) { finish in
    DispatchQueue.global().asyncAfter(deadline: .now() + .milliseconds(200)) { finish(1) }
  }
  if case .timedOut = late { c.check("deadline: a late completion loses to the timer", true) } else {
    c.check("deadline: a late completion loses to the timer", false)
  }
  Thread.sleep(forTimeInterval: 0.3)
  c.check("deadline: a late completion after the timeout does not crash", true)

  let twice: DeadlineOutcome<Int> = Deadline.wait(milliseconds: 1_000) { finish in
    finish(1)
    finish(2)
  }
  if case .value(let value) = twice { c.equal("deadline: the first completion wins", value, 1) } else {
    c.check("deadline: the first completion wins", false)
  }
}
```

- [ ] **Step 2: Run the checks to see them fail**

Run: `cd modules/agent-browser/ios/Core && swift run logic-checks`
Expected: FAIL. The build stops with "cannot find 'Deadline' in scope".

- [ ] **Step 3: Write Deadline**

`modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/Deadline.swift`:

```swift
import Dispatch
import Foundation

/// The result of a wait that has a deadline.
public enum DeadlineOutcome<Value> {
  case value(Value)
  case timedOut
}

/// Races a piece of work against a GCD wall-clock timer.
///
/// Spec rule 1.4.3: never use `Task.sleep` for a deadline. Minis measured a 10 s
/// `Task.sleep` at about 42 s in the background. A `DispatchSourceTimer` keeps wall-clock time.
public enum Deadline {
  /// Starts `work`, then blocks the calling thread until `work` calls its completion
  /// or `milliseconds` pass. The first of the two wins. A late completion is ignored.
  ///
  /// Never call this on the main thread when `work` needs the main thread.
  public static func wait<Value>(
    milliseconds: Int,
    work: (@escaping (Value) -> Void) -> Void
  ) -> DeadlineOutcome<Value> {
    let box = OneShot<Value>()
    let semaphore = DispatchSemaphore(value: 0)
    let timer = DispatchSource.makeTimerSource(queue: .global(qos: .userInitiated))
    timer.schedule(deadline: .now() + .milliseconds(max(0, milliseconds)))
    timer.setEventHandler {
      if box.settle(.timedOut) { semaphore.signal() }
    }
    timer.resume()
    work { value in
      if box.settle(.value(value)) { semaphore.signal() }
    }
    semaphore.wait()
    timer.cancel()
    return box.outcome ?? .timedOut
  }
}

/// Keeps the first outcome only.
final class OneShot<Value> {
  private let lock = NSLock()
  private(set) var outcome: DeadlineOutcome<Value>?

  func settle(_ candidate: DeadlineOutcome<Value>) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    guard outcome == nil else { return false }
    outcome = candidate
    return true
  }
}
```

- [ ] **Step 4: Run the checks to see them pass**

Run: `cd modules/agent-browser/ios/Core && swift run logic-checks`
Expected: PASS. The last line is `6 passed, 0 failed`.

- [ ] **Step 5: Add the CI workflow**

`.github/workflows/agent-browser.yml`:

```yaml
name: agent-browser

on:
  pull_request:
    paths:
      - 'modules/agent-browser/**'
      - '.github/workflows/agent-browser.yml'

jobs:
  logic:
    runs-on: macos-15
    steps:
      - uses: actions/checkout@v4
      - name: Swift logic checks (node 12)
        working-directory: modules/agent-browser/ios/Core
        run: swift run logic-checks
      - name: Golden files are up to date
        run: git diff --exit-code modules/agent-browser/golden
```

- [ ] **Step 6: Commit**

```bash
git add modules/agent-browser/ios/Core .github/workflows/agent-browser.yml
git commit -m "feat(agent-browser): add the Swift core package, the check runner and Deadline"
```

---

### Task 2: Contract types

**Files:**
- Create: `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/ContractTypes.swift`
- Create: `modules/agent-browser/ios/Core/Sources/logic-checks/Fixture.swift`
- Create: `modules/agent-browser/ios/Core/Sources/logic-checks/ContractChecks.swift`
- Modify: `modules/agent-browser/ios/Core/Sources/logic-checks/main.swift` (add one line)

**Interfaces:**
- Consumes: `Checker` (Task 1).
- Produces: `ActionStatus`, `ActionPayload`, `ExpectPayload`, `ActionResult`, `TabInfo`, `Signals`, `ObservationMeta`, `PageSnapshot`, `StepTimings`, `StepReply`, `StepRequest`, `ObserveRequest`, `LoadUrlRequest`, `LoadUrlReply`, `CancelRequest`, `CancelReply`, `ClearTaskRequest`, `ClearTaskReply`, `ConfigureTaskReply`, `ContractRef`, `TargetInfo`, `TaskSpecInfo`, `NativeTaskContext`, `enum BrowserError: String, Error { invalidCall, noRunningTask, busy, noView }`, `ContractCoding.decode(_:from:) throws -> T`, `ContractCoding.encode(_:) -> String` (sorted keys, snake_case). Check helpers: `natContextJSON`, `Fixture.taskId`, `Fixture.targetURL`, `Fixture.context(scopeHosts:)`, `Fixture.request(_:toolUseId:deadlineMs:)`, `rejection(_:) -> BrowserError?`.

- [ ] **Step 1: Write the fixture and the failing checks**

`modules/agent-browser/ios/Core/Sources/logic-checks/Fixture.swift`:

```swift
import Foundation
import AgentBrowserLogic

/// The node 06 fixture `nat-context` (examples/native.json), as the Worker sends it.
let natContextJSON = #"""
{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F","contracts":{"name":"agent-contracts","major":1,"hash":"sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"},"executor_id":"7c9e6679-7425-40de-944b-e07fc1f90ae7","spec":{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F","created_at":"2026-10-04T08:05:00Z","identity":{"brand":"Example","name":"Example Whey 2 lb","form":"powder","strengthPerServing":24,"strengthUnit":"g","packQuantity":907,"packUnit":"g","asin":"B0EXAMPLE1"},"targets":[{"targetId":"t1","marketplace":"example","domain":"shop.example","url":"https://shop.example/p/whey","entry":"pdp","expectedPriceInr":2499,"priceSource":"live","observedAt":"2026-10-04T08:00:00Z","packMatch":"same_pack","availability":"in_stock","affiliateDecorated":false,"policyMode":"agent","scopeHosts":["shop.example","checkout.example"]}],"caps":{"quantity":1,"max_unit_price_inr":2873.85,"max_total_inr":5000,"max_steps":40,"max_active_minutes":15,"max_cost_usd":0.6}},"settings":{"max_total_inr":3000,"auto_pick_address":false,"auto_apply_coupon":false}}
"""#

enum Fixture {
  static let taskId = "task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F"
  static let targetURL = "https://blinkit.com/prn/whey/prid/1"

  static func context(scopeHosts: [String] = ["blinkit.com"]) -> NativeTaskContext {
    NativeTaskContext(
      taskId: taskId,
      contracts: ContractRef(name: "agent-contracts", major: 1, hash: "sha256:" + String(repeating: "d", count: 64)),
      executorId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
      spec: TaskSpecInfo(taskId: taskId, targets: [
        TargetInfo(targetId: "t1", domain: "blinkit.com", url: targetURL, scopeHosts: scopeHosts, policyMode: "agent"),
        TargetInfo(targetId: "t2", domain: "blinkit.com", url: "https://blinkit.com/checkout", scopeHosts: scopeHosts, policyMode: "agent"),
      ])
    )
  }

  static func request(_ actions: [ActionPayload], toolUseId: String = "tu_1", deadlineMs: Int = 30_000) -> StepRequest {
    StepRequest(taskId: taskId, toolUseId: toolUseId, actions: actions, deadlineMs: deadlineMs)
  }
}
```

`modules/agent-browser/ios/Core/Sources/logic-checks/ContractChecks.swift`:

```swift
import Foundation
import AgentBrowserLogic

func contractChecks(_ c: Checker) {
  let context = try? ContractCoding.decode(NativeTaskContext.self, from: natContextJSON)
  c.equal("contract: nat-context decodes task_id", context?.taskId, "task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F")
  c.equal("contract: nat-context decodes camelCase target fields", context?.spec.targets.first?.scopeHosts, ["shop.example", "checkout.example"])
  c.equal("contract: nat-context decodes executor_id", context?.executorId, "7c9e6679-7425-40de-944b-e07fc1f90ae7")
  c.equal("contract: bad JSON is invalid_call", rejection { try ContractCoding.decode(StepRequest.self, from: "{nope") }, .invalidCall)
  c.equal("contract: a missing field is invalid_call", rejection { try ContractCoding.decode(StepRequest.self, from: #"{"task_id":"x"}"#) }, .invalidCall)

  let newer = try? ContractCoding.decode(StepRequest.self, from: #"{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F","tool_use_id":"tu_1","actions":[{"type":"click","ref":3,"future_field":true}],"deadline_ms":30000,"future_top":{"a":1}}"#)
  c.equal("contract: unknown fields from a newer contract are ignored", newer?.actions.first?.ref, 3)

  var result = ActionResult(index: 0, type: "navigate", status: .notRun, reason: "after_failure")
  result.targetId = "t1"
  c.equal("contract: a result encodes snake_case and omits empty fields",
          ContractCoding.encode(result), #"{"index":0,"reason":"after_failure","status":"not_run","target_id":"t1","type":"navigate"}"#)

  let request = try? ContractCoding.decode(StepRequest.self, from: #"{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F","tool_use_id":"tu_1","actions":[{"type":"wait_for","text_visible":"OTP","timeout_ms":3000},{"type":"click","ref":7,"expect":{"kind":"url_contains","value":"/cart"}}],"deadline_ms":30000}"#)
  c.equal("contract: snake_case action fields decode", request?.actions.first?.textVisible, "OTP")
  c.equal("contract: an expect decodes", request?.actions.last?.expect?.value, "/cart")
  c.equal("contract: a page action encodes back to snake_case",
          request.map { ContractCoding.encode($0.actions[0]) }, #"{"text_visible":"OTP","timeout_ms":3000,"type":"wait_for"}"#)
}

func rejection<T>(_ body: () throws -> T) -> BrowserError? {
  do {
    _ = try body()
    return nil
  } catch {
    return error as? BrowserError
  }
}
```

In `modules/agent-browser/ios/Core/Sources/logic-checks/main.swift`, add this line after `deadlineChecks(checker)`:

```swift
contractChecks(checker)
```

- [ ] **Step 2: Run the checks to see them fail**

Run: `cd modules/agent-browser/ios/Core && swift run logic-checks`
Expected: FAIL. The build stops with a "cannot find ... in scope" error for a contract type, for example `NativeTaskContext`.

- [ ] **Step 3: Write the contract types**

`modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/ContractTypes.swift`:

```swift
import Foundation

// Codable mirrors of the node 06 native types (agent-contracts@1, release 4a67737, section 12).
// Swift names are camelCase. ContractCoding converts them to the snake_case JSON keys.
// The decoder ignores keys that phase A does not read.

public enum ActionStatus: String, Codable, Equatable {
  case ok
  case noEffect = "no_effect"
  case refusedUserControl = "refused_user_control"
  case notRun = "not_run"
  case commitBlocked = "commit_blocked"
  case scopeBlocked = "scope_blocked"
  case timeout
  case outcomeUnknown = "outcome_unknown"
  case aborted
}

/// One model action as JSON fields. Page actions keep every field, so node 13 can run them later.
public struct ActionPayload: Codable, Equatable {
  public var type: String
  public var targetId: String?
  public var url: String?
  public var index: Int?
  public var ref: Int?
  public var text: String?
  public var optionText: String?
  public var direction: String?
  public var screens: Double?
  public var textVisible: String?
  public var urlContains: String?
  public var refGone: Int?
  public var timeoutMs: Int?
  public var query: String?
  public var accept: Bool?
  public var expect: ExpectPayload?

  public init(type: String, targetId: String? = nil, url: String? = nil, index: Int? = nil, ref: Int? = nil) {
    self.type = type
    self.targetId = targetId
    self.url = url
    self.index = index
    self.ref = ref
  }
}

public struct ExpectPayload: Codable, Equatable {
  public var kind: String
  public var value: String?
  public var ref: Int?
  public var text: String?
  public var delta: Int?
}

public struct ActionResult: Codable, Equatable {
  public var index: Int
  public var type: String
  public var ref: Int?
  public var targetId: String?
  public var status: ActionStatus
  public var reason: String?
  public var refHint: Int?
  public var detail: String?
  public var ms: Int?

  public init(index: Int, type: String, status: ActionStatus, reason: String? = nil, detail: String? = nil) {
    self.index = index
    self.type = type
    self.status = status
    self.reason = reason
    self.detail = detail
  }
}

public struct TabInfo: Codable, Equatable {
  public var index: Int
  public var count: Int
}

/// Phase A sends no signals. Node 13 fills this type later.
public struct Signals: Codable, Equatable {
  public init() {}
}

public struct ObservationMeta: Codable, Equatable {
  public var format: Int = 1
  public var truncated: Bool = false
  public var omittedItems: Int = 0
  public var fallback: String?
}

public struct PageSnapshot: Codable, Equatable {
  public var observation: String
  public var stage: String
  public var url: String
  public var tab: TabInfo
  public var signals: Signals
  public var observationMeta: ObservationMeta
  public var withheld: String?
}

public struct StepTimings: Codable, Equatable {
  public var actMs: Int
  public var settleMs: Int
  public var observeMs: Int
  public var bridgeMs: Int?
}

public struct StepReply: Codable, Equatable {
  public var results: [ActionResult]
  public var page: PageSnapshot
  public var timings: StepTimings
  public var takeoverMs: Int?
  public var screenshotId: String?
}

public struct StepRequest: Codable, Equatable {
  public var taskId: String
  public var toolUseId: String
  public var actions: [ActionPayload]
  public var deadlineMs: Int

  public init(taskId: String, toolUseId: String, actions: [ActionPayload], deadlineMs: Int) {
    self.taskId = taskId
    self.toolUseId = toolUseId
    self.actions = actions
    self.deadlineMs = deadlineMs
  }
}

public struct ObserveRequest: Codable, Equatable {
  public var taskId: String
  public var maxChars: Int
  public var deadlineMs: Int

  public init(taskId: String, maxChars: Int, deadlineMs: Int) {
    self.taskId = taskId
    self.maxChars = maxChars
    self.deadlineMs = deadlineMs
  }
}

public struct LoadUrlRequest: Codable, Equatable {
  public var taskId: String
  public var requestId: String
  public var url: String
  public var deadlineMs: Int

  public init(taskId: String, requestId: String, url: String, deadlineMs: Int) {
    self.taskId = taskId
    self.requestId = requestId
    self.url = url
    self.deadlineMs = deadlineMs
  }
}

public struct LoadUrlReply: Codable, Equatable {
  public var ok: Bool
  public var error: String?
  public var page: PageSnapshot
}

public struct CancelRequest: Codable, Equatable {
  public var taskId: String
  public var toolUseId: String

  public init(taskId: String, toolUseId: String) {
    self.taskId = taskId
    self.toolUseId = toolUseId
  }
}

public struct CancelReply: Codable, Equatable {
  public var state: String
}

public struct ClearTaskRequest: Codable, Equatable {
  public var taskId: String

  public init(taskId: String) {
    self.taskId = taskId
  }
}

public struct ClearTaskReply: Codable, Equatable {
  public var ok: Bool
}

public struct ConfigureTaskReply: Codable, Equatable {
  public var ok: Bool
  public var error: String?
}

public struct ContractRef: Codable, Equatable {
  public var name: String
  public var major: Int
  public var hash: String

  public init(name: String, major: Int, hash: String) {
    self.name = name
    self.major = major
    self.hash = hash
  }
}

/// The target fields that native code checks. TaskSpec keys are camelCase in the contract.
public struct TargetInfo: Codable, Equatable {
  public var targetId: String
  public var domain: String
  public var url: String
  public var scopeHosts: [String]
  public var policyMode: String

  public init(targetId: String, domain: String, url: String, scopeHosts: [String], policyMode: String) {
    self.targetId = targetId
    self.domain = domain
    self.url = url
    self.scopeHosts = scopeHosts
    self.policyMode = policyMode
  }
}

public struct TaskSpecInfo: Codable, Equatable {
  public var taskId: String
  public var targets: [TargetInfo]

  public init(taskId: String, targets: [TargetInfo]) {
    self.taskId = taskId
    self.targets = targets
  }
}

public struct NativeTaskContext: Codable, Equatable {
  public var taskId: String
  public var contracts: ContractRef
  public var executorId: String
  public var spec: TaskSpecInfo

  public init(taskId: String, contracts: ContractRef, executorId: String, spec: TaskSpecInfo) {
    self.taskId = taskId
    self.contracts = contracts
    self.executorId = executorId
    self.spec = spec
  }
}

/// The errors that reject a whole call. Node 21 maps them (spec section 3).
public enum BrowserError: String, Error, Equatable {
  case invalidCall = "invalid_call"
  case noRunningTask = "no_running_task"
  case busy
  case noView = "no_view"
}

public enum ContractCoding {
  public static func decoder() -> JSONDecoder {
    let decoder = JSONDecoder()
    decoder.keyDecodingStrategy = .convertFromSnakeCase
    return decoder
  }

  public static func encoder() -> JSONEncoder {
    let encoder = JSONEncoder()
    encoder.keyEncodingStrategy = .convertToSnakeCase
    encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
    return encoder
  }

  /// Decodes one request. Any failure is `invalid_call`.
  public static func decode<T: Decodable>(_ type: T.Type, from json: String) throws -> T {
    do {
      return try decoder().decode(type, from: Data(json.utf8))
    } catch {
      throw BrowserError.invalidCall
    }
  }

  public static func encode<T: Encodable>(_ value: T) -> String {
    guard let data = try? encoder().encode(value), let text = String(data: data, encoding: .utf8) else {
      return "null"
    }
    return text
  }
}
```

- [ ] **Step 4: Run the checks to see them pass**

Run: `cd modules/agent-browser/ios/Core && swift run logic-checks`
Expected: PASS, with 0 failed.

- [ ] **Step 5: Commit**

```bash
git add modules/agent-browser/ios/Core
git commit -m "feat(agent-browser): add the Codable mirrors of the node 06 native types"
```

---

### Task 3: Page strings and the v1 observation

**Files:**
- Create: `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/PageString.swift`
- Create: `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/ObservationBuilder.swift`
- Create: `modules/agent-browser/ios/Core/Sources/logic-checks/ObservationChecks.swift`
- Modify: `modules/agent-browser/ios/Core/Sources/logic-checks/main.swift` (add two lines)

**Interfaces:**
- Consumes: `PageSnapshot`, `TabInfo`, `Signals`, `ObservationMeta` (Task 2).
- Produces: `PageString.sanitize(_:)`, `PageString.cap(_:units:)`, `PageString.quote(_:)`, `PageString.render(_:units:)`, `PageString.labelUnits = 120`. `struct PageFacts { url: URL?, title: String, tabIndex: Int, tabCount: Int }`. `ObservationBuilder.snapshot(_:) -> PageSnapshot`, `ObservationBuilder.withheld(_:) -> PageSnapshot`, `ObservationBuilder.unavailableURL`.

- [ ] **Step 1: Write the failing checks**

`modules/agent-browser/ios/Core/Sources/logic-checks/ObservationChecks.swift`:

```swift
import Foundation
import AgentBrowserLogic

func pageStringChecks(_ c: Checker) {
  c.equal("page string: < and { become lookalikes", PageString.sanitize("a<b{c"), "a\u{2039}b\u{FF5B}c")
  c.equal("page string: quote escapes quote, backslash, newline", PageString.quote("a\"b\\c\nd"), "\"a\\\"b\\\\c\\nd\"")
  c.equal("page string: quote escapes C1 and line separators", PageString.quote("x\u{85}y\u{2028}z"), "\"x\\u0085y\\u2028z\"")
  c.equal("page string: quote keeps a slash", PageString.quote("a/b"), "\"a/b\"")
  c.equal("page string: quote escapes a control byte in lowercase hex", PageString.quote("\u{1F}"), "\"\\u001f\"")
  c.equal("page string: cap keeps 120 units", PageString.cap(String(repeating: "a", count: 130), units: 120).count, 120)
  c.equal("page string: cap never cuts a surrogate pair", PageString.cap("ab😀", units: 3), "ab")
}

func observationChecks(_ c: Checker) {
  let facts = PageFacts(url: URL(string: "https://Blinkit.com/prn/x?q=1#top"), title: "Blinkit <b>", tabIndex: 0, tabCount: 1)
  let snap = ObservationBuilder.snapshot(facts)
  c.equal("observation: the url is host and path only", snap.url, "https://blinkit.com/prn/x")
  c.equal("observation: v1 text with content unavailable", snap.observation, [
    "<<PAGE>>",
    "[page] host=\"blinkit.com\" path=\"/prn/x\" stage=unknown tab=0 tabs=1 title=\"Blinkit \u{2039}b>\"",
    "[content] unavailable reason=loading",
    "[signals]",
    "<</PAGE>>",
  ].joined(separator: "\n"))
  c.equal("observation: the fallback matches the content block", snap.observationMeta.fallback, "loading")

  let empty = ObservationBuilder.snapshot(PageFacts(url: URL(string: "https://example.com"), title: ""))
  c.equal("observation: an empty path becomes /", empty.url, "https://example.com/")

  for raw in ["http://example.com/", "https://127.0.0.1/", "https://localhost/", "https://example.com:8443/", "about:blank"] {
    let snap = ObservationBuilder.snapshot(PageFacts(url: URL(string: raw), title: "x"))
    c.equal("observation: \(raw) uses the unavailable sentinel", snap.url, ObservationBuilder.unavailableURL)
  }
  let none = ObservationBuilder.snapshot(PageFacts(url: nil, title: "x"))
  c.check("observation: no page uses host invalid.local", none.observation.contains("host=\"invalid.local\" path=\"/unavailable\""))

  let withheld = ObservationBuilder.withheld(facts)
  c.equal("observation: user mode sends an empty observation", withheld.observation, "")
  c.equal("observation: user mode marks the page withheld", withheld.withheld, "user_control")
  c.equal("observation: user mode hides the url", withheld.url, ObservationBuilder.unavailableURL)
  c.equal("observation: user mode has no fallback", withheld.observationMeta.fallback, nil)
}
```

In `modules/agent-browser/ios/Core/Sources/logic-checks/main.swift`, add these lines after `contractChecks(checker)`:

```swift
pageStringChecks(checker)
observationChecks(checker)
```

- [ ] **Step 2: Run the checks to see them fail**

Run: `cd modules/agent-browser/ios/Core && swift run logic-checks`
Expected: FAIL. The build stops with a "cannot find ... in scope" error for `PageString` or `PageFacts`.

- [ ] **Step 3: Write the page string rules**

`modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/PageString.swift`:

```swift
import Foundation

/// Page text rules of observation format v1 (node 06 `sanitizePageText` and `quote`).
public enum PageString {
  /// The cap of a label, such as the page title, in UTF-16 code units (`LABEL_UNITS`).
  public static let labelUnits = 120

  /// Replaces page `<` with U+2039 and page `{` with U+FF5B.
  public static func sanitize(_ raw: String) -> String {
    raw.replacingOccurrences(of: "<", with: "\u{2039}").replacingOccurrences(of: "{", with: "\u{FF5B}")
  }

  /// Keeps at most `units` UTF-16 code units. It never cuts a surrogate pair.
  public static func cap(_ value: String, units: Int) -> String {
    var used = 0
    var out = String.UnicodeScalarView()
    for scalar in value.unicodeScalars {
      let size = scalar.utf16.count
      if used + size > units { break }
      out.append(scalar)
      used += size
    }
    return String(out)
  }

  /// One JSON string literal with the same bytes as JavaScript `JSON.stringify`,
  /// plus `\u` escapes for U+007F to U+009F, U+2028 and U+2029.
  public static func quote(_ value: String) -> String {
    var out = "\""
    for scalar in value.unicodeScalars {
      switch scalar {
      case "\"": out += "\\\""
      case "\\": out += "\\\\"
      case "\n": out += "\\n"
      case "\r": out += "\\r"
      case "\t": out += "\\t"
      case "\u{08}": out += "\\b"
      case "\u{0C}": out += "\\f"
      default:
        let v = scalar.value
        if v < 0x20 || (v >= 0x7F && v <= 0x9F) || v == 0x2028 || v == 0x2029 {
          out += String(format: "\\u%04x", v)
        } else {
          out.unicodeScalars.append(scalar)
        }
      }
    }
    return out + "\""
  }

  /// A page string for the observation: sanitize, cap, quote.
  public static func render(_ raw: String, units: Int = labelUnits) -> String {
    quote(cap(sanitize(raw), units: units))
  }
}
```

- [ ] **Step 4: Write the observation builder**

`modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/ObservationBuilder.swift`:

```swift
import Foundation

/// What the native layer knows about the active tab.
public struct PageFacts: Equatable {
  public var url: URL?
  public var title: String
  public var tabIndex: Int
  public var tabCount: Int

  public init(url: URL?, title: String, tabIndex: Int = 0, tabCount: Int = 1) {
    self.url = url
    self.title = title
    self.tabIndex = tabIndex
    self.tabCount = tabCount
  }
}

/// Builds the phase A page snapshot. Node 13 replaces the content block later.
/// Until then the content is `unavailable reason=loading`, which format v1 allows.
public enum ObservationBuilder {
  public static let unavailableURL = "https://invalid.local/unavailable"

  public static func snapshot(_ facts: PageFacts) -> PageSnapshot {
    let location = snapshotLocation(facts.url) ?? (host: "invalid.local", path: "/unavailable")
    let url = "https://\(location.host)\(location.path)"
    let lines = [
      "<<PAGE>>",
      "[page] host=\(PageString.quote(location.host)) path=\(PageString.quote(location.path)) stage=unknown tab=\(facts.tabIndex) tabs=\(facts.tabCount) title=\(PageString.render(facts.title))",
      "[content] unavailable reason=loading",
      "[signals]",
      "<</PAGE>>",
    ]
    var meta = ObservationMeta()
    meta.fallback = "loading"
    return PageSnapshot(
      observation: lines.joined(separator: "\n"),
      stage: "unknown",
      url: url,
      tab: TabInfo(index: facts.tabIndex, count: facts.tabCount),
      signals: Signals(),
      observationMeta: meta,
      withheld: nil
    )
  }

  /// User mode: no page data leaves the phone (D51).
  public static func withheld(_ facts: PageFacts) -> PageSnapshot {
    PageSnapshot(
      observation: "",
      stage: "unknown",
      url: unavailableURL,
      tab: TabInfo(index: facts.tabIndex, count: facts.tabCount),
      signals: Signals(),
      observationMeta: ObservationMeta(),
      withheld: "user_control"
    )
  }

  /// The host and the raw path of an HTTPS page, or nil when the contract cannot carry it.
  static func snapshotLocation(_ url: URL?) -> (host: String, path: String)? {
    guard let url, url.scheme?.lowercased() == "https",
          let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
          components.user == nil, components.password == nil,
          components.port == nil || components.port == 443,
          let host = components.host?.lowercased(), isHostname(host) else { return nil }
    let path = components.percentEncodedPath.isEmpty ? "/" : components.percentEncodedPath
    guard isPath(path), 8 + host.count + path.count <= 2048 else { return nil }
    return (host, path)
  }

  /// Two or more DNS labels of lowercase ASCII, and a top label that is not all digits.
  static func isHostname(_ host: String) -> Bool {
    guard host.count <= 253 else { return false }
    let labels = host.split(separator: ".", omittingEmptySubsequences: false)
    guard labels.count >= 2 else { return false }
    for label in labels {
      guard (1...63).contains(label.count), label.first != "-", label.last != "-",
            label.allSatisfy({ ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "-" }) else { return false }
    }
    return !(labels.last ?? "").allSatisfy({ ("0"..."9").contains($0) })
  }

  /// The contract path characters, and every `%` followed by two hex digits.
  static func isPath(_ path: String) -> Bool {
    let allowed = Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~!$&'()*+,;=:@/%")
    let chars = Array(path)
    guard path.hasPrefix("/"), chars.allSatisfy({ allowed.contains($0) }) else { return false }
    for (i, char) in chars.enumerated() where char == "%" {
      guard i + 2 < chars.count, chars[i + 1].isHexDigit, chars[i + 2].isHexDigit else { return false }
    }
    return true
  }
}
```

- [ ] **Step 5: Run the checks to see them pass**

Run: `cd modules/agent-browser/ios/Core && swift run logic-checks`
Expected: PASS, with 0 failed.

- [ ] **Step 6: Commit**

```bash
git add modules/agent-browser/ios/Core
git commit -m "feat(agent-browser): build the v1 page observation and the page string rules"
```

---

### Task 4: Scope, site policy and the navigate gate

**Files:**
- Create: `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/PolicyGate.swift`
- Create: `modules/agent-browser/ios/Core/Sources/logic-checks/PolicyChecks.swift`
- Modify: `modules/agent-browser/ios/Core/Sources/logic-checks/main.swift` (add one line)

**Interfaces:**
- Consumes: `NativeTaskContext`, `TargetInfo`, `ActionStatus` (Task 2). `Fixture.context`, `Fixture.targetURL` (Task 2).
- Produces: `struct TaskScope { taskId, targets, hosts; init(context:); allows(host:) -> Bool }`. `SitePolicy.checkoutSegments`, `SitePolicy.isCheckoutRoute(_:) -> Bool`. `enum GateDecision { case allow; case block(status:reason:detail:) }`. `PolicyGate.checkNavigate(targetId:url:scope:) -> GateDecision`.

- [ ] **Step 1: Write the failing checks**

`modules/agent-browser/ios/Core/Sources/logic-checks/PolicyChecks.swift`:

```swift
import Foundation
import AgentBrowserLogic

func policyChecks(_ c: Checker) {
  let scope = TaskScope(context: Fixture.context())
  c.check("scope: a scope host is allowed", scope.allows(host: "blinkit.com"))
  c.check("scope: a subdomain of a scope host is allowed", scope.allows(host: "www.blinkit.com"))
  c.check("scope: a lookalike host is refused", !scope.allows(host: "evilblinkit.com"))
  c.check("scope: another site is refused", !scope.allows(host: "zeptonow.com"))

  c.equal("gate: the pinned target URL is allowed",
          PolicyGate.checkNavigate(targetId: "t1", url: Fixture.targetURL, scope: scope), .allow)
  c.equal("gate: http is an external scheme",
          PolicyGate.checkNavigate(targetId: "t1", url: "http://blinkit.com/prn/whey/prid/1", scope: scope),
          .block(status: .scopeBlocked, reason: "external_scheme", detail: "scheme"))
  c.equal("gate: a host outside the scope is blocked",
          PolicyGate.checkNavigate(targetId: "t1", url: "https://zeptonow.com/", scope: scope),
          .block(status: .scopeBlocked, reason: "host_outside_scope", detail: "host"))
  c.equal("gate: a URL that is not the target URL is refused",
          PolicyGate.checkNavigate(targetId: "t1", url: "https://blinkit.com/other", scope: scope),
          .block(status: .notRun, reason: "target_unknown", detail: "target_url_pair"))
  c.equal("gate: a checkout route is commit_blocked even for a pinned target",
          PolicyGate.checkNavigate(targetId: "t2", url: "https://blinkit.com/checkout", scope: scope),
          .block(status: .commitBlocked, reason: "cart_cta", detail: "checkout_route"))
  c.equal("gate: a missing url is an invalid action",
          PolicyGate.checkNavigate(targetId: "t1", url: nil, scope: scope),
          .block(status: .notRun, reason: "invalid_action", detail: "navigate_fields"))

  for path in ["/checkout", "/Checkout/step", "/payment", "/payments/upi", "/pay"] {
    c.check("site policy: \(path) is a checkout route", SitePolicy.isCheckoutRoute(URL(string: "https://x.example\(path)")!))
  }
  for path in ["/", "/cart", "/prn/checkout-cookies", "/paytm-offers"] {
    c.check("site policy: \(path) is not a checkout route", !SitePolicy.isCheckoutRoute(URL(string: "https://x.example\(path)")!))
  }
}
```

In `modules/agent-browser/ios/Core/Sources/logic-checks/main.swift`, add this line after `observationChecks(checker)`:

```swift
policyChecks(checker)
```

- [ ] **Step 2: Run the checks to see them fail**

Run: `cd modules/agent-browser/ios/Core && swift run logic-checks`
Expected: FAIL. The build stops with a "cannot find ... in scope" error for `TaskScope` or `PolicyGate`.

- [ ] **Step 3: Write the policy gate**

`modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/PolicyGate.swift`:

```swift
import Foundation

/// The hosts and targets of the configured task (node 06 `configureTask`).
public struct TaskScope: Equatable {
  public let taskId: String
  public let targets: [TargetInfo]
  public let hosts: Set<String>

  public init(context: NativeTaskContext) {
    taskId = context.taskId
    targets = context.spec.targets
    hosts = Set(context.spec.targets.flatMap { $0.scopeHosts.map { $0.lowercased() } })
  }

  /// A scope host, or a subdomain of one.
  public func allows(host: String) -> Bool {
    let host = host.lowercased()
    return hosts.contains { host == $0 || host.hasSuffix("." + $0) }
  }
}

/// Site rules that native code enforces, whatever the model asks.
public enum SitePolicy {
  /// Never open these routes by URL. A direct load of Blinkit `/checkout` started a payment
  /// transaction that locked the cart (probe, 2026-10-05). The agent reaches checkout only
  /// through the site's own cart button.
  public static let checkoutSegments: Set<String> = ["checkout", "payment", "payments", "pay"]

  public static func isCheckoutRoute(_ url: URL) -> Bool {
    guard let first = url.path.split(separator: "/").first else { return false }
    return checkoutSegments.contains(first.lowercased())
  }
}

public enum GateDecision: Equatable {
  case allow
  case block(status: ActionStatus, reason: String, detail: String)
}

/// The phase A policy gate. Phase C adds the order gate for clicks, the secret gate and the power rules.
public enum PolicyGate {
  /// A `navigate` must name a pinned target, use that target's URL, stay in scope,
  /// and must not be a checkout route.
  public static func checkNavigate(targetId: String?, url: String?, scope: TaskScope) -> GateDecision {
    guard let targetId, let url, let parsed = URL(string: url) else {
      return .block(status: .notRun, reason: "invalid_action", detail: "navigate_fields")
    }
    guard parsed.scheme?.lowercased() == "https" else {
      return .block(status: .scopeBlocked, reason: "external_scheme", detail: "scheme")
    }
    guard let host = parsed.host, scope.allows(host: host) else {
      return .block(status: .scopeBlocked, reason: "host_outside_scope", detail: "host")
    }
    guard scope.targets.contains(where: { $0.targetId == targetId && $0.url == url }) else {
      return .block(status: .notRun, reason: "target_unknown", detail: "target_url_pair")
    }
    if SitePolicy.isCheckoutRoute(parsed) {
      return .block(status: .commitBlocked, reason: "cart_cta", detail: "checkout_route")
    }
    return .allow
  }
}
```

- [ ] **Step 4: Run the checks to see them pass**

Run: `cd modules/agent-browser/ios/Core && swift run logic-checks`
Expected: PASS, with 0 failed.

- [ ] **Step 5: Commit**

```bash
git add modules/agent-browser/ios/Core
git commit -m "feat(agent-browser): add the task scope, the checkout route rule and the navigate gate"
```

---

### Task 5: The step runner

This task holds the order of spec section 4.1. The runner blocks its caller, so the adapter calls it on a background queue (Task 10).

**Files:**
- Create: `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/Ports.swift`
- Create: `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/StepRunner.swift`
- Create: `modules/agent-browser/ios/Core/Sources/logic-checks/Fakes.swift`
- Create: `modules/agent-browser/ios/Core/Sources/logic-checks/StepRunnerChecks.swift`
- Modify: `modules/agent-browser/ios/Core/Sources/logic-checks/main.swift` (add one line)

**Interfaces:**
- Consumes: Tasks 1 to 4.
- Produces: `enum BrowserMode: String { agent, user }`. `final class ModeState { mode; set(_:); observe(_:) }`. `protocol MonotonicClock { nowMs() -> Int }`, `SystemClock`. `enum LoadOutcome { finished, failed, timedOut, noHistory }`. `protocol PageDriver { currentPage() -> PageFacts; load(_:deadlineMs:) -> LoadOutcome; backURL() -> URL?; goBack(deadlineMs:) -> LoadOutcome; switchTab(to:) -> Bool }`. `struct RuntimeActResult`. `protocol PageRuntime { act(_:index:deadlineMs:) -> RuntimeActResult }`. `UnavailableRuntime`. `final class StepRunner { init(driver:runtime:mode:clock:); configure(_:); clear(_:); observe(_:) throws; loadUrl(_:) throws; cancel(_:); step(_:) throws; mode }`. Check helpers: `FakeClock`, `FakeDriver`, `FakeRuntime`, `Fixture.runner(driver:runtime:clock:)`.

- [ ] **Step 1: Write the fakes and the failing checks**

`modules/agent-browser/ios/Core/Sources/logic-checks/Fakes.swift`:

```swift
import Foundation
import AgentBrowserLogic

final class FakeClock: MonotonicClock {
  var now = 1_000
  var stepPerRead = 0
  func nowMs() -> Int {
    now += stepPerRead
    return now
  }
}

final class FakeDriver: PageDriver {
  var facts = PageFacts(url: URL(string: "https://blinkit.com/prn/whey/prid/1"), title: "Whey | Blinkit")
  var loadOutcome: LoadOutcome = .finished
  var backOutcome: LoadOutcome = .finished
  var back: URL? = URL(string: "https://blinkit.com/")
  var tabCount = 1
  private(set) var loads: [(url: URL, deadlineMs: Int)] = []
  private(set) var backs = 0

  func currentPage() -> PageFacts { facts }

  var onLoad: (() -> Void)?

  func load(_ url: URL, deadlineMs: Int) -> LoadOutcome {
    loads.append((url, deadlineMs))
    onLoad?()
    if loadOutcome == .finished { facts.url = url }
    return loadOutcome
  }

  func backURL() -> URL? { back }

  func goBack(deadlineMs: Int) -> LoadOutcome {
    backs += 1
    return backOutcome
  }

  func switchTab(to index: Int) -> Bool {
    guard index < tabCount else { return false }
    facts.tabIndex = index
    return true
  }
}

final class FakeRuntime: PageRuntime {
  var outcome = RuntimeActResult(status: .ok)
  var onAct: ((Int) -> Void)?
  private(set) var acted: [ActionPayload] = []

  func act(_ action: ActionPayload, index: Int, deadlineMs: Int) -> RuntimeActResult {
    acted.append(action)
    onAct?(index)
    return outcome
  }
}

extension Fixture {
  static func runner(driver: FakeDriver = FakeDriver(), runtime: PageRuntime = FakeRuntime(), clock: FakeClock = FakeClock()) -> StepRunner {
    let runner = StepRunner(driver: driver, runtime: runtime, mode: ModeState(), clock: clock)
    _ = runner.configure(context())
    return runner
  }
}
```

`modules/agent-browser/ios/Core/Sources/logic-checks/StepRunnerChecks.swift`:

```swift
import Foundation
import AgentBrowserLogic

func stepRunnerChecks(_ c: Checker) {
  let navigate = ActionPayload(type: "navigate", targetId: "t1", url: Fixture.targetURL)
  let click = ActionPayload(type: "click", ref: 3)

  // 1. Order and the stop rule.
  do {
    let runtime = FakeRuntime()
    let runner = Fixture.runner(runtime: runtime)
    let reply = try runner.step(Fixture.request([click, click, navigate]))
    c.equal("step: one result for each action", reply.results.count, 3)
    c.equal("step: actions run in order", runtime.acted.map(\.type), ["click", "click"])
    c.equal("step: the last navigate runs after two ok clicks", reply.results[2].status, .ok)
    c.equal("step: navigate echoes target_id", reply.results[2].targetId, "t1")
    c.equal("step: a click echoes its ref", reply.results[0].ref, 3)
  } catch { c.check("step: order", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.outcome = RuntimeActResult(status: .noEffect, reason: "expect_failed")
    let driver = FakeDriver()
    let runner = Fixture.runner(driver: driver, runtime: runtime)
    let reply = try runner.step(Fixture.request([click, click, navigate]))
    c.equal("step: a failed action stops the batch", runtime.acted.count, 1)
    c.equal("step: the rest is not_run after_failure",
            reply.results.dropFirst().map { "\($0.status.rawValue)/\($0.reason ?? "")" },
            ["not_run/after_failure", "not_run/after_failure"])
    c.equal("step: no load after a stop", driver.loads.count, 0)
  } catch { c.check("step: stop rule", false, "\(error)") }

  // 2. Phase A runtime.
  do {
    let runner = Fixture.runner(runtime: UnavailableRuntime())
    let reply = try runner.step(Fixture.request([click]))
    c.equal("step: without node 13 a page action is not_run not_sent",
            "\(reply.results[0].status.rawValue)/\(reply.results[0].reason ?? "")/\(reply.results[0].detail ?? "")",
            "not_run/not_sent/runtime_unavailable")
  } catch { c.check("step: unavailable runtime", false, "\(error)") }

  // 3. Navigate outcomes.
  for (outcome, expected) in [(LoadOutcome.finished, "ok//"), (.timedOut, "ok//load_incomplete"), (.failed, "no_effect/no_change/load_failed")] {
    do {
      let driver = FakeDriver()
      driver.loadOutcome = outcome
      let runner = Fixture.runner(driver: driver)
      let r = try runner.step(Fixture.request([navigate])).results[0]
      c.equal("step: navigate \(outcome)", "\(r.status.rawValue)/\(r.reason ?? "")/\(r.detail ?? "")", expected)
      c.equal("step: navigate \(outcome) waits at most 30 s", driver.loads.first?.deadlineMs, 30_000)
    } catch { c.check("step: navigate \(outcome)", false, "\(error)") }
  }

  do {
    let driver = FakeDriver()
    let runner = Fixture.runner(driver: driver)
    let r = try runner.step(Fixture.request([ActionPayload(type: "navigate", targetId: "t2", url: "https://blinkit.com/checkout")])).results[0]
    c.equal("step: navigate to checkout is commit_blocked", "\(r.status.rawValue)/\(r.reason ?? "")", "commit_blocked/cart_cta")
    c.equal("step: a blocked navigate loads nothing", driver.loads.count, 0)
  } catch { c.check("step: checkout block", false, "\(error)") }

  do {
    let driver = FakeDriver()
    driver.back = nil
    let runner = Fixture.runner(driver: driver)
    let r = try runner.step(Fixture.request([ActionPayload(type: "go_back")])).results[0]
    c.equal("step: go_back with no history", "\(r.status.rawValue)/\(r.reason ?? "")", "not_run/no_history")
    c.equal("step: go_back with no history does not navigate", driver.backs, 0)
    driver.back = URL(string: "https://zeptonow.com/")
    let out = try runner.step(Fixture.request([ActionPayload(type: "go_back")])).results[0]
    c.equal("step: go_back to another site is scope_blocked", "\(out.status.rawValue)/\(out.reason ?? "")/\(out.detail ?? "")", "scope_blocked/host_outside_scope/back_target")
    c.equal("step: a blocked go_back does not navigate", driver.backs, 0)
    driver.back = URL(string: "about:blank")
    let blank = try runner.step(Fixture.request([ActionPayload(type: "go_back")])).results[0]
    c.equal("step: go_back to about:blank is allowed", blank.status, .ok)
    let tab = try runner.step(Fixture.request([ActionPayload(type: "switch_tab", index: 2)])).results[0]
    c.equal("step: switch_tab to a missing tab", "\(tab.status.rawValue)/\(tab.reason ?? "")", "not_run/tab_missing")
  } catch { c.check("step: back and tabs", false, "\(error)") }

  // 4. User mode and takeover.
  do {
    let runtime = FakeRuntime()
    let runner = Fixture.runner(runtime: runtime)
    runner.mode.set(.user)
    let reply = try runner.step(Fixture.request([click, navigate]))
    c.equal("step: user mode refuses every action", reply.results.map(\.status), [.refusedUserControl, .refusedUserControl])
    c.equal("step: user mode runs nothing", runtime.acted.count, 0)
    c.equal("step: user mode withholds the page", reply.page.withheld, "user_control")
  } catch { c.check("step: user mode", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    let runner = Fixture.runner(runtime: runtime)
    runtime.onAct = { index in if index == 1 { runner.mode.set(.user) } }
    let reply = try runner.step(Fixture.request([click, click, click, click]))
    c.equal("step: a takeover after action 2 of 4",
            reply.results.map(\.status), [.ok, .ok, .refusedUserControl, .refusedUserControl])
    c.equal("step: a takeover withholds the page", reply.page.withheld, "user_control")
  } catch { c.check("step: takeover", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let runtime = FakeRuntime()
    let runner = Fixture.runner(driver: driver, runtime: runtime)
    driver.onLoad = { runner.mode.set(.user) }
    let reply = try runner.step(Fixture.request([click, navigate]))
    c.equal("step: a touch during a load lets the load finish", reply.results.map(\.status), [.ok, .ok])
    c.equal("step: a touch during a load withholds the page", reply.page.withheld, "user_control")
  } catch { c.check("step: touch during load", false, "\(error)") }

  // 5. Cancel.
  do {
    let runtime = FakeRuntime()
    let runner = Fixture.runner(runtime: runtime)
    var cancelState = ""
    runtime.onAct = { index in
      if index == 0 { cancelState = runner.cancel(CancelRequest(taskId: Fixture.taskId, toolUseId: "tu_1")).state }
    }
    let reply = try runner.step(Fixture.request([click, click, click]))
    c.equal("cancel: during a step it stops after the current action", cancelState, "stopping_after_current")
    c.equal("cancel: the rest is aborted user_stop", reply.results.map(\.status), [.ok, .aborted, .aborted])
    c.equal("cancel: with no step running", runner.cancel(CancelRequest(taskId: Fixture.taskId, toolUseId: "tu_1")).state, "not_running")
  } catch { c.check("cancel", false, "\(error)") }

  // 6. Busy, task and request checks.
  do {
    let runtime = FakeRuntime()
    let runner = Fixture.runner(runtime: runtime)
    var inner: Error?
    runtime.onAct = { _ in
      do { _ = try runner.step(Fixture.request([click], toolUseId: "tu_2")) } catch { inner = error }
    }
    _ = try runner.step(Fixture.request([click]))
    c.equal("step: a second step while one runs is busy", inner as? BrowserError, .busy)
  } catch { c.check("step: busy", false, "\(error)") }

  let runner = Fixture.runner()
  c.equal("step: a wrong task_id is no_running_task",
          rejection { try runner.step(StepRequest(taskId: "task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2G", toolUseId: "tu_1", actions: [click], deadlineMs: 30_000)) },
          .noRunningTask)
  c.equal("step: five actions is invalid_call", rejection { try runner.step(Fixture.request([click, click, click, click, click])) }, .invalidCall)
  c.equal("step: a 500 ms deadline is invalid_call", rejection { try runner.step(Fixture.request([click], deadlineMs: 500)) }, .invalidCall)
  _ = runner.clear(ClearTaskRequest(taskId: Fixture.taskId))
  c.equal("step: after clearTask there is no task", rejection { try runner.step(Fixture.request([click])) }, .noRunningTask)

  // 7. Deadline across actions.
  do {
    let clock = FakeClock()
    let runtime = FakeRuntime()
    let runner = Fixture.runner(runtime: runtime, clock: clock)
    runtime.onAct = { _ in clock.now += 20_000 }
    let reply = try runner.step(Fixture.request([click, click, click], deadlineMs: 30_000))
    c.equal("step: an action after the step deadline is not_run", reply.results.map(\.status), [.ok, .ok, .notRun])
    c.equal("step: its detail is step_deadline", reply.results[2].detail, "step_deadline")
    c.equal("step: act_ms adds the action times", reply.timings.actMs, 40_000)
  } catch { c.check("step: deadline", false, "\(error)") }

  // 8. loadUrl.
  do {
    let driver = FakeDriver()
    let runner = Fixture.runner(driver: driver)
    let ok = try runner.loadUrl(LoadUrlRequest(taskId: Fixture.taskId, requestId: "7c9e6679-7425-40de-944b-e07fc1f90ae7", url: Fixture.targetURL, deadlineMs: 10_000))
    c.check("loadUrl: the pinned target URL loads", ok.ok && driver.loads.count == 1)
    let other = try runner.loadUrl(LoadUrlRequest(taskId: Fixture.taskId, requestId: "7c9e6679-7425-40de-944b-e07fc1f90ae7", url: "https://blinkit.com/elsewhere", deadlineMs: 10_000))
    c.equal("loadUrl: another URL is scope_blocked", other.error, "scope_blocked")
    let checkout = try runner.loadUrl(LoadUrlRequest(taskId: Fixture.taskId, requestId: "7c9e6679-7425-40de-944b-e07fc1f90ae7", url: "https://blinkit.com/checkout", deadlineMs: 10_000))
    c.equal("loadUrl: a checkout target is refused", checkout.error, "scope_blocked")
    c.equal("loadUrl: a refused checkout loads nothing", driver.loads.count, 1)
    runner.mode.set(.user)
    let user = try runner.loadUrl(LoadUrlRequest(taskId: Fixture.taskId, requestId: "7c9e6679-7425-40de-944b-e07fc1f90ae7", url: Fixture.targetURL, deadlineMs: 10_000))
    c.equal("loadUrl: user mode is user_control", user.error, "user_control")
  } catch { c.check("loadUrl", false, "\(error)") }
}
```

In `modules/agent-browser/ios/Core/Sources/logic-checks/main.swift`, add this line after `policyChecks(checker)`:

```swift
stepRunnerChecks(checker)
```

- [ ] **Step 2: Run the checks to see them fail**

Run: `cd modules/agent-browser/ios/Core && swift run logic-checks`
Expected: FAIL. The build stops with a "cannot find ... in scope" error for a port type, for example `MonotonicClock` or `StepRunner`.

- [ ] **Step 3: Write the ports**

`modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/Ports.swift`:

```swift
import Dispatch
import Foundation

/// Agent mode or user mode (spec section 10).
public enum BrowserMode: String, Codable, Equatable {
  case agent
  case user
}

/// The current mode. The first user touch sets `.user`. Only Resume sets `.agent` again.
public final class ModeState {
  private let lock = NSLock()
  private var current: BrowserMode = .agent
  private var observers: [(BrowserMode) -> Void] = []

  public init() {}

  public var mode: BrowserMode {
    lock.lock()
    defer { lock.unlock() }
    return current
  }

  public func set(_ mode: BrowserMode) {
    lock.lock()
    let changed = current != mode
    current = mode
    let toNotify = observers
    lock.unlock()
    if changed { toNotify.forEach { $0(mode) } }
  }

  public func observe(_ observer: @escaping (BrowserMode) -> Void) {
    lock.lock()
    observers.append(observer)
    lock.unlock()
  }
}

public protocol MonotonicClock: AnyObject {
  func nowMs() -> Int
}

public final class SystemClock: MonotonicClock {
  public init() {}
  public func nowMs() -> Int { Int(DispatchTime.now().uptimeNanoseconds / 1_000_000) }
}

public enum LoadOutcome: Equatable {
  case finished
  case failed
  case timedOut
  case noHistory
}

/// The native browser that the step runner drives. Node 12 implements it with WKWebView.
/// The runner calls it on its own queue, never on the main thread.
public protocol PageDriver: AnyObject {
  func currentPage() -> PageFacts
  func load(_ url: URL, deadlineMs: Int) -> LoadOutcome
  /// The URL of the back item of the active tab, or nil when there is no history.
  func backURL() -> URL?
  func goBack(deadlineMs: Int) -> LoadOutcome
  func switchTab(to index: Int) -> Bool
}

public struct RuntimeActResult: Equatable {
  public var status: ActionStatus
  public var reason: String?
  public var detail: String?

  public init(status: ActionStatus, reason: String? = nil, detail: String? = nil) {
    self.status = status
    self.reason = reason
    self.detail = detail
  }
}

/// The page runtime (node 13). It runs page actions inside the page.
public protocol PageRuntime: AnyObject {
  func act(_ action: ActionPayload, index: Int, deadlineMs: Int) -> RuntimeActResult
}

/// Phase A has no page runtime. Every page action is `not_run` until node 13 lands.
public final class UnavailableRuntime: PageRuntime {
  public init() {}
  public func act(_ action: ActionPayload, index: Int, deadlineMs: Int) -> RuntimeActResult {
    RuntimeActResult(status: .notRun, reason: "not_sent", detail: "runtime_unavailable")
  }
}
```

- [ ] **Step 4: Write the step runner**

`modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/StepRunner.swift`:

```swift
import Dispatch
import Foundation

/// Runs native calls in the order of spec section 4.1. Each call blocks the calling thread,
/// so the adapter calls it on a background queue.
public final class StepRunner {
  public static let navigateDeadlineMs = 30_000
  public static let backDeadlineMs = 15_000
  public static let pageActionDeadlineMs = 10_000

  private let driver: PageDriver
  private let runtime: PageRuntime
  public let mode: ModeState
  private let clock: MonotonicClock

  private let lock = NSLock()
  private var scope: TaskScope?
  private var runningToolUseId: String?
  private var startedActions = 0
  private var cancelRequested = false

  public init(driver: PageDriver, runtime: PageRuntime, mode: ModeState, clock: MonotonicClock) {
    self.driver = driver
    self.runtime = runtime
    self.mode = mode
    self.clock = clock
  }

  // MARK: Task

  /// Installs the task scope. It does not navigate. A second call replaces the task.
  public func configure(_ context: NativeTaskContext) -> ConfigureTaskReply {
    locked { scope = TaskScope(context: context) }
    return ConfigureTaskReply(ok: true, error: nil)
  }

  public func clear(_ request: ClearTaskRequest) -> ClearTaskReply {
    locked { if scope?.taskId == request.taskId { scope = nil } }
    return ClearTaskReply(ok: true)
  }

  // MARK: Calls

  public func observe(_ request: ObserveRequest) throws -> PageSnapshot {
    _ = try requireTask(request.taskId)
    return page()
  }

  /// Code-only load of a pinned target URL (node 06 section 12.1).
  public func loadUrl(_ request: LoadUrlRequest) throws -> LoadUrlReply {
    let scope = try requireTask(request.taskId)
    guard (1_000...30_000).contains(request.deadlineMs) else { throw BrowserError.invalidCall }
    if mode.mode == .user {
      return LoadUrlReply(ok: false, error: "user_control", page: page())
    }
    guard let url = URL(string: request.url), scope.targets.contains(where: { $0.url == request.url }),
          let host = url.host, scope.allows(host: host), !SitePolicy.isCheckoutRoute(url) else {
      return LoadUrlReply(ok: false, error: "scope_blocked", page: page())
    }
    switch driver.load(url, deadlineMs: request.deadlineMs) {
    case .finished: return LoadUrlReply(ok: true, error: nil, page: page())
    case .timedOut: return LoadUrlReply(ok: false, error: "timeout", page: page())
    case .failed, .noHistory: return LoadUrlReply(ok: false, error: "load_failed", page: page())
    }
  }

  public func cancel(_ request: CancelRequest) -> CancelReply {
    locked {
      guard runningToolUseId == request.toolUseId else { return CancelReply(state: "not_running") }
      cancelRequested = true
      return CancelReply(state: startedActions == 0 ? "cancelled_before_start" : "stopping_after_current")
    }
  }

  public func step(_ request: StepRequest) throws -> StepReply {
    _ = try requireTask(request.taskId)
    guard (1...4).contains(request.actions.count), (1_000...30_000).contains(request.deadlineMs),
          !request.toolUseId.isEmpty else { throw BrowserError.invalidCall }
    let scope = try begin(request)
    defer { end() }

    let start = clock.nowMs()
    var results: [ActionResult] = []
    var actMs = 0
    var rest: (status: ActionStatus, reason: String)?

    for (index, action) in request.actions.enumerated() {
      if let rest {
        results.append(ActionResult(index: index, type: action.type, status: rest.status, reason: rest.reason))
        continue
      }
      if mode.mode == .user {
        results.append(ActionResult(index: index, type: action.type, status: .refusedUserControl, reason: "user_control"))
        rest = (.refusedUserControl, "user_control")
        continue
      }
      if takeCancel() {
        results.append(ActionResult(index: index, type: action.type, status: .aborted, reason: "user_stop"))
        rest = (.aborted, "user_stop")
        continue
      }
      let remaining = request.deadlineMs - (clock.nowMs() - start)
      if remaining <= 0 && index > 0 {
        results.append(ActionResult(index: index, type: action.type, status: .notRun, reason: "after_failure", detail: "step_deadline"))
        rest = (.notRun, "after_failure")
        continue
      }
      markStarted()
      let begun = clock.nowMs()
      var result = run(action, index: index, remainingMs: max(remaining, 1), scope: scope)
      result.ms = clock.nowMs() - begun
      actMs += result.ms ?? 0
      results.append(result)
      if result.status != .ok {
        rest = (.notRun, "after_failure")
      } else if ["navigate", "go_back", "switch_tab"].contains(action.type) {
        rest = (.notRun, "after_navigation")
      }
    }

    let observeStart = clock.nowMs()
    let snapshot = page()
    let timings = StepTimings(actMs: actMs, settleMs: 0, observeMs: clock.nowMs() - observeStart, bridgeMs: nil)
    return StepReply(results: results, page: snapshot, timings: timings, takeoverMs: nil, screenshotId: nil)
  }

  // MARK: Actions

  private func run(_ action: ActionPayload, index: Int, remainingMs: Int, scope: TaskScope) -> ActionResult {
    switch action.type {
    case "navigate":
      var result: ActionResult
      switch PolicyGate.checkNavigate(targetId: action.targetId, url: action.url, scope: scope) {
      case .block(let status, let reason, let detail):
        result = ActionResult(index: index, type: action.type, status: status, reason: reason, detail: detail)
      case .allow:
        let url = URL(string: action.url ?? "")!
        result = loadResult(driver.load(url, deadlineMs: min(Self.navigateDeadlineMs, remainingMs)), index: index, type: action.type)
      }
      result.targetId = action.targetId
      return result
    case "go_back":
      guard let back = driver.backURL() else {
        return ActionResult(index: index, type: action.type, status: .notRun, reason: "no_history")
      }
      if back.scheme?.lowercased() != "about" && !(back.host.map(scope.allows(host:)) ?? false) {
        return ActionResult(index: index, type: action.type, status: .scopeBlocked, reason: "host_outside_scope", detail: "back_target")
      }
      return loadResult(driver.goBack(deadlineMs: min(Self.backDeadlineMs, remainingMs)), index: index, type: action.type)
    case "switch_tab":
      guard let tab = action.index else {
        return ActionResult(index: index, type: action.type, status: .notRun, reason: "invalid_action")
      }
      return driver.switchTab(to: tab)
        ? ActionResult(index: index, type: action.type, status: .ok)
        : ActionResult(index: index, type: action.type, status: .notRun, reason: "tab_missing")
    default:
      let outcome = runtime.act(action, index: index, deadlineMs: min(Self.pageActionDeadlineMs, remainingMs))
      var result = ActionResult(index: index, type: action.type, status: outcome.status, reason: outcome.reason, detail: outcome.detail)
      result.ref = action.ref
      return result
    }
  }

  private func loadResult(_ outcome: LoadOutcome, index: Int, type: String) -> ActionResult {
    switch outcome {
    case .finished: return ActionResult(index: index, type: type, status: .ok)
    case .timedOut: return ActionResult(index: index, type: type, status: .ok, detail: "load_incomplete")
    case .noHistory: return ActionResult(index: index, type: type, status: .notRun, reason: "no_history")
    case .failed: return ActionResult(index: index, type: type, status: .noEffect, reason: "no_change", detail: "load_failed")
    }
  }

  // MARK: State

  private func page() -> PageSnapshot {
    let facts = driver.currentPage()
    return mode.mode == .user ? ObservationBuilder.withheld(facts) : ObservationBuilder.snapshot(facts)
  }

  private func requireTask(_ taskId: String) throws -> TaskScope {
    guard let scope = locked({ scope }), scope.taskId == taskId else { throw BrowserError.noRunningTask }
    return scope
  }

  private func begin(_ request: StepRequest) throws -> TaskScope {
    try locked {
      guard runningToolUseId == nil else { throw BrowserError.busy }
      guard let scope, scope.taskId == request.taskId else { throw BrowserError.noRunningTask }
      runningToolUseId = request.toolUseId
      startedActions = 0
      cancelRequested = false
      return scope
    }
  }

  private func end() {
    locked {
      runningToolUseId = nil
      cancelRequested = false
    }
  }

  private func markStarted() { locked { startedActions += 1 } }

  private func takeCancel() -> Bool { locked { cancelRequested } }

  private func locked<T>(_ body: () throws -> T) rethrows -> T {
    lock.lock()
    defer { lock.unlock() }
    return try body()
  }
}
```

- [ ] **Step 5: Run the checks to see them pass**

Run: `cd modules/agent-browser/ios/Core && swift run logic-checks`
Expected: PASS, with 0 failed.

- [ ] **Step 6: Commit**

```bash
git add modules/agent-browser/ios/Core
git commit -m "feat(agent-browser): run steps in order with the stop rule, user mode, cancel and deadlines"
```

---

### Task 6: The JSON bridge and the golden replies

The golden files prove that the Swift output passes the node 06 schemas. Swift writes them, and a vitest file checks every one with `parseContract`.

**Files:**
- Create: `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/BrowserBridge.swift`
- Create: `modules/agent-browser/ios/Core/Sources/logic-checks/BridgeChecks.swift`
- Create: `modules/agent-browser/ios/Core/Sources/logic-checks/GoldenChecks.swift`
- Create: `modules/agent-browser/golden/*.json` (17 files, written by the check program)
- Create: `src/agent/browser/nativeGolden.test.ts`
- Modify: `modules/agent-browser/ios/Core/Sources/logic-checks/main.swift` (add two lines)

**Interfaces:**
- Consumes: `StepRunner` (Task 5), `ContractCoding` (Task 2).
- Produces: `final class BrowserBridge { init(runner:); configureTask(_:) -> String; loadUrl(_:); observe(_:); step(_:); cancel(_:); clearTask(_:); getMode() -> String; static error(_:) -> String }`. Every method takes and returns JSON text.

- [ ] **Step 1: Write the failing checks**

`modules/agent-browser/ios/Core/Sources/logic-checks/BridgeChecks.swift`:

```swift
import Foundation
import AgentBrowserLogic

func bridgeChecks(_ c: Checker) {
  let runner = StepRunner(driver: FakeDriver(), runtime: UnavailableRuntime(), mode: ModeState(), clock: FakeClock())
  let bridge = BrowserBridge(runner: runner)

  let stepJSON = #"{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F","tool_use_id":"tu_1","actions":[{"type":"click","ref":3}],"deadline_ms":30000}"#
  c.equal("bridge: a step before configureTask is no_running_task", bridge.step(stepJSON), #"{"error":"no_running_task","ok":false}"#)
  c.equal("bridge: the real nat-context fixture configures the task", bridge.configureTask(natContextJSON), #"{"ok":true,"value":{"ok":true}}"#)
  c.check("bridge: a step after configureTask returns a reply", bridge.step(stepJSON).hasPrefix(#"{"ok":true,"value":{"page":"#))
  c.equal("bridge: bad JSON is invalid_call", bridge.step("{nope"), #"{"error":"invalid_call","ok":false}"#)
  c.equal("bridge: getMode", bridge.getMode(), #"{"ok":true,"value":"agent"}"#)
  c.equal("bridge: cancel with no step", bridge.cancel(#"{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F","tool_use_id":"tu_9"}"#),
          #"{"ok":true,"value":{"state":"not_running"}}"#)
  c.equal("bridge: clearTask", bridge.clearTask(#"{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F"}"#), #"{"ok":true,"value":{"ok":true}}"#)

}
```

`modules/agent-browser/ios/Core/Sources/logic-checks/GoldenChecks.swift`:

```swift
import Foundation
import AgentBrowserLogic

/// The golden replies in modules/agent-browser/golden/. The app test
/// src/agent/browser/nativeGolden.test.ts checks every file with the node 06 schema,
/// so these files prove that the Swift output is contract-valid.
let goldenDirectory = URL(fileURLWithPath: #filePath)
  .deletingLastPathComponent()  // logic-checks
  .deletingLastPathComponent()  // Sources
  .deletingLastPathComponent()  // Core
  .deletingLastPathComponent()  // ios
  .deletingLastPathComponent()  // agent-browser
  .appendingPathComponent("golden")

func goldenCases() -> [(file: String, json: String)] {
  let navigate = ActionPayload(type: "navigate", targetId: "t1", url: Fixture.targetURL)
  let click = ActionPayload(type: "click", ref: 3)
  var cases: [(String, String)] = []

  func step(_ name: String, _ actions: [ActionPayload], setup: (StepRunner, FakeDriver, FakeRuntime) -> Void = { _, _, _ in }) {
    let driver = FakeDriver()
    let runtime = FakeRuntime()
    let runner = Fixture.runner(driver: driver, runtime: runtime)
    setup(runner, driver, runtime)
    let reply = try! runner.step(Fixture.request(actions))
    cases.append(("StepReply.\(name).json", ContractCoding.encode(reply)))
  }

  let facts = PageFacts(url: URL(string: "https://blinkit.com/prn/whey/prid/1?x=1"), title: "Whey <Protein> {1 kg} | Blinkit", tabIndex: 0, tabCount: 1)
  cases.append(("PageSnapshot.basic.json", ContractCoding.encode(ObservationBuilder.snapshot(facts))))
  cases.append(("PageSnapshot.withheld.json", ContractCoding.encode(ObservationBuilder.withheld(facts))))
  cases.append(("PageSnapshot.no-page.json", ContractCoding.encode(ObservationBuilder.snapshot(PageFacts(url: nil, title: "")))))
  step("navigate-ok", [navigate])
  step("navigate-incomplete", [navigate]) { _, driver, _ in driver.loadOutcome = .timedOut }
  step("navigate-failed", [navigate]) { _, driver, _ in driver.loadOutcome = .failed }
  step("checkout-blocked", [ActionPayload(type: "navigate", targetId: "t2", url: "https://blinkit.com/checkout")])
  step("page-action-unavailable", [click, navigate]) { _, _, runtime in
    runtime.outcome = RuntimeActResult(status: .notRun, reason: "not_sent", detail: "runtime_unavailable")
  }
  step("user-mode", [click, navigate]) { runner, _, _ in runner.mode.set(.user) }
  step("takeover", [click, click, click, click]) { runner, _, runtime in
    runtime.onAct = { index in if index == 1 { runner.mode.set(.user) } }
  }
  step("cancelled", [click, click]) { runner, _, runtime in
    runtime.onAct = { index in if index == 0 { _ = runner.cancel(CancelRequest(taskId: Fixture.taskId, toolUseId: "tu_1")) } }
  }
  step("no-history", [ActionPayload(type: "go_back")]) { _, driver, _ in driver.back = nil }
  step("back-outside-scope", [ActionPayload(type: "go_back")]) { _, driver, _ in driver.back = URL(string: "https://zeptonow.com/") }

  let runner = Fixture.runner()
  let load = try! runner.loadUrl(LoadUrlRequest(taskId: Fixture.taskId, requestId: "7c9e6679-7425-40de-944b-e07fc1f90ae7", url: Fixture.targetURL, deadlineMs: 10_000))
  cases.append(("LoadUrlReply.ok.json", ContractCoding.encode(load)))
  cases.append(("ConfigureTaskReply.ok.json", ContractCoding.encode(runner.configure(Fixture.context()))))
  cases.append(("CancelReply.not-running.json", ContractCoding.encode(runner.cancel(CancelRequest(taskId: Fixture.taskId, toolUseId: "tu_1")))))
  cases.append(("ClearTaskReply.ok.json", ContractCoding.encode(runner.clear(ClearTaskRequest(taskId: Fixture.taskId)))))
  return cases
}

func goldenChecks(_ c: Checker, write: Bool) {
  for (file, json) in goldenCases() {
    let url = goldenDirectory.appendingPathComponent(file)
    if write {
      try? FileManager.default.createDirectory(at: goldenDirectory, withIntermediateDirectories: true)
      try? (json + "\n").write(to: url, atomically: true, encoding: .utf8)
    }
    let stored = (try? String(contentsOf: url, encoding: .utf8))?.trimmingCharacters(in: .newlines)
    c.equal("golden: \(file) matches the Swift output", stored, json)
  }
}
```

In `modules/agent-browser/ios/Core/Sources/logic-checks/main.swift`, add these lines after `stepRunnerChecks(checker)`:

```swift
bridgeChecks(checker)
goldenChecks(checker, write: CommandLine.arguments.contains("--write-golden"))
```

- [ ] **Step 2: Run the checks to see them fail**

Run: `cd modules/agent-browser/ios/Core && swift run logic-checks`
Expected: FAIL. The build stops with a "cannot find ... in scope" error for `BrowserBridge`.

- [ ] **Step 3: Write the bridge**

`modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/BrowserBridge.swift`:

```swift
import Foundation

/// The string API that the Expo adapter calls. Each method takes one JSON request and returns
/// one JSON envelope: `{"ok":true,"value":...}` or `{"ok":false,"error":"<code>"}` (spec section 3).
public final class BrowserBridge {
  private let runner: StepRunner

  public init(runner: StepRunner) {
    self.runner = runner
  }

  public func configureTask(_ json: String) -> String {
    envelope { runner.configure(try ContractCoding.decode(NativeTaskContext.self, from: json)) }
  }

  public func loadUrl(_ json: String) -> String {
    envelope { try runner.loadUrl(try ContractCoding.decode(LoadUrlRequest.self, from: json)) }
  }

  public func observe(_ json: String) -> String {
    envelope { try runner.observe(try ContractCoding.decode(ObserveRequest.self, from: json)) }
  }

  public func step(_ json: String) -> String {
    envelope { try runner.step(try ContractCoding.decode(StepRequest.self, from: json)) }
  }

  public func cancel(_ json: String) -> String {
    envelope { runner.cancel(try ContractCoding.decode(CancelRequest.self, from: json)) }
  }

  public func clearTask(_ json: String) -> String {
    envelope { runner.clear(try ContractCoding.decode(ClearTaskRequest.self, from: json)) }
  }

  public func getMode() -> String {
    envelope { runner.mode.mode.rawValue }
  }

  public static func error(_ code: BrowserError) -> String {
    ContractCoding.encode(ErrorEnvelope(ok: false, error: code.rawValue))
  }

  private func envelope<T: Encodable>(_ body: () throws -> T) -> String {
    do {
      return ContractCoding.encode(OkEnvelope(ok: true, value: try body()))
    } catch let error as BrowserError {
      return Self.error(error)
    } catch {
      return Self.error(.invalidCall)
    }
  }
}

struct OkEnvelope<Value: Encodable>: Encodable {
  let ok: Bool
  let value: Value
}

struct ErrorEnvelope: Encodable {
  let ok: Bool
  let error: String
}
```

- [ ] **Step 4: Write the golden files, then run the checks**

```bash
cd modules/agent-browser/ios/Core && swift run logic-checks --write-golden && swift run logic-checks
ls ../../golden | wc -l
```

Expected: both runs PASS with 0 failed. The count is `17`.

- [ ] **Step 5: Write the cross-language test**

`src/agent/browser/nativeGolden.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { parseContract, schemaNames, type SchemaName } from '@/agent/agent-contracts'

// modules/agent-browser/golden/ holds replies that the Swift logic writes (`swift run logic-checks`).
// The file name starts with the node 06 schema name. Every file must pass that schema.
const raw = import.meta.glob<string>('../../../modules/agent-browser/golden/*.json', { eager: true, import: 'default', query: '?raw' })
const files = Object.entries(raw).map(([path, text]) => [path.split('/').pop() ?? path, text] as const)
const names = new Set<string>(schemaNames())

describe('node 12 golden replies (Swift output against agent-contracts@1)', () => {
  it('has the golden files', () => {
    expect(files.length).toBeGreaterThanOrEqual(17)
  })

  it.each(files)('%s passes its schema', (file, text) => {
    const schema = file.split('.')[0] ?? ''
    expect(names.has(schema), `${file} names an unknown schema`).toBe(true)
    const result = parseContract(schema as SchemaName, JSON.parse(text))
    expect(result.ok ? [] : result.errors).toEqual([])
  })
})
```

- [ ] **Step 6: Run it**

Run: `npx vitest run src/agent/browser/nativeGolden.test.ts`
Expected: PASS, 18 tests. If a file fails, its schema errors show the field. Fix the Swift code, write the golden files again (Step 4), and run the test again. Never edit a golden file by hand.

- [ ] **Step 7: Run the full gate and commit**

```bash
npm run typecheck && npm test
git add modules/agent-browser/ios/Core modules/agent-browser/golden src/agent/browser/nativeGolden.test.ts
git commit -m "feat(agent-browser): add the JSON bridge and golden replies checked against agent-contracts@1"
```

---

### Task 7: The typed TypeScript client

**Files:**
- Create: `src/agent/browser/agentBrowser.ts`
- Create: `src/agent/browser/agentBrowser.test.ts`

**Interfaces:**
- Consumes: `parseContract`, `SchemaName`, `ContractType` and the native request and reply types from `@/agent/agent-contracts`. The golden files (Task 6).
- Produces: `interface AgentBrowserNative` (the raw module methods), `NATIVE_ERROR_CODES`, `class AgentBrowserError { code }`, `interface AgentBrowser`, `createAgentBrowser(native) -> AgentBrowser`, `unwrap(schema, text)`.

- [ ] **Step 1: Write the failing test**

`src/agent/browser/agentBrowser.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import type { StepRequest } from '@/agent/agent-contracts'
import { AgentBrowserError, createAgentBrowser, type AgentBrowserNative } from './agentBrowser'

const golden = import.meta.glob<string>('../../../modules/agent-browser/golden/*.json', { eager: true, import: 'default', query: '?raw' })
const goldenText = (file: string) => (golden[`../../../modules/agent-browser/golden/${file}`] ?? '').trim()

function fakeNative(reply: string): { native: AgentBrowserNative; sent: string[] } {
  const sent: string[] = []
  const answer = async (json: string) => {
    sent.push(json)
    return reply
  }
  return {
    sent,
    native: { configureTask: answer, loadUrl: answer, observe: answer, step: answer, cancel: answer, clearTask: answer, getMode: async () => reply },
  }
}

const step: StepRequest = { task_id: 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F', tool_use_id: 'tu_1', actions: [{ type: 'go_back' }], deadline_ms: 30000 }

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
    return 'resolved'
  } catch (error) {
    return error instanceof AgentBrowserError ? error.code : 'other'
  }
}

describe('agent browser client', () => {
  it('sends the request JSON and returns a checked reply', async () => {
    const { native, sent } = fakeNative(`{"ok":true,"value":${goldenText('StepReply.navigate-ok.json')}}`)
    const reply = await createAgentBrowser(native).step(step)
    expect(sent).toEqual([JSON.stringify(step)])
    expect(reply.results[0]?.status).toBe('ok')
  })

  it('maps a native error envelope to its code', async () => {
    const { native } = fakeNative('{"ok":false,"error":"busy"}')
    expect(await codeOf(createAgentBrowser(native).step(step))).toBe('busy')
  })

  it('refuses a reply that fails the schema', async () => {
    const { native } = fakeNative('{"ok":true,"value":{"results":[]}}')
    expect(await codeOf(createAgentBrowser(native).step(step))).toBe('invalid_reply')
  })

  it('refuses text that is not an envelope', async () => {
    const { native } = fakeNative('not json')
    expect(await codeOf(createAgentBrowser(native).step(step))).toBe('invalid_reply')
  })

  it('turns an unknown native code into invalid_reply', async () => {
    const { native } = fakeNative('{"ok":false,"error":"weird"}')
    expect(await codeOf(createAgentBrowser(native).getMode())).toBe('invalid_reply')
  })

  it('refuses a bad request before it reaches native code', async () => {
    const { native, sent } = fakeNative('{"ok":true,"value":"agent"}')
    expect(await codeOf(createAgentBrowser(native).step({ ...step, actions: [] }))).toBe('invalid_request')
    expect(sent).toEqual([])
  })

  it('reads the mode', async () => {
    const { native } = fakeNative('{"ok":true,"value":"user"}')
    expect(await createAgentBrowser(native).getMode()).toBe('user')
  })
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run src/agent/browser/agentBrowser.test.ts`
Expected: FAIL with "Failed to resolve import ./agentBrowser".

- [ ] **Step 3: Write the client**

`src/agent/browser/agentBrowser.ts`:

```ts
// Node 12: the typed client of the agent-browser Expo module.
// The native module takes one JSON string and returns one JSON envelope (spec section 3).
// This client checks each request and each reply with the node 06 schemas.
import { parseContract } from '@/agent/agent-contracts'
import type {
  CancelReply,
  CancelRequest,
  ClearTaskReply,
  ClearTaskRequest,
  ConfigureTaskReply,
  ContractType,
  LoadUrlReply,
  LoadUrlRequest,
  NativeMode,
  NativeTaskContext,
  ObserveRequest,
  PageSnapshot,
  SchemaName,
  StepReply,
  StepRequest,
} from '@/agent/agent-contracts'

/** The JSON-string methods of `modules/agent-browser`. */
export interface AgentBrowserNative {
  configureTask(json: string): Promise<string>
  loadUrl(json: string): Promise<string>
  observe(json: string): Promise<string>
  step(json: string): Promise<string>
  cancel(json: string): Promise<string>
  clearTask(json: string): Promise<string>
  getMode(): Promise<string>
}

/** The codes that the native bridge sends in an error envelope. */
export const NATIVE_ERROR_CODES = ['invalid_call', 'no_running_task', 'busy', 'no_view'] as const
export type NativeErrorCode = (typeof NATIVE_ERROR_CODES)[number]
export type AgentBrowserErrorCode = NativeErrorCode | 'invalid_request' | 'invalid_reply'

export class AgentBrowserError extends Error {
  readonly code: AgentBrowserErrorCode

  constructor(code: AgentBrowserErrorCode) {
    super(`agent browser: ${code}`)
    this.name = 'AgentBrowserError'
    this.code = code
  }
}

export interface AgentBrowser {
  configureTask(request: NativeTaskContext): Promise<ConfigureTaskReply>
  loadUrl(request: LoadUrlRequest): Promise<LoadUrlReply>
  observe(request: ObserveRequest): Promise<PageSnapshot>
  step(request: StepRequest): Promise<StepReply>
  cancel(request: CancelRequest): Promise<CancelReply>
  clearTask(request: ClearTaskRequest): Promise<ClearTaskReply>
  getMode(): Promise<NativeMode>
}

export function createAgentBrowser(native: AgentBrowserNative): AgentBrowser {
  return {
    configureTask: (request) => call((json) => native.configureTask(json), 'NativeTaskContext', request, 'ConfigureTaskReply'),
    loadUrl: (request) => call((json) => native.loadUrl(json), 'LoadUrlRequest', request, 'LoadUrlReply'),
    observe: (request) => call((json) => native.observe(json), 'ObserveRequest', request, 'PageSnapshot'),
    step: (request) => call((json) => native.step(json), 'StepRequest', request, 'StepReply'),
    cancel: (request) => call((json) => native.cancel(json), 'CancelRequest', request, 'CancelReply'),
    clearTask: (request) => call((json) => native.clearTask(json), 'ClearTaskRequest', request, 'ClearTaskReply'),
    getMode: async () => unwrap('NativeMode', await native.getMode()),
  }
}

async function call<R extends SchemaName>(
  send: (json: string) => Promise<string>,
  requestSchema: SchemaName,
  request: unknown,
  replySchema: R,
): Promise<ContractType<R>> {
  if (!parseContract(requestSchema, request).ok) throw new AgentBrowserError('invalid_request')
  return unwrap(replySchema, await send(JSON.stringify(request)))
}

/** Reads one native envelope. Anything that is not a valid envelope is `invalid_reply`. */
export function unwrap<R extends SchemaName>(schema: R, text: string): ContractType<R> {
  let envelope: unknown
  try {
    envelope = JSON.parse(text)
  } catch {
    throw new AgentBrowserError('invalid_reply')
  }
  if (typeof envelope !== 'object' || envelope === null) throw new AgentBrowserError('invalid_reply')
  const fields = envelope as { ok?: unknown; value?: unknown; error?: unknown }
  if (fields.ok === false) {
    const code = NATIVE_ERROR_CODES.find((known) => known === fields.error)
    throw new AgentBrowserError(code ?? 'invalid_reply')
  }
  if (fields.ok !== true) throw new AgentBrowserError('invalid_reply')
  const parsed = parseContract(schema, fields.value)
  if (!parsed.ok) throw new AgentBrowserError('invalid_reply')
  return parsed.value
}
```

- [ ] **Step 4: Run it to see it pass**

Run: `npx vitest run src/agent/browser/agentBrowser.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 5: Run the full gate and commit**

```bash
npm run typecheck && npm test
git add src/agent/browser/agentBrowser.ts src/agent/browser/agentBrowser.test.ts
git commit -m "feat(agent-browser): add the typed client that checks every native request and reply"
```

---

### Task 8: Lab helpers and the data store ID

**Files:**
- Create: `src/agent/browser/lab.ts`
- Create: `src/agent/browser/dataStore.ts`
- Create: `src/agent/browser/lab.test.ts`

**Interfaces:**
- Consumes: `parseContract`, `CONTRACT_NAME`, `CONTRACT_MAJOR`, `NativeTaskContext`, `StepRequest` from `@/agent/agent-contracts`.
- Produces: `labTaskId(random) -> string`, `buildLabContext(pageUrl, ids) -> NativeTaskContext | null`, `parseLabStep(text, ids) -> { ok: true; request: StepRequest } | { ok: false; error: string }`, `LAB_CONTRACT_HASH`. `DATA_STORE_KEY`, `interface KeyStore`, `loadDataStoreId(store, newId) -> Promise<string>`.

- [ ] **Step 1: Write the failing test**

`src/agent/browser/lab.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { parseContract } from '@/agent/agent-contracts'
import { DATA_STORE_KEY, loadDataStoreId, type KeyStore } from './dataStore'
import { buildLabContext, labTaskId, parseLabStep } from './lab'

const executorId = '7c9e6679-7425-40de-944b-e07fc1f90ae7'

describe('lab helpers', () => {
  it('makes task IDs in the node 06 format', () => {
    for (const random of [() => 0, () => 0.5, () => 0.999999]) {
      expect(labTaskId(random)).toMatch(/^task_[0-7][0-9A-HJKMNP-TV-Z]{25}$/)
    }
  })

  it.each(['https://blinkit.com/prn/whey/prid/1', 'https://www.zeptonow.com/', 'https://www.amazon.in/dp/B0EXAMPLE1'])(
    'builds a contract-valid task for %s',
    (url) => {
      const context = buildLabContext(url, { taskId: labTaskId(() => 0.3), executorId })
      expect(context).not.toBeNull()
      const result = parseContract('NativeTaskContext', context)
      expect(result.ok ? [] : result.errors).toEqual([])
    },
  )

  it('refuses a page that is not https', () => {
    expect(buildLabContext('http://blinkit.com/', { taskId: labTaskId(() => 0.3), executorId })).toBeNull()
    expect(buildLabContext('not a url', { taskId: labTaskId(() => 0.3), executorId })).toBeNull()
  })

  it('reads 1 to 4 actions as one checked StepRequest', () => {
    const ids = { taskId: 'task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F', toolUseId: 'lab_1' }
    const ok = parseLabStep('[{"type":"go_back"}]', ids)
    expect(ok.ok && ok.request.actions).toEqual([{ type: 'go_back' }])
    expect(parseLabStep('[]', ids).ok).toBe(false)
    expect(parseLabStep('[{"type":"go_back"},{"type":"go_back"},{"type":"go_back"},{"type":"go_back"},{"type":"go_back"}]', ids).ok).toBe(false)
    expect(parseLabStep('[{"type":"fly"}]', ids).ok).toBe(false)
    expect(parseLabStep('{', ids)).toEqual({ ok: false, error: 'not JSON' })
  })
})

describe('data store ID', () => {
  function memoryStore(initial: string | null): KeyStore & { values: Map<string, string> } {
    const values = new Map<string, string>()
    if (initial !== null) values.set(DATA_STORE_KEY, initial)
    return {
      values,
      getItemAsync: async (key) => values.get(key) ?? null,
      setItemAsync: async (key, value) => {
        values.set(key, value)
      },
    }
  }

  it('keeps a stored UUID', async () => {
    const store = memoryStore('0f8fad5b-d9cb-469f-a165-70867728950e')
    expect(await loadDataStoreId(store, () => executorId)).toBe('0f8fad5b-d9cb-469f-a165-70867728950e')
  })

  it('makes and stores a UUID when none is stored', async () => {
    const store = memoryStore(null)
    expect(await loadDataStoreId(store, () => executorId)).toBe(executorId)
    expect(store.values.get(DATA_STORE_KEY)).toBe(executorId)
  })

  it('replaces a stored value that is not a UUID', async () => {
    const store = memoryStore('user-123')
    expect(await loadDataStoreId(store, () => executorId)).toBe(executorId)
  })
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run src/agent/browser/lab.test.ts`
Expected: FAIL with "Failed to resolve import ./dataStore".

- [ ] **Step 3: Write the data store ID helper**

`src/agent/browser/dataStore.ts`:

```ts
// Node 12, spec 6.1: one WKWebsiteDataStore per Kyaloon user, named by a random UUID
// in SecureStore. The UUID is never the auth user ID.

export const DATA_STORE_KEY = 'agent_browser_data_store_id'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The two SecureStore methods this module needs. */
export interface KeyStore {
  getItemAsync(key: string): Promise<string | null>
  setItemAsync(key: string, value: string): Promise<void>
}

/** Returns the stored data store ID. Makes and stores a new one when it is missing or not a UUID. */
export async function loadDataStoreId(store: KeyStore, newId: () => string): Promise<string> {
  const stored = await store.getItemAsync(DATA_STORE_KEY)
  if (stored !== null && UUID.test(stored)) return stored
  const id = newId()
  if (!UUID.test(id)) throw new Error('agent browser: newId must return a UUID')
  await store.setItemAsync(DATA_STORE_KEY, id)
  return id
}
```

- [ ] **Step 4: Write the lab helpers**

`src/agent/browser/lab.ts`:

```ts
// Node 12: request builders for the developer screen (app/(dev)/browser-lab.tsx).
// Development builds only. The lab task is a copy of the node 06 fixture `nat-context`
// with the page URL as its one target.
import { CONTRACT_MAJOR, CONTRACT_NAME, parseContract } from '@/agent/agent-contracts'
import type { NativeTaskContext, StepRequest } from '@/agent/agent-contracts'

/** A well-formed hash. The native layer does not check it in phase A. */
export const LAB_CONTRACT_HASH = `sha256:${'0'.repeat(64)}`

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** A task id in the node 06 format: `task_`, one of 0-7, then 25 Crockford base32 characters. */
export function labTaskId(random: () => number): string {
  const pick = (alphabet: string) => alphabet[Math.floor(random() * alphabet.length) % alphabet.length]
  let id = `task_${pick('01234567')}`
  for (let i = 0; i < 25; i += 1) id += pick(CROCKFORD)
  return id
}

/** One lab task for an https page, or null for any other URL. */
export function buildLabContext(pageUrl: string, ids: { taskId: string; executorId: string }): NativeTaskContext | null {
  let url: URL
  try {
    url = new URL(pageUrl)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.hostname === '') return null
  return {
    task_id: ids.taskId,
    contracts: { name: CONTRACT_NAME, major: CONTRACT_MAJOR, hash: LAB_CONTRACT_HASH },
    executor_id: ids.executorId,
    spec: {
      task_id: ids.taskId,
      created_at: '2026-10-05T00:00:00Z',
      identity: { brand: 'Lab', name: 'Lab item', form: 'powder', strengthPerServing: 24, strengthUnit: 'g', packQuantity: 907, packUnit: 'g', asin: 'B0EXAMPLE1' },
      targets: [
        {
          targetId: 't1',
          marketplace: 'example',
          domain: url.hostname,
          url: url.href,
          entry: 'pdp',
          expectedPriceInr: 2499,
          priceSource: 'live',
          observedAt: '2026-10-05T00:00:00Z',
          packMatch: 'same_pack',
          availability: 'in_stock',
          affiliateDecorated: false,
          policyMode: 'agent',
          scopeHosts: [url.hostname],
        },
      ],
      caps: { quantity: 1, max_unit_price_inr: 2873.85, max_total_inr: 5000, max_steps: 40, max_active_minutes: 15, max_cost_usd: 0.6 },
    },
    settings: { max_total_inr: 3000, auto_pick_address: false, auto_apply_coupon: false },
  }
}

/** The actions text box of the lab screen: a JSON array of 1 to 4 actions, checked as one StepRequest. */
export function parseLabStep(
  text: string,
  ids: { taskId: string; toolUseId: string },
): { ok: true; request: StepRequest } | { ok: false; error: string } {
  let actions: unknown
  try {
    actions = JSON.parse(text)
  } catch {
    return { ok: false, error: 'not JSON' }
  }
  const parsed = parseContract('StepRequest', { task_id: ids.taskId, tool_use_id: ids.toolUseId, actions, deadline_ms: 30000 })
  if (!parsed.ok) return { ok: false, error: parsed.errors.map((error) => `${error.path} ${error.code}`).join(', ') }
  return { ok: true, request: parsed.value }
}
```

- [ ] **Step 5: Run it to see it pass**

Run: `npx vitest run src/agent/browser/lab.test.ts`
Expected: PASS, 9 tests.

- [ ] **Step 6: Run the full gate and commit**

```bash
npm run typecheck && npm test
git add src/agent/browser/lab.ts src/agent/browser/dataStore.ts src/agent/browser/lab.test.ts
git commit -m "feat(agent-browser): add the lab task builder, the lab step parser and the data store ID"
```

---

### Task 9 (needs Xcode): The WKWebView driver and the takeover

**Files:**
- Modify: `modules/agent-browser/ios/Core/Package.swift` (add the WebKit library and the test target)
- Create: `modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/WebKitPageDriver.swift`
- Create: `modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/TouchPauseRecognizer.swift`
- Create: `modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/AgentBrowserController.swift`
- Create: `modules/agent-browser/ios/Core/Tests/AgentBrowserWebKitTests/AgentBrowserWebKitTests.swift`
- Modify: `.github/workflows/agent-browser.yml` (add the `webkit` job)

**Interfaces:**
- Consumes: `PageDriver`, `LoadOutcome`, `PageFacts`, `Deadline`, `StepRunner`, `ModeState`, `BrowserMode`, `BrowserBridge`, `UnavailableRuntime`, `SystemClock`.
- Produces: `final class WebKitPageDriver: PageDriver { init(dataStoreId:); activeWebView; onActiveTabChange }`. `final class TouchPauseRecognizer { onTouch }`. `final class AgentBrowserController { static current; static modeListener; static controller(for:); dataStoreId; mode; driver; bridge; attach(to:); resume() }`.

- [ ] **Step 1: Check Xcode**

```bash
sudo xcode-select -s /Applications/Xcode.app
xcodebuild -version
xcrun simctl list devices available | grep -E "iPhone" | head -3
```

Expected: Xcode 26 or later, and at least one iPhone simulator. Use that simulator name in the commands below in place of `iPhone 17`.

- [ ] **Step 2: Add the WebKit target and the test target**

Replace `modules/agent-browser/ios/Core/Package.swift` with:

```swift
// swift-tools-version: 6.0
// The plain Swift core of the agent browser (node 12).
// AgentBrowserLogic has no UIKit or WebKit import, so it builds and runs on macOS
// with the command line tools: `swift run logic-checks`.
// AgentBrowserWebKit and its tests need Xcode and an iOS simulator.
import PackageDescription

let package = Package(
  name: "AgentBrowserCore",
  platforms: [.macOS(.v14), .iOS(.v17)],
  products: [
    .library(name: "AgentBrowserLogic", targets: ["AgentBrowserLogic"]),
    .library(name: "AgentBrowserWebKit", targets: ["AgentBrowserWebKit"]),
  ],
  targets: [
    .target(name: "AgentBrowserLogic"),
    .target(name: "AgentBrowserWebKit", dependencies: ["AgentBrowserLogic"]),
    .executableTarget(name: "logic-checks", dependencies: ["AgentBrowserLogic"]),
    .testTarget(name: "AgentBrowserWebKitTests", dependencies: ["AgentBrowserWebKit", "AgentBrowserLogic"]),
  ],
  swiftLanguageModes: [.v5]
)
```

- [ ] **Step 3: Write the failing tests**

`modules/agent-browser/ios/Core/Tests/AgentBrowserWebKitTests/AgentBrowserWebKitTests.swift`:

```swift
import UIKit
import WebKit
import XCTest
import AgentBrowserLogic
@testable import AgentBrowserWebKit

/// Runs on an iOS simulator through xcodebuild. The driver blocks its caller, so each test
/// calls it from a background queue and waits with an expectation. The wait keeps the
/// main run loop free for WebKit.
final class AgentBrowserWebKitTests: XCTestCase {
  private func background<T>(_ body: @escaping () -> T) -> T {
    let done = expectation(description: "background call")
    var value: T?
    DispatchQueue.global(qos: .userInitiated).async {
      value = body()
      done.fulfill()
    }
    wait(for: [done], timeout: 20)
    return value!
  }

  private func loadHTML(_ driver: WebKitPageDriver, _ html: String, base: String) {
    let loaded = expectation(description: "html loaded")
    let webView = driver.activeWebView
    webView.loadHTMLString(html, baseURL: URL(string: base))
    let started = Date()
    func poll() {
      if !webView.isLoading, webView.url != nil { loaded.fulfill(); return }
      if Date().timeIntervalSince(started) > 10 { return }
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(50)) { poll() }
    }
    poll()
    wait(for: [loaded], timeout: 15)
  }

  func testPageFactsComeFromTheActiveTab() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTML(driver, "<title>Whey | Blinkit</title><p>hi</p>", base: "https://blinkit.com/prn/whey")
    let facts = background { driver.currentPage() }
    XCTAssertEqual(facts.url?.host, "blinkit.com")
    XCTAssertEqual(facts.title, "Whey | Blinkit")
    XCTAssertEqual(facts.tabIndex, 0)
    XCTAssertEqual(facts.tabCount, 1)
  }

  func testGoBackWithNoHistoryIsNoHistory() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    XCTAssertNil(background { driver.backURL() })
    XCTAssertEqual(background { driver.goBack(deadlineMs: 2_000) }, .noHistory)
  }

  func testGoBackAfterTwoPagesFinishes() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTML(driver, "<title>one</title>", base: "https://blinkit.com/one")
    loadHTML(driver, "<title>two</title>", base: "https://blinkit.com/two")
    XCTAssertEqual(background { driver.backURL() }?.path, "/one")
    XCTAssertEqual(background { driver.goBack(deadlineMs: 10_000) }, .finished)
    XCTAssertEqual(background { driver.currentPage() }.title, "one")
  }

  func testACallOnTheMainThreadFailsAtOnce() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let started = Date()
    XCTAssertEqual(driver.load(URL(string: "https://blinkit.com/")!, deadlineMs: 10_000), .failed)
    XCTAssertLessThan(Date().timeIntervalSince(started), 1)
  }

  func testALoadThatCannotFinishReturnsByTheDeadline() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let started = Date()
    let outcome = background { driver.load(URL(string: "https://10.255.255.1/")!, deadlineMs: 1_500) }
    XCTAssertTrue([LoadOutcome.timedOut, .failed].contains(outcome))
    XCTAssertLessThan(Date().timeIntervalSince(started), 5)
  }

  func testSwitchToAMissingTabIsRefused() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    XCTAssertFalse(background { driver.switchTab(to: 1) })
    XCTAssertTrue(background { driver.switchTab(to: 0) })
  }

  func testTheFirstTouchSwitchesToUserModeAndNeverBlocks() {
    let controller = AgentBrowserController.controller(for: UUID())
    let container = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 600))
    controller.attach(to: container)
    let recognizer = container.gestureRecognizers?.compactMap { $0 as? TouchPauseRecognizer }.first
    XCTAssertNotNil(recognizer)
    XCTAssertEqual(recognizer?.cancelsTouchesInView, false)
    recognizer?.touchesBegan([], with: UIEvent())
    XCTAssertEqual(controller.mode.mode, .user)
    XCTAssertEqual(recognizer?.state, .failed)
    controller.resume()
    XCTAssertEqual(controller.mode.mode, .agent)
  }

  func testOneControllerForEachDataStoreAndAttachMovesTheBrowser() {
    let id = UUID()
    let controller = AgentBrowserController.controller(for: id)
    XCTAssertTrue(controller === AgentBrowserController.controller(for: id))
    let first = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 600))
    let second = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 600))
    controller.attach(to: first)
    controller.attach(to: second)
    XCTAssertTrue(controller.driver.activeWebView.superview === second)
    XCTAssertTrue(AgentBrowserController.current === controller)
  }

  func testTheBridgeAnswersThroughTheRealDriver() {
    let controller = AgentBrowserController.controller(for: UUID())
    let reply = background { controller.bridge.getMode() }
    XCTAssertEqual(reply, #"{"ok":true,"value":"agent"}"#)
  }
}
```

- [ ] **Step 4: Run them to see them fail**

```bash
cd modules/agent-browser/ios/Core
xcodebuild -list
xcodebuild test -scheme AgentBrowserCore-Package -destination 'platform=iOS Simulator,name=iPhone 17' -quiet
```

Expected: `-list` shows the scheme `AgentBrowserCore-Package`. The test run FAILS with "cannot find 'WebKitPageDriver' in scope".

- [ ] **Step 5: Write the driver**

`modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/WebKitPageDriver.swift`:

```swift
#if canImport(UIKit) && canImport(WebKit)
import UIKit
import WebKit
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

/// The WKWebView side of `PageDriver` (spec sections 2, 6.1 and 7, phase A part).
///
/// Every WebKit call runs on the main thread. The step runner calls this class on its own
/// queue and waits with `Deadline`. A call on the main thread returns `.failed` at once,
/// because a wait on the main thread would block WebKit itself.
public final class WebKitPageDriver: NSObject, PageDriver, WKNavigationDelegate {
  private let configuration: WKWebViewConfiguration
  private var tabs: [WKWebView] = []
  private var active = 0
  private var pending: [ObjectIdentifier: (LoadOutcome) -> Void] = [:]

  /// Called on the main thread when the active tab changes.
  public var onActiveTabChange: ((WKWebView) -> Void)?

  /// Call on the main thread.
  public init(dataStoreId: UUID) {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = WKWebsiteDataStore(forIdentifier: dataStoreId)
    configuration.applicationNameForUserAgent = "Agent/Kyaloon"
    configuration.preferences.inactiveSchedulingPolicy = .none
    self.configuration = configuration
    super.init()
    tabs = [makeWebView()]
  }

  /// The web view of the active tab. Main thread only.
  public var activeWebView: WKWebView { tabs[active] }

  // MARK: PageDriver

  public func currentPage() -> PageFacts {
    onMain {
      let webView = self.tabs[self.active]
      return PageFacts(url: webView.url, title: webView.title ?? "", tabIndex: self.active, tabCount: self.tabs.count)
    }
  }

  public func load(_ url: URL, deadlineMs: Int) -> LoadOutcome {
    navigate(deadlineMs: deadlineMs) { webView in webView.load(URLRequest(url: url)) }
  }

  public func backURL() -> URL? {
    onMain { self.tabs[self.active].backForwardList.backItem?.url }
  }

  public func goBack(deadlineMs: Int) -> LoadOutcome {
    guard backURL() != nil else { return .noHistory }
    return navigate(deadlineMs: deadlineMs) { webView in webView.goBack() }
  }

  public func switchTab(to index: Int) -> Bool {
    onMain {
      guard self.tabs.indices.contains(index) else { return false }
      self.active = index
      self.onActiveTabChange?(self.tabs[index])
      return true
    }
  }

  // MARK: WKNavigationDelegate

  public func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    resolve(navigation, .finished)
  }

  public func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    resolve(navigation, .failed)
  }

  public func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    resolve(navigation, .failed)
  }

  /// Phase A: only `https`, `about` and `blob` load. Phase C adds the full navigation policy.
  public func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
    let scheme = navigationAction.request.url?.scheme?.lowercased() ?? ""
    return ["https", "about", "blob"].contains(scheme) ? .allow : .cancel
  }

  // MARK: Private

  private func makeWebView() -> WKWebView {
    let webView = WKWebView(frame: .zero, configuration: configuration)
    webView.navigationDelegate = self
    #if DEBUG
    webView.isInspectable = true
    #endif
    return webView
  }

  /// Starts a navigation on the main thread and waits for its finish or failure.
  private func navigate(deadlineMs: Int, start: @escaping (WKWebView) -> WKNavigation?) -> LoadOutcome {
    guard !Thread.isMainThread else { return .failed }
    let outcome: DeadlineOutcome<LoadOutcome> = Deadline.wait(milliseconds: deadlineMs) { finish in
      DispatchQueue.main.async {
        guard let navigation = start(self.tabs[self.active]) else {
          finish(.failed)
          return
        }
        self.pending[ObjectIdentifier(navigation)] = finish
      }
    }
    if case .value(let value) = outcome { return value }
    return .timedOut
  }

  private func resolve(_ navigation: WKNavigation?, _ outcome: LoadOutcome) {
    guard let navigation else { return }
    pending.removeValue(forKey: ObjectIdentifier(navigation))?(outcome)
  }

  private func onMain<T>(_ body: @escaping () -> T) -> T {
    Thread.isMainThread ? body() : DispatchQueue.main.sync(execute: body)
  }
}
#endif
```

- [ ] **Step 6: Write the touch recognizer**

`modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/TouchPauseRecognizer.swift`:

```swift
#if canImport(UIKit)
import UIKit
import UIKit.UIGestureRecognizerSubclass

/// Sees the first touch on the browser and never blocks it (spec section 10).
/// The touch still reaches the page. The recognizer only reports it.
public final class TouchPauseRecognizer: UIGestureRecognizer, UIGestureRecognizerDelegate {
  public var onTouch: (() -> Void)?

  public init() {
    super.init(target: nil, action: nil)
    cancelsTouchesInView = false
    delaysTouchesBegan = false
    delaysTouchesEnded = false
    delegate = self
  }

  public override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    onTouch?()
    state = .failed
  }

  public func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
    true
  }
}
#endif
```

- [ ] **Step 7: Write the controller**

`modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/AgentBrowserController.swift`:

```swift
#if canImport(UIKit) && canImport(WebKit)
import UIKit
import WebKit
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

/// One browser for one data store ID: the driver, the step runner, the bridge and the mode.
/// Create and attach it on the main thread. The bridge methods run on a background queue.
public final class AgentBrowserController {
  /// The controller of the mounted browser view. The Expo module reads it.
  public static var current: AgentBrowserController?
  /// Called with each mode change of any controller. The Expo module sends it as an event.
  public static var modeListener: ((BrowserMode) -> Void)?

  private static var controllers: [UUID: AgentBrowserController] = [:]

  public let dataStoreId: UUID
  public let mode = ModeState()
  public let driver: WebKitPageDriver
  public let bridge: BrowserBridge
  private let recognizer = TouchPauseRecognizer()
  private weak var container: UIView?

  /// One controller for each data store ID, so a remount reuses the same browser and logins.
  public static func controller(for dataStoreId: UUID) -> AgentBrowserController {
    if let existing = controllers[dataStoreId] { return existing }
    let created = AgentBrowserController(dataStoreId: dataStoreId)
    controllers[dataStoreId] = created
    return created
  }

  private init(dataStoreId: UUID) {
    self.dataStoreId = dataStoreId
    driver = WebKitPageDriver(dataStoreId: dataStoreId)
    let runner = StepRunner(driver: driver, runtime: UnavailableRuntime(), mode: mode, clock: SystemClock())
    bridge = BrowserBridge(runner: runner)
    recognizer.onTouch = { [weak self] in
      guard let self, self.mode.mode == .agent else { return }
      self.mode.set(.user)
    }
    mode.observe { mode in
      DispatchQueue.main.async { AgentBrowserController.modeListener?(mode) }
    }
    driver.onActiveTabChange = { [weak self] webView in self?.show(webView) }
  }

  /// Shows the active tab in `container` and starts to watch for the first user touch.
  /// A second attach moves the browser to the new container.
  public func attach(to container: UIView) {
    if let old = self.container, old !== container { old.removeGestureRecognizer(recognizer) }
    self.container = container
    container.addGestureRecognizer(recognizer)
    show(driver.activeWebView)
    AgentBrowserController.current = self
  }

  /// Resume: the user gives control back to the agent (node 22 draws the button).
  public func resume() {
    mode.set(.agent)
  }

  private func show(_ webView: WKWebView) {
    guard let container else { return }
    webView.removeFromSuperview()
    webView.frame = container.bounds
    webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    container.addSubview(webView)
  }
}
#endif
```

- [ ] **Step 8: Run the tests to see them pass**

```bash
xcodebuild test -scheme AgentBrowserCore-Package -destination 'platform=iOS Simulator,name=iPhone 17' -quiet
swift run logic-checks
```

Expected: all 9 XCTest cases PASS. The logic checks still PASS.

Two known risks, with the fix for each:
- If Xcode reports that `inactiveSchedulingPolicy` needs a newer iOS than 17.0, wrap that one line in `if #available(iOS 17.4, *) { ... }`, and write the version from the message in the spec section 11 open items.
- If the WebKit tests hang in the package test runner (no host app), keep the code, run `testGoBackAfterTwoPagesFinishes` and `testPageFactsComeFromTheActiveTab` by hand on the developer screen in Task 11, and write the result in the PR.

- [ ] **Step 9: Add the CI job**

At the end of `.github/workflows/agent-browser.yml`, under `jobs:`, add:

```yaml
  webkit:
    runs-on: macos-15
    steps:
      - uses: actions/checkout@v4
      - name: WebKit tests on an iOS simulator (node 12)
        working-directory: modules/agent-browser/ios/Core
        run: |
          DEVICE=$(xcrun simctl list devices available | grep -m1 -oE 'iPhone [0-9]+( Pro| Plus| Pro Max)?' )
          xcodebuild test -scheme AgentBrowserCore-Package -destination "platform=iOS Simulator,name=$DEVICE" -quiet
```

- [ ] **Step 10: Commit**

```bash
git add modules/agent-browser/ios/Core .github/workflows/agent-browser.yml
git commit -m "feat(agent-browser): add the WKWebView driver, the first-touch takeover and the controller"
```

---

### Task 10 (needs Xcode): The Expo module and the native view

**Files:**
- Create: `modules/agent-browser/expo-module.config.json`
- Create: `modules/agent-browser/ios/AgentBrowser.podspec`
- Create: `modules/agent-browser/ios/AgentBrowserModule.swift`
- Create: `modules/agent-browser/ios/AgentBrowserView.swift`
- Create: `modules/agent-browser/index.ts`

**Interfaces:**
- Consumes: `AgentBrowserController`, `BrowserBridge` (Tasks 6 and 9). `AgentBrowserNative` (Task 7).
- Produces: the native module `AgentBrowser` with `configureTask`, `loadUrl`, `observe`, `step`, `cancel`, `clearTask`, `getMode`, `resume` and the event `onModeChange`. The native view `AgentBrowser` with the prop `dataStoreId`. TypeScript: `AgentBrowserModule`, `AgentBrowserView`, `AgentBrowserNativeModule`, `AgentBrowserViewProps`.

- [ ] **Step 1: Write the module config and the podspec**

`modules/agent-browser/expo-module.config.json`:

```json
{
  "platforms": ["apple"],
  "apple": {
    "modules": ["AgentBrowserModule"]
  }
}
```

`modules/agent-browser/ios/AgentBrowser.podspec`:

```ruby
Pod::Spec.new do |s|
  s.name           = 'AgentBrowser'
  s.version        = '0.1.0'
  s.summary        = 'Kyaloon agent browser (node 12)'
  s.description    = 'The in-app WKWebView browser that the Kyaloon buying agent drives.'
  s.author         = 'Kyaloon'
  s.homepage       = 'https://kyaloon.in'
  s.license        = { type: 'UNLICENSED' }
  s.platforms      = { :ios => '17.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'WebKit'

  # The adapter files, plus the plain Swift core. The check program and the tests stay out.
  s.source_files = [
    '*.swift',
    'Core/Sources/AgentBrowserLogic/**/*.swift',
    'Core/Sources/AgentBrowserWebKit/**/*.swift',
  ]
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
```

In the pod, every Swift file compiles into one module, so the `#if canImport(AgentBrowserLogic)` imports in the WebKit files are skipped there.

- [ ] **Step 2: Write the adapter and the view**

`modules/agent-browser/ios/AgentBrowserModule.swift`:

```swift
import ExpoModulesCore

/// The Expo adapter of the agent browser (spec section 3). Every method takes one JSON
/// string and returns one JSON envelope. The work runs on a background queue, because the
/// step runner blocks while it waits for WebKit on the main thread.
public final class AgentBrowserModule: Module {
  private static let work = DispatchQueue(label: "app.kyaloon.agent-browser", qos: .userInitiated, attributes: .concurrent)

  public func definition() -> ModuleDefinition {
    Name("AgentBrowser")

    Events("onModeChange")

    OnCreate {
      AgentBrowserController.modeListener = { [weak self] mode in
        self?.sendEvent("onModeChange", ["mode": mode.rawValue])
      }
    }

    AsyncFunction("configureTask") { (json: String) -> String in Self.withBridge { $0.configureTask(json) } }
      .runOnQueue(Self.work)
    AsyncFunction("loadUrl") { (json: String) -> String in Self.withBridge { $0.loadUrl(json) } }
      .runOnQueue(Self.work)
    AsyncFunction("observe") { (json: String) -> String in Self.withBridge { $0.observe(json) } }
      .runOnQueue(Self.work)
    AsyncFunction("step") { (json: String) -> String in Self.withBridge { $0.step(json) } }
      .runOnQueue(Self.work)
    AsyncFunction("cancel") { (json: String) -> String in Self.withBridge { $0.cancel(json) } }
      .runOnQueue(Self.work)
    AsyncFunction("clearTask") { (json: String) -> String in Self.withBridge { $0.clearTask(json) } }
      .runOnQueue(Self.work)
    AsyncFunction("getMode") { () -> String in Self.withBridge { $0.getMode() } }
      .runOnQueue(Self.work)
    AsyncFunction("resume") { () -> String in
      DispatchQueue.main.sync { AgentBrowserController.current?.resume() }
      return Self.withBridge { $0.getMode() }
    }
    .runOnQueue(Self.work)

    View(AgentBrowserView.self) {
      Prop("dataStoreId") { (view: AgentBrowserView, id: String) in
        view.setDataStoreId(id)
      }
    }
  }

  private static func withBridge(_ body: (BrowserBridge) -> String) -> String {
    let bridge = DispatchQueue.main.sync { AgentBrowserController.current?.bridge }
    guard let bridge else { return BrowserBridge.error(.noView) }
    return body(bridge)
  }
}
```

`modules/agent-browser/ios/AgentBrowserView.swift`:

```swift
import ExpoModulesCore

/// The React Native view that hosts the browser. The `dataStoreId` prop picks the
/// per-user data store (spec section 6.1). The first valid ID attaches the browser.
public final class AgentBrowserView: ExpoView {
  private var attachedId: UUID?

  func setDataStoreId(_ id: String) {
    guard let uuid = UUID(uuidString: id), uuid != attachedId else { return }
    attachedId = uuid
    AgentBrowserController.controller(for: uuid).attach(to: self)
  }
}
```

- [ ] **Step 3: Write the TypeScript entry**

`modules/agent-browser/index.ts`:

```ts
// Node 12: the native agent browser (Swift, modules/agent-browser/ios).
// App code uses the typed client in src/agent/browser/agentBrowser.ts, not these raw methods.
import { requireNativeModule, requireNativeView } from 'expo'
import type { ViewProps } from 'react-native'
import type { AgentBrowserNative } from '@/agent/browser/agentBrowser'

export interface AgentBrowserNativeModule extends AgentBrowserNative {
  /** Gives control back to the agent. Returns the mode envelope. */
  resume(): Promise<string>
  addListener(event: 'onModeChange', listener: (event: { mode: string }) => void): { remove(): void }
}

export const AgentBrowserModule = requireNativeModule<AgentBrowserNativeModule>('AgentBrowser')

export type AgentBrowserViewProps = ViewProps & {
  /** A random UUID from SecureStore (src/agent/browser/dataStore.ts). Never the auth user ID. */
  dataStoreId: string
}

export const AgentBrowserView = requireNativeView<AgentBrowserViewProps>('AgentBrowser')
```

- [ ] **Step 4: Check autolinking, prebuild and build**

```bash
npx expo-modules-autolinking search --platform apple | grep -A2 agent-browser
npx expo prebuild --clean -p ios
grep -c "AgentBrowser" ios/Podfile.lock
npx expo run:ios
npm run typecheck
```

Expected: autolinking lists `agent-browser`, the Podfile.lock count is 1 or more, the app builds and opens on the simulator, and typecheck passes. `ios/` stays out of git (CNG).

- [ ] **Step 5: Commit**

```bash
git add modules/agent-browser
git commit -m "feat(agent-browser): add the Expo module, the native view and the TypeScript entry"
```

---

### Task 11 (needs Xcode): The developer screen and the device checks

**Files:**
- Create: `app/(dev)/browser-lab.tsx`

**Interfaces:**
- Consumes: `AgentBrowserModule`, `AgentBrowserView` (Task 10), `createAgentBrowser`, `AgentBrowserError` (Task 7), `buildLabContext`, `labTaskId`, `parseLabStep`, `loadDataStoreId` (Task 8).

- [ ] **Step 1: Write the screen**

`app/(dev)/browser-lab.tsx`:

```tsx
// Node 12 developer screen (spec section 12). Development builds only.
// Open it with: xcrun simctl openurl booted kyaloon://browser-lab
import { useEffect, useMemo, useState } from 'react'
import { ScrollView, Text, TextInput, View } from 'react-native'
import { Redirect } from 'expo-router'
import { Button } from 'heroui-native'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import type { NativeTaskContext } from '@/agent/agent-contracts'
import { AgentBrowserError, createAgentBrowser } from '@/agent/browser/agentBrowser'
import { loadDataStoreId } from '@/agent/browser/dataStore'
import { buildLabContext, labTaskId, parseLabStep } from '@/agent/browser/lab'
import { AgentBrowserModule, AgentBrowserView } from '../../modules/agent-browser'

export default function BrowserLab() {
  const [dataStoreId, setDataStoreId] = useState<string | null>(null)
  const [url, setUrl] = useState('https://blinkit.com/')
  const [actions, setActions] = useState('[{"type":"go_back"}]')
  const [context, setContext] = useState<NativeTaskContext | null>(null)
  const [mode, setMode] = useState('agent')
  const [output, setOutput] = useState('')
  const browser = useMemo(() => createAgentBrowser(AgentBrowserModule), [])

  useEffect(() => {
    void loadDataStoreId(SecureStore, () => Crypto.randomUUID()).then(setDataStoreId)
    const subscription = AgentBrowserModule.addListener('onModeChange', (event) => setMode(event.mode))
    return () => subscription.remove()
  }, [])

  if (!__DEV__) return <Redirect href="/" />

  async function run(label: string, body: () => Promise<unknown>) {
    try {
      setOutput(`${label}\n${JSON.stringify(await body(), null, 2)}`)
    } catch (error) {
      setOutput(`${label}\nerror: ${error instanceof AgentBrowserError ? error.code : String(error)}`)
    }
  }

  async function configureAndLoad() {
    const next = buildLabContext(url, { taskId: labTaskId(Math.random), executorId: Crypto.randomUUID() })
    if (next === null) {
      setOutput('Enter an https URL.')
      return
    }
    setContext(next)
    await run('configureTask + loadUrl', async () => {
      await browser.configureTask(next)
      const target = next.spec.targets[0]
      return browser.loadUrl({ task_id: next.task_id, request_id: Crypto.randomUUID(), url: target?.url ?? url, deadline_ms: 30000 })
    })
  }

  async function step() {
    if (context === null) {
      setOutput('Configure a task first.')
      return
    }
    const parsed = parseLabStep(actions, { taskId: context.task_id, toolUseId: `lab_${Date.now()}` })
    if (!parsed.ok) {
      setOutput(parsed.error)
      return
    }
    await run('step', () => browser.step(parsed.request))
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }}>{dataStoreId === null ? null : <AgentBrowserView dataStoreId={dataStoreId} style={{ flex: 1 }} />}</View>
      <ScrollView style={{ flex: 1, padding: 12 }} keyboardShouldPersistTaps="handled">
        <Text>Mode: {mode}</Text>
        <TextInput value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} style={{ borderWidth: 1, padding: 8, marginVertical: 6 }} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Button onPress={() => void configureAndLoad()}><Button.Label>Configure + load</Button.Label></Button>
          <Button onPress={() => context && void run('observe', () => browser.observe({ task_id: context.task_id, max_chars: 16000, deadline_ms: 3000 }))}>
            <Button.Label>Observe</Button.Label>
          </Button>
          <Button onPress={() => void run('resume', async () => AgentBrowserModule.resume())}><Button.Label>Resume agent</Button.Label></Button>
        </View>
        <TextInput value={actions} onChangeText={setActions} multiline autoCapitalize="none" autoCorrect={false} style={{ borderWidth: 1, padding: 8, marginVertical: 6, minHeight: 60 }} />
        <Button onPress={() => void step()}><Button.Label>Step</Button.Label></Button>
        <Text selectable style={{ fontFamily: 'Menlo', fontSize: 11, marginTop: 8 }}>{output}</Text>
      </ScrollView>
    </View>
  )
}
```

- [ ] **Step 2: Type check and run**

```bash
npm run typecheck && npm test
npx expo run:ios
xcrun simctl openurl booted kyaloon://browser-lab
```

Expected: typecheck and tests pass. The lab screen opens with the browser in the top half.

- [ ] **Step 3: Run the device checks**

Run each check on the simulator, then on a real iPhone (`npx expo run:ios --device`). Write the results in the PR.

| # | Do this | Expected |
|---|---|---|
| 1 | Configure + load `https://blinkit.com/` | `LoadUrlReply` with `ok: true`. The page line shows `host="blinkit.com"`. The Blinkit page shows in the browser. |
| 2 | Observe | A `PageSnapshot` with `[content] unavailable reason=loading` and the page title. |
| 3 | Step `[{"type":"click","ref":3}]` | `not_run`, reason `not_sent`, detail `runtime_unavailable`. |
| 4 | Load a second page by tapping a link, tap Resume agent, then step `[{"type":"go_back"}]` | `ok`. The browser shows the first page again. |
| 5 | Touch the page once | Mode changes to `user`. The touch still works on the page. |
| 6 | Step any action while the mode is `user` | Every result is `refused_user_control`. The page is `withheld`. |
| 7 | Tap Resume agent | Mode changes to `agent`. |
| 8 | Configure + load `https://blinkit.com/checkout` | error `scope_blocked`. The browser does not load the checkout page. |
| 9 | Configure + load `http://blinkit.com/` | The screen shows "Enter an https URL." |
| 10 | Close and open the app, then Configure + load Blinkit | Any Blinkit login stays (same data store ID). |

- [ ] **Step 4: Commit**

```bash
git add "app/(dev)/browser-lab.tsx"
git commit -m "feat(agent-browser): add the developer screen for the phase A device checks"
```
