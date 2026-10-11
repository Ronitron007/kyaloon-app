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
    let request = Fixture.request(actions)
    let reply = try! runner.step(request)
    // The request goes next to the reply, so the app test can check the reply against its call (contract I04).
    cases.append(("StepRequest.\(name).json", ContractCoding.encode(request)))
    cases.append(("StepReply.\(name).json", ContractCoding.encode(reply)))
  }

  let facts = PageFacts(url: URL(string: "https://blinkit.com/prn/whey/prid/1?x=1"), title: "Whey <Protein> {1 kg} | Blinkit", tabIndex: 0, tabCount: 1)
  cases.append(("PageSnapshot.basic.json", ContractCoding.encode(ObservationBuilder.snapshot(facts))))
  cases.append(("PageSnapshot.withheld.json", ContractCoding.encode(ObservationBuilder.withheld(facts))))
  cases.append(("PageSnapshot.no-page.json", ContractCoding.encode(ObservationBuilder.snapshot(PageFacts(url: nil, title: "")))))
  var dead = facts
  dead.terminated = true
  cases.append(("PageSnapshot.terminated.json", ContractCoding.encode(ObservationBuilder.snapshot(dead))))
  cases.append(("PageSnapshot.runtime-product.json", ContractCoding.encode(ObservationComposer.compose(facts: productFacts, parts: productParts(), reads: []))))
  cases.append(("PageSnapshot.runtime-budget.json", ContractCoding.encode(ObservationComposer.compose(facts: composerFacts, parts: budgetParts(), reads: []))))
  cases.append(("PageSnapshot.runtime-fallback.json", ContractCoding.encode(ObservationComposer.compose(facts: composerFacts, parts: fallbackParts(), reads: []))))
  step("navigate-ok", [navigate])
  step("navigate-incomplete", [navigate]) { _, driver, _ in driver.loadOutcome = .timedOut }
  step("navigate-failed", [navigate]) { _, driver, _ in driver.loadOutcome = .failed }
  step("navigate-terminated", [navigate]) { _, driver, _ in
    driver.loadOutcome = .processTerminated
    driver.facts.terminated = true
  }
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
