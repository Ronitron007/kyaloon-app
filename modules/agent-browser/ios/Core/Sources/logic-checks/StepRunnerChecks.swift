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
    runtime.outcome = .value(ActOutcome(status: .noEffect, reason: "expect_failed"))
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
  for (outcome, expected) in [
    (LoadOutcome.finished, "ok//"),
    (.timedOut, "ok//load_incomplete"),
    (.failed, "no_effect/no_change/load_failed"),
    (.processTerminated, "outcome_unknown/process_terminated/"),
  ] {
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
    c.equal("cancel after start says stopping_after_current", cancelState, "stopping_after_current")
    c.equal("cancel after start finishes action 0 and aborts the rest",
            reply.results.map { "\($0.status.rawValue)/\($0.reason ?? "")" }, ["ok/", "aborted/user_stop", "aborted/user_stop"])
    c.equal("cancel after start runs one action", runtime.acted.count, 1)
    c.equal("cancel: with no step running", runner.cancel(CancelRequest(taskId: Fixture.taskId, toolUseId: "tu_1")).state, "not_running")
  } catch { c.check("cancel after start", false, "\(error)") }

  do {
    let clock = FakeClock()
    let runtime = FakeRuntime()
    let runner = Fixture.runner(runtime: runtime, clock: clock)
    let readBeforeFirstAction = 2
    var cancelState = ""
    clock.onRead = { read in
      if read == readBeforeFirstAction { cancelState = runner.cancel(CancelRequest(taskId: Fixture.taskId, toolUseId: "tu_1")).state }
    }
    let reply = try runner.step(Fixture.request([click, click]))
    c.equal("cancel before start says cancelled_before_start", cancelState, "cancelled_before_start")
    c.equal("cancel before start runs nothing", runtime.acted.count, 0)
    c.equal("cancel before start aborts every action",
            reply.results.map { "\($0.status.rawValue)/\($0.reason ?? "")" }, ["aborted/user_stop", "aborted/user_stop"])
  } catch { c.check("cancel before start", false, "\(error)") }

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

  do {
    let driver = FakeDriver()
    let runner = Fixture.runner(driver: driver)
    let gate = driver.blockNextLoad()
    let stepDone = DispatchSemaphore(value: 0)
    let stepReply = Slot<Result<StepReply, Error>>()
    DispatchQueue(label: "logic-checks.step").async {
      stepReply.value = Result { try runner.step(Fixture.request([navigate])) }
      stepDone.signal()
    }
    c.check("loadUrl during a step: the step is inside its load", reached(gate.entered))
    c.equal("loadUrl during a step is busy", rejection { try runner.loadUrl(loadUrlRequest()) }, .busy)
    c.equal("loadUrl during a step loads nothing", driver.loads.count, 1)
    c.equal("cancel from another thread during an action says stopping_after_current",
            runner.cancel(CancelRequest(taskId: Fixture.taskId, toolUseId: "tu_1")).state, "stopping_after_current")
    gate.release.signal()
    c.check("loadUrl during a step: the step ends", reached(stepDone))
    c.equal("loadUrl during a step: the step finishes its load", try stepReply.value?.get().results.map(\.status), [.ok])
    c.check("loadUrl after a step loads", try runner.loadUrl(loadUrlRequest()).ok && driver.loads.count == 2)
  } catch { c.check("loadUrl during a step", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let runner = Fixture.runner(driver: driver)
    let gate = driver.blockNextLoad()
    let loadDone = DispatchSemaphore(value: 0)
    let loadReply = Slot<Result<LoadUrlReply, Error>>()
    DispatchQueue(label: "logic-checks.load").async {
      loadReply.value = Result { try runner.loadUrl(loadUrlRequest()) }
      loadDone.signal()
    }
    c.check("step during loadUrl: the load is in progress", reached(gate.entered))
    c.equal("step during loadUrl is busy", rejection { try runner.step(Fixture.request([navigate])) }, .busy)
    c.equal("cancel during loadUrl is not_running", runner.cancel(CancelRequest(taskId: Fixture.taskId, toolUseId: "tu_1")).state, "not_running")
    c.equal("step during loadUrl loads nothing", driver.loads.count, 1)
    gate.release.signal()
    c.check("step during loadUrl: the load ends", reached(loadDone))
    c.equal("step during loadUrl: the load finishes ok", try loadReply.value?.get().ok, true)
    c.equal("step after loadUrl runs", try runner.step(Fixture.request([navigate])).results.map(\.status), [.ok])
  } catch { c.check("step during loadUrl", false, "\(error)") }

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
    let ok = try runner.loadUrl(loadUrlRequest())
    c.check("loadUrl: the pinned target URL loads", ok.ok && driver.loads.count == 1)
    let other = try runner.loadUrl(loadUrlRequest(url: "https://blinkit.com/elsewhere"))
    c.equal("loadUrl: another URL is scope_blocked", other.error, "scope_blocked")
    let checkout = try runner.loadUrl(loadUrlRequest(url: "https://blinkit.com/checkout"))
    c.equal("loadUrl: a checkout target is refused", checkout.error, "scope_blocked")
    c.equal("loadUrl: a refused checkout loads nothing", driver.loads.count, 1)
    runner.mode.set(.user)
    let user = try runner.loadUrl(loadUrlRequest())
    c.equal("loadUrl: user mode is user_control", user.error, "user_control")
    runner.mode.set(.agent)
    driver.loadOutcome = .processTerminated
    let dead = try runner.loadUrl(loadUrlRequest())
    c.equal("loadUrl: a dead web process is process_terminated", dead.error, "process_terminated")
  } catch { c.check("loadUrl", false, "\(error)") }

  // 9. Contract I04: every result echoes the ref and the target_id of its action, for every status.
  echoChecks(c)

  runtimeStepChecks(c)
}

func line(_ result: ActionResult) -> String {
  "\(result.status.rawValue)/\(result.reason ?? "")/\(result.detail ?? "")"
}

func decodedRequest(_ actionsJSON: String, deadlineMs: Int = 30_000) throws -> StepRequest {
  try ContractCoding.decodeStep(#"{"task_id":"\#(Fixture.taskId)","tool_use_id":"tu_1","deadline_ms":\#(deadlineMs),"actions":[\#(actionsJSON)]}"#)
}

func challengeSignals(_ on: Bool) -> Signals {
  var signals = Signals()
  signals.challenge = on
  return signals
}

let productBefore = ActBefore(href: Fixture.targetURL, cartCount: 0, stage: "product")
let okClick = ActOutcome(status: .ok, detail: "method:pointer", before: productBefore)
let settledOk = SettleOutcome(result: .ok, ms: 412, stage: "product")
let readTextReply = runtimeGolden(ActOutcome.self, "act.read-text.json") ?? ActOutcome(status: .outcomeUnknown, reason: "invalid_result")

func runtimeStepChecks(_ c: Checker) {
  let click = ActionPayload(type: "click", ref: 3)
  let getText = ActionPayload(type: "get_text")
  let scroll = ActionPayload(type: "scroll")
  let navigate = ActionPayload(type: "navigate", targetId: "t1", url: Fixture.targetURL)

  do {
    let runtime = FakeRuntime()
    let runner = Fixture.runner(runtime: runtime)
    _ = try runner.step(Fixture.request([getText], deadlineMs: 25_000))
    c.equal("deadline: get_text gets 10 s when the step has 25 s left", runtime.deadlines.last, 10_000)
    _ = try runner.step(Fixture.request([getText], deadlineMs: 4_000))
    c.equal("deadline: get_text gets 4 s when the step has 4 s left", runtime.deadlines.last, 4_000)
    _ = try runner.step(Fixture.request([scroll]))
    c.equal("deadline: scroll gets 5 s from the registry", runtime.deadlines.last, 5_000)
    _ = try runner.step(Fixture.request([ActionPayload(type: "scroll_and_collect")]))
    c.equal("deadline: scroll_and_collect gets 30 s from the registry", runtime.deadlines.last, 30_000)
    let driver = FakeDriver()
    driver.forward = URL(string: "https://blinkit.com/")
    let native = Fixture.runner(driver: driver)
    _ = try native.step(Fixture.request([ActionPayload(type: "go_forward")]))
    _ = try native.step(Fixture.request([ActionPayload(type: "reload")]))
    c.equal("deadline: go_forward and reload get 15 s from the registry", [driver.forwards.last, driver.reloads.last], [15_000, 15_000])
  } catch { c.check("deadline: registry", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(settledOk)
    let runner = Fixture.runner(runtime: runtime)
    let request = try decodedRequest(#"{"type":"click","selector":".add","match":"ADD","expect":{"kind":"cart_count_delta","delta":1}},{"type":"scroll","direction":"down"}"#)
    let reply = try runner.step(request)
    let settle = runtime.settleCalls.first
    c.equal("settle: a click with expect settles once", runtime.settleCalls.count, 1)
    c.equal("settle: the settings go in the call", [settle?.pollMs, settle?.quietMs, settle?.capMs], [100, 300, 2_000])
    c.equal("settle: the raw action of the request goes in the call", settle?.rawAction, request.rawActions[0])
    c.check("settle: the raw action keeps selector, match and expect",
            settle.map { sameJSON($0.rawAction, #"{"type":"click","selector":".add","match":"ADD","expect":{"kind":"cart_count_delta","delta":1}}"#) } == true,
            settle?.rawAction ?? "no call")
    c.equal("settle: the before of the act reply goes in the call", settle?.before, productBefore)
    c.check("settle: the call deadline is longer than cap_ms", runtime.settleDeadlines.first.map { $0 > 2_000 && $0 < 30_000 } == true, "\(runtime.settleDeadlines)")
    c.equal("settle: both actions run after an ok settle", reply.results.map(\.status), [.ok, .ok])
    c.equal("settle: the runtime sees act, settle, act, observe", runtime.events, ["act", "settle", "act", "observe"])
  } catch { c.check("settle: call", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.settleLatencyMs = 5
    runtime.settleReply = .value(SettleOutcome(result: .ok, ms: 2_005, stage: "cart"))
    let reply = try Fixture.runner(runtime: runtime).step(Fixture.request([click, click]))
    c.equal("settle: a reply at cap_ms + 5 ms is a value, not a timeout", reply.results.map(line), ["ok//method:pointer", "not_run/after_stage_change/"])
    let late = try Fixture.runner(runtime: runtime).step(Fixture.request([click, click], deadlineMs: 2_000))
    c.equal("settle: with 2 s left in the step the reply still arrives, so its stage change stops the rest",
            late.results.map(line), ["ok//method:pointer", "not_run/after_stage_change/"])
    c.equal("settle: with 2 s left the cap leaves the margin inside the step", runtime.settleCalls.last?.capMs, 1_000)
    c.equal("settle: the call deadline never passes the step deadline", runtime.settleDeadlines.last, 2_000)
  } catch { c.check("settle: margin", false, "\(error)") }

  do {
    let clock = FakeClock()
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.onAct = { _ in clock.now += 1_000 }
    runtime.settleLatencyMs = 5
    runtime.settleReply = .value(SettleOutcome(result: .expectFailed, ms: 1_000, stage: "product"))
    let expectClick = #"{"type":"click","ref":3,"expect":{"kind":"cart_count_delta","delta":1}}"#
    let failed = try Fixture.runner(runtime: runtime, clock: clock).step(try decodedRequest(expectClick, deadlineMs: 3_000))
    c.equal("settle: with 1 s spent of a 3 s step a failed expect is still no_effect expect_failed", line(failed.results[0]), "no_effect/expect_failed/method:pointer")
    runtime.settleLatencyMs = 100_000
    let lost = try Fixture.runner(runtime: runtime, clock: clock).step(try decodedRequest(expectClick + "," + expectClick, deadlineMs: 3_000))
    c.equal("settle: a settle timeout on an action with expect is outcome_unknown deadline and stops the rest",
            lost.results.map(line), ["outcome_unknown/deadline/method:pointer", "not_run/after_failure/"])
    let plain = try Fixture.runner(runtime: runtime, clock: clock).step(Fixture.request([click], deadlineMs: 3_000))
    c.equal("settle: a settle timeout on an action without expect keeps the action ok", line(plain.results[0]), "ok//method:pointer")
    runtime.onAct = { _ in clock.now += 1_500 }
    let noTime = try Fixture.runner(runtime: runtime, clock: clock).step(try decodedRequest(expectClick, deadlineMs: 1_000))
    c.equal("settle: no time left to check an expect is outcome_unknown deadline", line(noTime.results[0]), "outcome_unknown/deadline/method:pointer")
  } catch { c.check("settle: inside the step deadline", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(settledOk)
    let runner = Fixture.runner(runtime: runtime)
    _ = try runner.step(try decodedRequest(#"{"type":"click","ref":3,"settle":"skip"}"#))
    c.equal("settle: settle skip makes no settle call", runtime.settleCalls.count, 0)
    _ = try runner.step(Fixture.request([getText]))
    c.equal("settle: a read action (registry settle none) makes no settle call", runtime.settleCalls.count, 0)
    _ = try runner.step(Fixture.request([scroll]))
    c.equal("settle: a scroll (registry settle none) makes no settle call", runtime.settleCalls.count, 0)
    runtime.outcome = .value(ActOutcome(status: .notRun, reason: "covered", refHint: 300_213))
    _ = try runner.step(Fixture.request([click]))
    c.equal("settle: an action that did not run is not settled", runtime.settleCalls.count, 0)
  } catch { c.check("settle: skip", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(settledOk)
    runtime.onAct = { _ in driver.documentCounter += 1 }
    let reply = try Fixture.runner(driver: driver, runtime: runtime).step(Fixture.request([click, getText]))
    c.equal("settle: after a navigation commit inside the action the cap is 5 s", runtime.settleCalls.first?.capMs, 5_000)
    c.equal("settle: a click that navigated is ok and the rest is after_navigation", reply.results.map(line), ["ok//method:pointer", "not_run/after_navigation/"])
  } catch { c.check("settle: navigation cap", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let runtime = FakeRuntime()
    runtime.settleReply = .value(SettleOutcome(result: .ok, ms: 900, stage: "product"))
    driver.onLoad = { driver.documentCounter += 1 }
    let reply = try Fixture.runner(driver: driver, runtime: runtime).step(Fixture.request([navigate]))
    c.equal("settle: a navigate settles on the new document with the navigation cap", runtime.settleCalls.first?.capMs, 5_000)
    c.equal("settle: a navigate settles without a before", runtime.settleCalls.first.map { $0.before == nil }, true)
    c.equal("settle: the navigate stays ok", reply.results[0].status, .ok)
  } catch { c.check("settle: navigate", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(SettleOutcome(result: .expectFailed, ms: 2_000, stage: "product"))
    let reply = try Fixture.runner(runtime: runtime).step(Fixture.request([click, click, getText]))
    c.equal("settle: expect_failed makes the action no_effect and the rest after_failure",
            reply.results.map(line), ["no_effect/expect_failed/method:pointer", "not_run/after_failure/", "not_run/after_failure/"])
    c.equal("settle: nothing runs after expect_failed", runtime.calls.count, 1)
  } catch { c.check("settle: expect_failed", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(SettleOutcome(result: .ok, ms: 300, stage: "cart"))
    let reply = try Fixture.runner(runtime: runtime).step(Fixture.request([click, click]))
    c.equal("settle: a stage change keeps the action ok and stops the rest with after_stage_change",
            reply.results.map(line), ["ok//method:pointer", "not_run/after_stage_change/"])
    c.equal("settle: nothing runs after a stage change", runtime.calls.count, 1)
  } catch { c.check("settle: stage change", false, "\(error)") }

  do {
    let clock = FakeClock()
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(settledOk)
    runtime.onAct = { _ in clock.now += 1_000 }
    runtime.onSettle = { _ in clock.now += 412 }
    let reply = try Fixture.runner(runtime: runtime, clock: clock).step(Fixture.request([click, click]))
    c.equal("timings: act_ms counts the actions and settle_ms the settles", [reply.timings.actMs, reply.timings.settleMs], [2_000, 824])
    c.equal("timings: a result's ms is its action time without the settle", reply.results.map(\.ms), [1_000, 1_000])
  } catch { c.check("timings", false, "\(error)") }

  do {
    let clock = FakeClock()
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(SettleOutcome(result: .challenge, ms: 1_830, stage: "challenge"))
    runtime.signalsReplies = [true, true, true, false].map { .value(challengeSignals($0)) }
    let reply = try Fixture.runner(runtime: runtime, clock: clock).step(Fixture.request([click, click]))
    c.equal("bot check: the step polls signals until the challenge clears", runtime.signalsCalls, 4)
    c.equal("bot check: the action is ok with detail challenge_wait", line(reply.results[0]), "ok//challenge_wait")
    c.equal("bot check: the wait pauses one poll between polls", clock.pauses, [100, 100, 100])
    c.equal("bot check: settle_ms includes the wait", reply.timings.settleMs, 300)
    c.equal("bot check: the challenge stage stops the rest with after_stage_change", line(reply.results[1]), "not_run/after_stage_change/")
  } catch { c.check("bot check: clears", false, "\(error)") }

  do {
    let clock = FakeClock()
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(SettleOutcome(result: .challenge, ms: 1_830, stage: "challenge"))
    runtime.signalsReplies = [.value(challengeSignals(true))]
    runtime.observeReply = .value(productParts())
    runtime.observeReplyAfterMs = 50
    let start = clock.now
    let reply = try Fixture.runner(runtime: runtime, clock: clock).step(Fixture.request([click], deadlineMs: 30_000))
    let pastDeadline = clock.now - (start + 30_000) + (runtime.observeDeadlines.last ?? 0)
    c.check("bot check: a challenge that never clears ends with its final observe at most 60 s past the step deadline",
            (60_000...60_100).contains(pastDeadline), "\(pastDeadline) ms past the deadline")
    c.equal("bot check: after a full wait the final observe gets the read call time", runtime.observeDeadlines.last, 10_000)
    c.equal("bot check: after a full wait the page is a real observation", [reply.page.stage, reply.page.observationMeta.fallback ?? "none"], ["product", "none"])
    c.equal("bot check: a challenge that never clears leaves the action ok with challenge_wait", line(reply.results[0]), "ok//challenge_wait")
    c.check("bot check: a challenge that never clears is polled for the whole wait", runtime.signalsCalls >= 600, "\(runtime.signalsCalls) polls")
    c.check("bot check: settle_ms carries the whole wait", reply.timings.settleMs >= 60_000, "\(reply.timings.settleMs) ms")
  } catch { c.check("bot check: never clears", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(SettleOutcome(result: .challenge, ms: 1_830, stage: "challenge"))
    runtime.signalsReplies = [.value(challengeSignals(true))]
    let runner = Fixture.runner(runtime: runtime)
    runtime.onSignals = { count in if count == 2 { runner.activity.set(active: false) } }
    let reply = try runner.step(Fixture.request([click, click]))
    c.equal("bot check: the wait ends when the app leaves the foreground", runtime.signalsCalls, 2)
    c.equal("bot check: a wait that the background ends follows the background rule",
            reply.results.map(line), ["outcome_unknown/app_backgrounded/", "not_run/after_failure/app_background"])
  } catch { c.check("bot check: background", false, "\(error)") }

  for reply in [RuntimeReply<ActOutcome>.invalid, .timedOut] {
    do {
      let driver = FakeDriver()
      let runtime = FakeRuntime()
      runtime.outcome = reply
      runtime.onAct = { _ in driver.documentCounter += 1 }
      let results = try Fixture.runner(driver: driver, runtime: runtime).step(Fixture.request([click, getText, scroll])).results
      c.equal("navigation during act: \(describe(reply)) with a new document is ok and the rest is after_navigation",
              results.map(line), ["ok//", "not_run/after_navigation/", "not_run/after_navigation/"])
      c.equal("navigation during act: \(describe(reply)) settles with the navigation cap and no before",
              runtime.settleCalls.first.map { [$0.capMs, $0.before == nil ? 1 : 0] }, [5_000, 1])
    } catch { c.check("navigation during act: \(describe(reply))", false, "\(error)") }
  }

  for reply in [RuntimeReply<ActOutcome>.invalid, .timedOut] {
    for action in [ActionPayload(type: "hover", ref: 3), ActionPayload(type: "scroll"), ActionPayload(type: "scroll_to_text"), ActionPayload(type: "wait_for")] {
      do {
        let driver = FakeDriver()
        let runtime = FakeRuntime()
        runtime.outcome = reply
        runtime.onAct = { _ in driver.documentCounter += 1 }
        let results = try Fixture.runner(driver: driver, runtime: runtime).step(Fixture.request([action, click])).results
        c.equal("navigation during act: a \(action.type) cut by a navigation (\(describe(reply))) is timeout deadline, and the rest is after_navigation",
                results.map(line), ["timeout/deadline/", "not_run/after_navigation/"])
      } catch { c.check("navigation during act: \(action.type)", false, "\(error)") }
    }
  }

  do {
    let driver = FakeDriver()
    let runtime = FakeRuntime()
    runtime.outcome = .timedOut
    runtime.onAct = { _ in driver.documentCounter += 1 }
    let results = try Fixture.runner(driver: driver, runtime: runtime).step(Fixture.request([getText, click])).results
    c.equal("navigation during act: a read that never came back is not ok, and the rest is after_navigation",
            results.map(line), ["timeout/deadline/", "not_run/after_navigation/"])
  } catch { c.check("navigation during act: read", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.outcome = .timedOut
    let runner = Fixture.runner(runtime: runtime)
    c.equal("timeout: a click that times out is outcome_unknown deadline", line(try runner.step(Fixture.request([click])).results[0]), "outcome_unknown/deadline/")
    c.equal("timeout: a get_text that times out is timeout deadline", line(try runner.step(Fixture.request([getText])).results[0]), "timeout/deadline/")
    c.equal("timeout: a hover that times out is timeout deadline", line(try runner.step(Fixture.request([ActionPayload(type: "hover", ref: 3)])).results[0]), "timeout/deadline/")
    runtime.outcome = .invalid
    c.equal("invalid: a click reply that fails to decode is outcome_unknown invalid_result", line(try runner.step(Fixture.request([click])).results[0]), "outcome_unknown/invalid_result/")
    runtime.outcome = .value(ActOutcome(status: .ok))
    c.equal("invalid: an ok get_text without a read is outcome_unknown invalid_result", line(try runner.step(Fixture.request([getText])).results[0]), "outcome_unknown/invalid_result/")
    runtime.outcome = .value(ActOutcome(status: .ok, read: ActRead(kind: "text", lines: ["x"])))
    c.equal("invalid: a read of another kind is outcome_unknown invalid_result", line(try runner.step(Fixture.request([ActionPayload(type: "get_readable")])).results[0]), "outcome_unknown/invalid_result/")
  } catch { c.check("timeout and invalid", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.outcome = .value(readTextReply)
    runtime.observeReply = .value(productParts())
    let chars = readTextReply.read?.lines.reduce(0) { $0 + $1.utf16.count } ?? -1
    let reply = try Fixture.runner(runtime: runtime).step(Fixture.request([getText]))
    c.equal("reads: a get_text read renders as a [read] block", observationLine(reply.page, "[read] "), "[read] index=0 kind=text chars=\(chars)")
    c.equal("reads: the page parts render around the read", observationLine(reply.page, "[content] "), "[content] items=14")
    c.equal("reads: the stage comes from the runtime", reply.page.stage, "product")
    let clicked = try Fixture.runner(runtime: runtime).step(Fixture.request([click]))
    c.equal("reads: a read on an action without a read kind is not rendered (contract I06)", observationLine(clicked.page, "[read] "), nil)
    runtime.observeReply = .notSent(detail: "runtime_unavailable")
    let withoutObserve = try Fixture.runner(runtime: runtime).step(Fixture.request([getText]))
    c.equal("reads: when observe fails the read block stays with content unavailable",
            [observationLine(withoutObserve.page, "[content] "), observationLine(withoutObserve.page, "[read] ")],
            ["[content] unavailable reason=loading", "[read] index=0 kind=text chars=\(chars)"])
    let driver = FakeDriver()
    driver.facts.terminated = true
    let dead = try Fixture.runner(driver: driver, runtime: runtime).step(Fixture.request([getText]))
    c.equal("reads: a dead web process keeps the read block with reason process_terminated",
            [observationLine(dead.page, "[content] "), observationLine(dead.page, "[read] "), dead.page.observationMeta.fallback],
            ["[content] unavailable reason=process_terminated", "[read] index=0 kind=text chars=\(chars)", "process_terminated"])
  } catch { c.check("reads", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let runtime = FakeRuntime()
    let reply = try Fixture.runner(driver: driver, runtime: runtime).step(Fixture.request([click]))
    c.equal("observe: a failed observe keeps the phase A snapshot", reply.page, ObservationBuilder.snapshot(driver.facts))
    driver.facts.terminated = true
    runtime.observeReply = .value(productParts())
    let dead = try Fixture.runner(driver: driver, runtime: runtime).step(Fixture.request([click]))
    c.equal("observe: a dead web process keeps the phase A process_terminated snapshot", dead.page, ObservationBuilder.snapshot(driver.facts))
    c.equal("observe: no runtime call on a dead web process", runtime.observeCalls.count, 1)
  } catch { c.check("observe: fallback", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let runner = Fixture.runner(driver: driver)
    let inScope = try runner.step(try decodedRequest(#"{"type":"navigate","url":"https://blinkit.com/prn/whey/prid/1"}"#)).results[0]
    c.equal("navigate url: a URL in scope loads", [line(inScope), "\(driver.loads.count)"], ["ok//", "1"])
    c.equal("navigate url: no target_id is echoed", inScope.targetId, nil)
    let outside = try runner.step(try decodedRequest(#"{"type":"navigate","url":"https://zeptonow.com/"}"#)).results[0]
    c.equal("navigate url: a host outside the scope is scope_blocked", line(outside), "scope_blocked/host_outside_scope/host")
    let checkout = try runner.step(try decodedRequest(#"{"type":"navigate","url":"https://blinkit.com/checkout"}"#)).results[0]
    c.equal("navigate url: a checkout route is commit_blocked", line(checkout), "commit_blocked/cart_cta/checkout_route")
    c.equal("navigate url: blocked navigates load nothing", driver.loads.count, 1)

    driver.forward = URL(string: "https://zeptonow.com/")
    c.equal("go_forward: a forward page outside the scope is scope_blocked",
            line(try runner.step(Fixture.request([ActionPayload(type: "go_forward")])).results[0]), "scope_blocked/host_outside_scope/forward_target")
    driver.forward = nil
    c.equal("go_forward: no forward page is no_history", line(try runner.step(Fixture.request([ActionPayload(type: "go_forward")])).results[0]), "not_run/no_history/")
    driver.forward = URL(string: "https://blinkit.com/cart")
    c.equal("go_forward: a forward page in scope loads", line(try runner.step(Fixture.request([ActionPayload(type: "go_forward")])).results[0]), "ok//")
    c.equal("go_forward: the driver went forward once", driver.forwards.count, 1)

    c.equal("reload: a product page reloads", line(try runner.step(Fixture.request([ActionPayload(type: "reload")])).results[0]), "ok//")
    c.equal("reload: the driver reloaded once", driver.reloads.count, 1)
    driver.facts.url = URL(string: "https://blinkit.com/checkout")
    c.equal("reload: a checkout page is stage_not_allowed", line(try runner.step(Fixture.request([ActionPayload(type: "reload")])).results[0]), "not_run/stage_not_allowed/reload_checkout")
    driver.facts.url = URL(string: "https://api.razorpay.com/v1/checkout/embedded")
    c.equal("reload: a payment page is stage_not_allowed", line(try runner.step(Fixture.request([ActionPayload(type: "reload")])).results[0]), "not_run/stage_not_allowed/reload_checkout")
    c.equal("reload: a refused reload does not call the driver", driver.reloads.count, 1)
  } catch { c.check("native navigation actions", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    let runner = Fixture.runner(runtime: runtime)
    runtime.onAct = { _ in runner.activity.set(active: false) }
    let reply = try runner.step(Fixture.request([click, click, getText]))
    c.equal("background: the running action is outcome_unknown app_backgrounded and the rest is after_failure app_background",
            reply.results.map(line), ["outcome_unknown/app_backgrounded/", "not_run/after_failure/app_background", "not_run/after_failure/app_background"])
    c.equal("background: nothing runs after the app leaves the foreground", runtime.calls.count, 1)
    c.equal("background: no observe while the app is inactive", runtime.observeCalls.count, 0)
    c.equal("background: the page falls back to loading", reply.page.observationMeta.fallback, "loading")
    let inactive = try runner.step(Fixture.request([click, click]))
    c.equal("background: a step that starts while inactive runs no action",
            inactive.results.map(line) + ["\(runtime.calls.count)"], ["not_run/not_sent/app_background", "not_run/after_failure/app_background", "1"])
    runtime.onAct = nil
    runner.activity.set(active: true)
    c.equal("background: actions run again after the app is active", try runner.step(Fixture.request([click])).results[0].status, .ok)
  } catch { c.check("background", false, "\(error)") }

  do {
    let clock = FakeClock()
    let driver = FakeDriver()
    driver.lastCommittedGet = URL(string: "https://blinkit.com/prn/whey/prid/2")
    let runner = Fixture.runner(driver: driver, runtime: FakeRuntime.silent(advancing: clock), clock: clock)
    var lines: [String] = []
    for _ in 0..<4 { lines.append(line(try runner.step(Fixture.request([click])).results[0])) }
    c.equal("dead tab: three timeouts inside 120 s only report the deadline", Array(lines.prefix(3)), Array(repeating: "outcome_unknown/deadline/", count: 3))
    c.equal("dead tab: after 120 s without an answer the action is no_response and the tab is rebuilt", lines[3], "outcome_unknown/no_response/tab_rebuilt")
    c.equal("dead tab: the tab is rebuilt once, on the last committed GET page", driver.rebuilds, [URL(string: "https://blinkit.com/prn/whey/prid/2")!])
    _ = try runner.step(Fixture.request([click]))
    c.equal("dead tab: the silence count restarts after a rebuild", driver.rebuilds.count, 1)
  } catch { c.check("dead tab: rebuild", false, "\(error)") }

  do {
    let clock = FakeClock()
    let driver = FakeDriver()
    driver.facts.url = URL(string: "https://blinkit.com/checkout")
    let runner = Fixture.runner(driver: driver, runtime: FakeRuntime.silent(advancing: clock), clock: clock)
    var last = ""
    for _ in 0..<4 { last = line(try runner.step(Fixture.request([click])).results[0]) }
    c.equal("dead tab: a checkout page is not rebuilt and the action says tab_unresponsive", last, "outcome_unknown/no_response/tab_unresponsive")
    c.equal("dead tab: no rebuild on a checkout page", driver.rebuilds, [])
  } catch { c.check("dead tab: checkout", false, "\(error)") }

  do {
    let clock = FakeClock()
    let driver = FakeDriver()
    let runtime = FakeRuntime.silent(advancing: clock)
    let answers: [RuntimeReply<ActOutcome>] = [.timedOut, .timedOut, .timedOut, .value(okClick), .timedOut, .timedOut, .timedOut]
    runtime.actReply = { _ in answers[runtime.calls.count - 1] }
    let runner = Fixture.runner(driver: driver, runtime: runtime, clock: clock)
    for _ in answers { _ = try runner.step(Fixture.request([click])) }
    c.equal("dead tab: an answer restarts the silence count", driver.rebuilds.count, 0)
  } catch { c.check("dead tab: reset", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.locateReply = .value(.rect(PageRect(x: 270, y: 471.5, width: 96, height: 36)))
    var highlights: [PageRect] = []
    let runner = Fixture.runner(runtime: runtime, onHighlight: { highlights.append($0) })
    _ = try runner.step(Fixture.request([click]))
    c.equal("highlight: a click highlights the locate rect", highlights, [PageRect(x: 270, y: 471.5, width: 96, height: 36)])
    c.equal("highlight: locate runs after an ok act, before the settle", Array(runtime.events.prefix(3)), ["act", "locate", "settle"])
    c.equal("highlight: the locate call carries the raw action and the ref base",
            [runtime.locateCalls.first?.rawAction, runtime.locateCalls.first.map { String($0.refBase) }], [Fixture.request([click]).rawActions[0], "300000"])
    _ = try runner.step(Fixture.request([scroll]))
    c.equal("highlight: a scroll is not highlighted", [highlights.count, runtime.locateCalls.count], [1, 1])
    for type in ["input_text", "select_option", "hover"] { _ = try runner.step(Fixture.request([ActionPayload(type: type, ref: 3)])) }
    c.equal("highlight: input_text, select_option and hover are highlighted", highlights.count, 4)
    _ = try runner.step(Fixture.request([ActionPayload(type: "press_key", ref: 3)]))
    _ = try runner.step(try decodedRequest(#"{"type":"press_key","key":"Enter","selector":"input"}"#))
    _ = try runner.step(Fixture.request([ActionPayload(type: "press_key")]))
    c.equal("highlight: a press_key with a ref or a selector is highlighted, one without is not", highlights.count, 6)
    runtime.locateReply = .value(.reason("hidden"))
    _ = try runner.step(Fixture.request([click]))
    c.equal("highlight: a locate reason draws nothing and the click still runs", [highlights.count, runtime.calls.count], [6, 9])
    runtime.locateReply = .value(.rect(PageRect(x: 270, y: 471.5, width: 96, height: 36)))
    runtime.outcome = .value(ActOutcome(status: .notRun, reason: "field_not_allowed"))
    let locates = runtime.locateCalls.count
    _ = try runner.step(Fixture.request([ActionPayload(type: "input_text", ref: 3)]))
    c.equal("highlight: a refused input_text makes no locate call and draws no box", [runtime.locateCalls.count - locates, highlights.count], [0, 6])
    let silent = FakeRuntime()
    silent.outcome = .value(okClick)
    silent.locateReply = .value(.rect(PageRect(x: 1, y: 2, width: 3, height: 4)))
    _ = try Fixture.runner(runtime: silent).step(Fixture.request([click]))
    c.equal("highlight: no locate call without a highlight callback", silent.locateCalls.count, 0)
  } catch { c.check("highlight", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.locateReply = .value(.rect(PageRect(x: 1, y: 2, width: 3, height: 4)))
    let runner = Fixture.runner(driver: driver, runtime: runtime, onHighlight: { _ in driver.documentCounter += 1 })
    let reply = try runner.step(Fixture.request([click, click]))
    c.equal("ref base: a commit after the ref base read stops the rest with after_navigation",
            reply.results.map(line), ["ok//method:pointer", "not_run/after_navigation/"])
    c.equal("ref base: locate and act carry the base of one counter read", [runtime.locateCalls.first?.refBase, runtime.calls.first?.refBase], [300_000, 300_000])
  } catch { c.check("ref base: one counter read", false, "\(error)") }

  do {
    let driver = FakeDriver()
    driver.documentCounter = 7
    let runtime = FakeRuntime()
    runtime.observeReply = .value(productParts())
    let runner = Fixture.runner(driver: driver, runtime: runtime)
    let snapshot = try runner.observe(ObserveRequest(taskId: Fixture.taskId, maxChars: 8_000, deadlineMs: 4_000))
    c.equal("observe: the call carries ref_base = documentCounter x 100000", runtime.observeCalls.first?.refBase, 700_000)
    c.equal("observe: the call carries the payment hosts of SitePolicy", runtime.observeCalls.first?.paymentHosts, SitePolicy.paymentHostSuffixes)
    c.equal("observe: the deadline is the request deadline capped at 10 s", runtime.observeDeadlines.first, 4_000)
    c.equal("observe: the snapshot is composed from the runtime parts", snapshot.stage, "product")
    _ = try runner.step(Fixture.request([click]))
    c.equal("observe: the end of a step observes with the same ref base", runtime.observeCalls.last?.refBase, 700_000)
    c.equal("observe: a step observe gets at most 10 s", runtime.observeDeadlines.last, 10_000)
    c.equal("observe: act gets the same ref base", runtime.calls.first?.refBase, 700_000)
    runner.mode.set(.user)
    let withheld = try runner.observe(ObserveRequest(taskId: Fixture.taskId, maxChars: 8_000, deadlineMs: 4_000))
    c.equal("observe: user mode withholds without a runtime call", [withheld.withheld, "\(runtime.observeCalls.count)"], ["user_control", "2"])
  } catch { c.check("observe: calls", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    let runner = Fixture.runner(runtime: runtime)
    for type in ["execute_js", "screenshot", "new_tab", "get_cookies", "answer_dialog"] {
      c.equal("phase: \(type) is not_run not_sent phase_unavailable", line(try runner.step(Fixture.request([ActionPayload(type: type)])).results[0]), "not_run/not_sent/phase_unavailable")
    }
    c.equal("phase: no runtime call for an action of a later phase", runtime.calls.count, 0)
    c.equal("phase: an unknown action type is invalid_action", line(try runner.step(Fixture.request([ActionPayload(type: "teleport")])).results[0]), "not_run/invalid_action/action_type")
  } catch { c.check("phase", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.observeReply = .value(budgetParts())
    runtime.outcome = .value(ActOutcome(status: .ok, read: ActRead(kind: "text", lines: fillerLines(20))))
    let reply = try Fixture.runner(runtime: runtime).step(Fixture.request([getText, getText]))
    let bytes = ContractCoding.encode(reply).utf8.count
    c.check("reply bytes: a step with two full reads and a full page stays within 61,440 bytes", bytes <= 61_440, "\(bytes) bytes")
    c.equal("reply bytes: both reads render", observationLines(reply.page).filter { $0.hasPrefix("[read] ") }.count, 2)
  } catch { c.check("reply bytes", false, "\(error)") }
}

/// True when each result has the ref of its action, and the target_id of a navigate action.
func echoesCall(_ reply: StepReply, _ actions: [ActionPayload]) -> Bool {
  reply.results.count == actions.count && zip(reply.results, actions).allSatisfy { result, action in
    result.ref == action.ref && result.targetId == (action.type == "navigate" ? action.targetId : nil)
  }
}

func echoChecks(_ c: Checker) {
  let navigate = ActionPayload(type: "navigate", targetId: "t1", url: Fixture.targetURL)
  let clicks = (3...6).map { ActionPayload(type: "click", ref: $0) }

  do {
    let runtime = FakeRuntime()
    runtime.outcome = .value(ActOutcome(status: .noEffect, reason: "expect_failed"))
    let actions = [clicks[0], clicks[1], navigate]
    let reply = try Fixture.runner(runtime: runtime).step(Fixture.request(actions))
    c.check("echo: results after a failure keep ref and target_id", echoesCall(reply, actions), ContractCoding.encode(reply.results))
  } catch { c.check("echo: after a failure", false, "\(error)") }

  do {
    let runner = Fixture.runner()
    runner.mode.set(.user)
    let actions = [clicks[0], navigate]
    let reply = try runner.step(Fixture.request(actions))
    c.check("echo: user mode results keep ref and target_id", echoesCall(reply, actions), ContractCoding.encode(reply.results))
  } catch { c.check("echo: user mode", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    let runner = Fixture.runner(runtime: runtime)
    runtime.onAct = { index in if index == 1 { runner.mode.set(.user) } }
    let reply = try runner.step(Fixture.request(clicks))
    c.check("echo: takeover results keep ref", echoesCall(reply, clicks), ContractCoding.encode(reply.results))
  } catch { c.check("echo: takeover", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    let runner = Fixture.runner(runtime: runtime)
    runtime.onAct = { index in
      if index == 0 { _ = runner.cancel(CancelRequest(taskId: Fixture.taskId, toolUseId: "tu_1")) }
    }
    let actions = Array(clicks.prefix(3))
    let reply = try runner.step(Fixture.request(actions))
    c.check("echo: cancelled results keep ref", echoesCall(reply, actions), ContractCoding.encode(reply.results))
  } catch { c.check("echo: cancel", false, "\(error)") }

  do {
    let clock = FakeClock()
    let runtime = FakeRuntime()
    runtime.onAct = { _ in clock.now += 20_000 }
    let actions = Array(clicks.prefix(3))
    let reply = try Fixture.runner(runtime: runtime, clock: clock).step(Fixture.request(actions, deadlineMs: 30_000))
    c.check("echo: step-deadline results keep ref", echoesCall(reply, actions), ContractCoding.encode(reply.results))
  } catch { c.check("echo: deadline", false, "\(error)") }
}

final class Slot<Value> {
  var value: Value?
}

func reached(_ gate: DispatchSemaphore) -> Bool {
  gate.wait(timeout: .now() + .seconds(5)) == .success
}

func loadUrlRequest(url: String = Fixture.targetURL) -> LoadUrlRequest {
  LoadUrlRequest(taskId: Fixture.taskId, requestId: "7c9e6679-7425-40de-944b-e07fc1f90ae7", url: url, deadlineMs: 10_000)
}
