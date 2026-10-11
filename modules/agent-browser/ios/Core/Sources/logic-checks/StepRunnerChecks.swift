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
    c.equal("cancel after start: action 0 is ok, the rest is aborted user_stop",
            reply.results.map { "\($0.status.rawValue)/\($0.reason ?? "")" },
            ["ok/", "aborted/user_stop", "aborted/user_stop"])
    c.equal("cancel: with no step running", runner.cancel(CancelRequest(taskId: Fixture.taskId, toolUseId: "tu_1")).state, "not_running")
  } catch { c.check("cancel", false, "\(error)") }

  do {
    let clock = FakeClock()
    let runtime = FakeRuntime()
    let runner = Fixture.runner(runtime: runtime, clock: clock)
    var cancelState = ""
    clock.onRead = { read in
      if read == 0 { cancelState = runner.cancel(CancelRequest(taskId: Fixture.taskId, toolUseId: "tu_1")).state }
    }
    let reply = try runner.step(Fixture.request([click, click]))
    c.equal("cancel before start says cancelled_before_start and runs nothing", cancelState, "cancelled_before_start")
    c.equal("cancel before start: the runtime is called 0 times", runtime.acted.count, 0)
    c.equal("cancel before start: every action is aborted user_stop",
            reply.results.map { "\($0.status.rawValue)/\($0.reason ?? "")" },
            ["aborted/user_stop", "aborted/user_stop"])
  } catch { c.check("cancel before start", false, "\(error)") }

  let clockReadsInOneStep: Int = {
    let clock = FakeClock()
    _ = try? Fixture.runner(clock: clock).step(Fixture.request([click]))
    return clock.reads
  }()
  c.check("cancel: a step of one action reads the clock at least 3 times", clockReadsInOneStep >= 3, "reads: \(clockReadsInOneStep)")

  for read in 0..<clockReadsInOneStep {
    do {
      let clock = FakeClock()
      let runtime = FakeRuntime()
      let runner = Fixture.runner(runtime: runtime, clock: clock)
      var cancelState = ""
      clock.onRead = { if $0 == read { cancelState = runner.cancel(CancelRequest(taskId: Fixture.taskId, toolUseId: "tu_1")).state } }
      let reply = try runner.step(Fixture.request([click]))
      let status = reply.results.first?.status
      let beforeStart = cancelState == "cancelled_before_start" && runtime.acted.isEmpty && status == .aborted
      let afterStart = cancelState == "stopping_after_current" && runtime.acted.count == 1 && status == .ok
      c.check("cancel at clock read \(read): the reply matches what ran", beforeStart || afterStart,
              "reply \(cancelState), runtime called \(runtime.acted.count) time(s), result \(status.map(\.rawValue) ?? "none")")
    } catch { c.check("cancel at clock read \(read)", false, "\(error)") }
  }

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

  let loadRequest = LoadUrlRequest(taskId: Fixture.taskId, requestId: "7c9e6679-7425-40de-944b-e07fc1f90ae7", url: Fixture.targetURL, deadlineMs: 10_000)

  do {
    let driver = FakeDriver()
    let runner = Fixture.runner(driver: driver)
    var held: StepReply?
    var rejected: BrowserError?
    let completed = driver.whileFirstLoadIsBlocked(start: { held = try? runner.step(Fixture.request([navigate])) }) {
      rejected = rejection { try runner.loadUrl(loadRequest) }
    }
    c.check("loadUrl: the probe ran while the step was in its load", completed)
    c.equal("loadUrl during a step is busy", rejected, .busy)
    c.equal("loadUrl: a busy loadUrl loads nothing", driver.loads.count, 1)
    c.equal("loadUrl: the step that held the runner finishes ok", held?.results.map(\.status), [.ok])
  }

  do {
    let driver = FakeDriver()
    let runtime = FakeRuntime()
    let runner = Fixture.runner(driver: driver, runtime: runtime)
    var loaded: LoadUrlReply?
    var rejected: BrowserError?
    let completed = driver.whileFirstLoadIsBlocked(start: { loaded = try? runner.loadUrl(loadRequest) }) {
      rejected = rejection { try runner.step(Fixture.request([click])) }
    }
    c.check("step: the probe ran while loadUrl was in its load", completed)
    c.equal("step during a loadUrl is busy", rejected, .busy)
    c.equal("step: a busy step runs no action", runtime.acted.count, 0)
    c.equal("step: the loadUrl that held the runner finishes ok", loaded?.ok, true)
    c.equal("step: the runner is free after the loadUrl", (try? runner.step(Fixture.request([click])))?.results.map(\.status), [.ok])
  }

  do {
    let driver = FakeDriver()
    let runner = Fixture.runner(driver: driver)
    var rejected: BrowserError?
    let completed = driver.whileFirstLoadIsBlocked(start: { _ = try? runner.loadUrl(loadRequest) }) {
      rejected = rejection { try runner.loadUrl(loadRequest) }
    }
    c.check("loadUrl: the probe ran while another loadUrl was in its load", completed)
    c.equal("loadUrl during a loadUrl is busy", rejected, .busy)
    c.equal("loadUrl: a busy loadUrl loads only once", driver.loads.count, 1)
  }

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
    runner.mode.set(.agent)
    driver.loadOutcome = .processTerminated
    let dead = try runner.loadUrl(LoadUrlRequest(taskId: Fixture.taskId, requestId: "7c9e6679-7425-40de-944b-e07fc1f90ae7", url: Fixture.targetURL, deadlineMs: 10_000))
    c.equal("loadUrl: a dead web process is process_terminated", dead.error, "process_terminated")
  } catch { c.check("loadUrl", false, "\(error)") }

  // 9. Contract I04: every result echoes the ref and the target_id of its action, for every status.
  echoChecks(c)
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
    runtime.outcome = RuntimeActResult(status: .noEffect, reason: "expect_failed")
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
