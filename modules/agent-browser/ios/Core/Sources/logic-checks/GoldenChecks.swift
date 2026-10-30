import Foundation
import AgentBrowserLogic

let goldenDirectory = URL(fileURLWithPath: #filePath)
  .deletingLastPathComponent()
  .deletingLastPathComponent()
  .deletingLastPathComponent()
  .deletingLastPathComponent()
  .deletingLastPathComponent()
  .appendingPathComponent("golden")

func goldenCases() -> [(file: String, json: String)] {
  let navigate = ActionPayload(type: "navigate", targetId: "t1", url: Fixture.targetURL)
  let click = ActionPayload(type: "click", ref: 3)
  var cases: [(String, String)] = []

  func step(_ name: String, _ actions: [ActionPayload], dialogs: DialogPort? = nil, tabs: Bool = false, scripts: ScriptPort? = nil, setup: (StepRunner, FakeDriver, FakeRuntime) -> Void = { _, _, _ in }) {
    let driver = FakeDriver()
    let runtime = FakeRuntime()
    let runner = Fixture.runner(driver: driver, runtime: runtime, dialogs: dialogs, tabs: tabs ? driver : nil, scripts: scripts)
    setup(runner, driver, runtime)
    let request = Fixture.request(actions)
    let reply = try! runner.step(request)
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
  cases.append(("PageSnapshot.dialog-confirm.json", ContractCoding.encode(ObservationComposer.compose(facts: cartFacts, dialog: removeConfirm, stage: "cart", reads: []))))
  step("navigate-ok", [navigate])
  step("navigate-incomplete", [navigate]) { _, driver, _ in driver.loadOutcome = .timedOut }
  step("navigate-failed", [navigate]) { _, driver, _ in driver.loadOutcome = .failed }
  step("navigate-terminated", [navigate]) { _, driver, _ in
    driver.loadOutcome = .processTerminated
    driver.facts.terminated = true
  }
  step("checkout-blocked", [ActionPayload(type: "navigate", targetId: "t2", url: "https://blinkit.com/checkout")])
  step("page-action-unavailable", [click, navigate]) { _, _, runtime in
    runtime.outcome = .notSent(detail: "runtime_unavailable")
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

  let getText = ActionPayload(type: "get_text")
  let clickWithExpect = try! ContractCoding.decode(ActionPayload.self, from: #"{"type":"click","ref":3,"expect":{"kind":"cart_count_delta","delta":1}}"#)
  step("navigate-url", [ActionPayload(type: "navigate", url: Fixture.targetURL)])
  step("forward-outside-scope", [ActionPayload(type: "go_forward")]) { _, driver, _ in driver.forward = URL(string: "https://zeptonow.com/") }
  step("reload-checkout", [ActionPayload(type: "reload")]) { _, driver, _ in driver.facts.url = URL(string: "https://blinkit.com/checkout") }
  step("read-text", [getText, click]) { _, _, runtime in
    runtime.actReply = { call in .value(call.index == 0 ? readTextReply : okClick) }
    runtime.observeReply = .value(productParts())
  }
  step("stage-change", [click, click]) { _, _, runtime in
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(SettleOutcome(result: .ok, ms: 300, stage: "cart"))
    runtime.observeReply = .value(productParts())
  }
  step("expect-failed", [clickWithExpect, getText]) { _, _, runtime in
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(SettleOutcome(result: .expectFailed, ms: 2_000, stage: "product"))
    runtime.observeReply = .value(productParts())
  }
  step("challenge-wait", [click]) { _, _, runtime in
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(SettleOutcome(result: .challenge, ms: 1_830, stage: "challenge"))
    runtime.signalsReplies = [true, false].map { .value(challengeSignals($0)) }
    runtime.observeReply = .value(productParts())
  }
  step("click-navigates", [click, getText]) { _, driver, runtime in
    runtime.outcome = .invalid
    runtime.onAct = { _ in driver.documentCounter += 1 }
    runtime.observeReply = .value(productParts())
  }
  step("app-background", [click, click]) { runner, _, runtime in
    runtime.outcome = .value(okClick)
    runtime.onAct = { _ in runner.activity.set(active: false) }
  }
  step("phase-unavailable", [ActionPayload(type: "screenshot"), click])

  let pending = FakeDialogs()
  step("answer-dialog", [answerDialog(false), click], dialogs: pending) { _, _, runtime in
    pending.open(removeConfirm)
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(settledOk)
    runtime.observeReply = .value(productParts())
  }
  step("no-dialog", [answerDialog(true)], dialogs: FakeDialogs())
  let opened = FakeDialogs()
  step("after-dialog", [click, click], dialogs: opened) { runner, _, runtime in
    runtime.observeReply = .value(productParts())
    _ = try? runner.observe(ObserveRequest(taskId: Fixture.taskId, maxChars: 8_000, deadlineMs: 4_000))
    runtime.actReply = { _ in
      opened.open(removeConfirm)
      return .invalid
    }
  }
  let afterRead = FakeDialogs()
  step("dialog-after-read", [getText, click], dialogs: afterRead) { _, _, runtime in
    runtime.actReply = { call in
      guard call.index == 1 else { return .value(readTextReply) }
      afterRead.open(removeConfirm)
      return .invalid
    }
  }

  step("new-tab-url", [newTab(url: Fixture.targetURL)], tabs: true)
  step("new-tab-target", [newTab(targetId: "t1", url: Fixture.targetURL)], tabs: true)
  step("tab-limit", [newTab()], tabs: true) { _, driver, _ in
    driver.popup(razorpayCheckout, title: "Razorpay Checkout")
    driver.popup(razorpayCheckout, title: "Razorpay Checkout")
  }
  step("close-tab", [closeTab(1)], tabs: true) { _, driver, runtime in
    driver.popup(razorpayCheckout, title: "Razorpay Checkout")
    runtime.observeReply = .value(productParts())
  }
  step("tab-missing", [closeTab(2)], tabs: true)
  step("list-tabs", [ActionPayload(type: "list_tabs")], tabs: true) { _, driver, runtime in
    driver.popup(razorpayCheckout, title: "Razorpay Checkout")
    _ = driver.switchTab(to: 0)
    runtime.observeReply = .value(productParts())
  }

  let priceScript = executeJS("return { price_inr: 194, in_stock: true, sku: 'W2LB' }")
  step("script-ok", [priceScript], scripts: FakeScripts()) { _, _, runtime in
    runtime.observeReply = .value(productParts())
    runtime.settleReply = .value(settledOk)
  }
  let throwing = FakeScripts()
  throwing.runReply = .value(.threw)
  step("script-error", [priceScript, click], scripts: throwing) { _, _, runtime in runtime.observeReply = .value(productParts()) }
  let unknownStage = FakeScripts()
  unknownStage.probeReply = .value(ProbeReply(stage: "unknown", secretFocused: false, href: Fixture.targetURL))
  step("script-stage", [executeJS("return document.title", world: "page")], scripts: unknownStage)
  let secretFocused = FakeScripts()
  secretFocused.probeReply = .value(ProbeReply(stage: "product", secretFocused: true, href: Fixture.targetURL))
  step("script-field", [priceScript], scripts: secretFocused) { _, _, runtime in runtime.observeReply = .value(productParts()) }
  let cutDialogs = FakeDialogs()
  let cutScripts = FakeScripts()
  cutScripts.runReply = .invalid
  cutScripts.onRun = { cutDialogs.open(removeConfirm) }
  step("script-dialog", [executeJS("document.querySelector('.remove').click(); return true"), click], dialogs: cutDialogs, scripts: cutScripts)
  let noReturn = FakeScripts()
  noReturn.runReply = .value(.returned(""))
  step("script-empty", [executeJS("document.title")], scripts: noReturn) { _, _, runtime in
    runtime.observeReply = .value(productParts())
    runtime.settleReply = .value(settledOk)
  }

  do {
    let clock = FakeClock()
    let deadRunner = Fixture.runner(runtime: FakeRuntime.silent(advancing: clock), clock: clock)
    let request = Fixture.request([click])
    var reply = try! deadRunner.step(request)
    for _ in 0..<3 { reply = try! deadRunner.step(request) }
    cases.append(("StepRequest.dead-tab.json", ContractCoding.encode(request)))
    cases.append(("StepReply.dead-tab.json", ContractCoding.encode(reply)))
  }

  cases.append(("registry/action-registry.json", ContractCoding.encode(ActionRegistry.rows)))

  let runner = Fixture.runner()
  let load = try! runner.loadUrl(loadUrlRequest())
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
      try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
      try? (json + "\n").write(to: url, atomically: true, encoding: .utf8)
    }
    let stored = (try? String(contentsOf: url, encoding: .utf8))?.trimmingCharacters(in: .newlines)
    c.equal("golden: \(file) matches the Swift output", stored, json)
  }
}
