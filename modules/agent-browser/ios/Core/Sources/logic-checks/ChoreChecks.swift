import Foundation
import AgentBrowserLogic

let choreNativeRead = #"{"ok":true,"value":{"active":true,"facts":{"challenge":false,"location_prompt":false,"login_stage":true,"login_wall":true,"modal_open":false,"otp_prompt":false,"payment_stage":false},"idle_ms":2600,"keyboard":false,"loading":false}}"#

func choreChecks(_ c: Checker) {
  let runtimeText = #"{"login_wall":true,"otp_prompt":false,"challenge":false,"location_prompt":false,"login_stage":true,"payment_stage":false,"modal_open":false}"#
  let presence = ChorePresence(idleMs: 2_600, active: true, keyboard: false, loading: false)
  let quiet: [String: Bool] = ["login_wall": false, "otp_prompt": false, "challenge": false, "location_prompt": false, "login_stage": false, "payment_stage": false, "modal_open": false]

  do {
    let runtime = FakeRuntime()
    runtime.choreReply = .value(quiet)
    let driver = FakeDriver()
    let runner = StepRunner(driver: driver, runtime: runtime, mode: ModeState(), clock: FakeClock())
    let user = runner.mode.set(.user)
    let read = try runner.readChore(presence)
    c.equal("chore: the read works in user mode with no task", read, ChoreRead(facts: quiet, presence: presence))
    c.equal("chore: the read keeps the mode and its generation", runner.mode.stamp, user)
    c.equal("chore: the runtime gets the payment hosts of the site policy", runtime.choreCalls, [ChoreCall(paymentHosts: SitePolicy.paymentHostSuffixes)])
    c.equal("chore: the runtime gets the read call deadline", runtime.choreDeadlines, [RuntimeSettings.standard.readCallMs])
    c.equal("chore: the read makes no other runtime call", runtime.events, ["chore"])
    c.equal("chore: the read keeps the document", driver.documentCounter, 3)
    c.equal("chore: the bridge object carries only the payment hosts", ChoreCall(paymentHosts: ["razorpay.com"]).bridgeObject().keys.sorted(), ["payment_hosts"])
    c.equal("chore: the bridge object carries the hosts unchanged", ChoreCall(paymentHosts: ["razorpay.com"]).bridgeObject()["payment_hosts"] as? [String], ["razorpay.com"])
  } catch { c.check("chore: read in user mode", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.choreReply = .value(try ContractCoding.decode([String: Bool].self, from: runtimeText))
    let bridge = BrowserBridge(runner: StepRunner(driver: FakeDriver(), runtime: runtime, mode: ModeState(), clock: FakeClock()))
    c.equal("chore: runtime facts pass through to the bridge reply with their names unchanged", bridge.readChore(presence), choreNativeRead)
  } catch { c.check("chore: facts pass through", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.choreReply = .value(["login_wall": true, "payment_stage": true])
    let bridge = BrowserBridge(runner: StepRunner(driver: FakeDriver(), runtime: runtime, mode: ModeState(), clock: FakeClock()))
    c.equal("chore: Swift checks no fact name and passes the facts as they are",
            bridge.readChore(ChorePresence(idleMs: 0, active: false, keyboard: true, loading: true)),
            #"{"ok":true,"value":{"active":false,"facts":{"login_wall":true,"payment_stage":true},"idle_ms":0,"keyboard":true,"loading":true}}"#)
  }

  let notValues: [(String, RuntimeReply<[String: Bool]>)] = [("timedOut", .timedOut), ("invalid", .invalid), ("notSent", .notSent(detail: "runtime_unavailable"))]
  for (name, reply) in notValues {
    let runtime = FakeRuntime()
    runtime.choreReply = reply
    let bridge = BrowserBridge(runner: StepRunner(driver: FakeDriver(), runtime: runtime, mode: ModeState(), clock: FakeClock()))
    c.equal("chore: the runtime reply \(name) is no_runtime", bridge.readChore(presence), #"{"error":"no_runtime","ok":false}"#)
  }
  c.equal("chore: an unavailable runtime is no_runtime",
          BrowserBridge(runner: StepRunner(driver: FakeDriver(), runtime: UnavailableRuntime(), mode: ModeState(), clock: FakeClock())).readChore(presence),
          #"{"error":"no_runtime","ok":false}"#)

  do {
    let runtime = FakeRuntime()
    runtime.choreReply = .value(quiet)
    let runner = Fixture.runner(runtime: runtime)
    var during: ChoreRead?
    var duringError: BrowserError?
    runtime.onAct = { _ in
      do { during = try runner.readChore(presence) } catch { duringError = error as? BrowserError }
    }
    let reply = try runner.step(Fixture.request([ActionPayload(type: "click", ref: 3)]))
    c.equal("chore: a read during a step answers", during, ChoreRead(facts: quiet, presence: presence))
    c.equal("chore: a read during a step is not busy", duringError, nil)
    c.equal("chore: the step around the read runs its action", reply.results.map(\.status), [.ok])
  } catch { c.check("chore: read during a step", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    runtime.choreReply = .value(quiet)
    let runner = Fixture.runner(runtime: runtime)
    var inner: StepReply?
    var innerError: BrowserError?
    runtime.onChore = { _ in
      do { inner = try runner.step(Fixture.request([ActionPayload(type: "click", ref: 3)])) } catch { innerError = error as? BrowserError }
      do { _ = try runner.observe(ObserveRequest(taskId: Fixture.taskId, maxChars: 8_000, deadlineMs: 5_000)) } catch { innerError = innerError ?? error as? BrowserError }
    }
    _ = try runner.readChore(presence)
    c.equal("chore: a step and an observe during a read are not busy", innerError, nil)
    c.equal("chore: the step during a read runs its action", inner?.results.map(\.status), [.ok])
  } catch { c.check("chore: step during a read", false, "\(error)") }

  do {
    let clock = FakeClock()
    let driver = FakeDriver()
    let runtime = FakeRuntime.silent(advancing: clock)
    runtime.choreReply = .timedOut
    let runner = Fixture.runner(driver: driver, runtime: runtime, clock: clock)
    _ = try? runner.readChore(presence)
    clock.now += 200_000
    let result = try runner.step(Fixture.request([ActionPayload(type: "click", ref: 3)])).results[0]
    c.equal("chore: a silent read does not start the dead tab count", [result.status.rawValue, result.reason ?? ""], ["outcome_unknown", "deadline"])
    c.equal("chore: a silent read rebuilds no tab", driver.rebuilds, [])
  } catch { c.check("chore: silent read", false, "\(error)") }

  do {
    let clock = FakeClock()
    let driver = FakeDriver()
    let runtime = FakeRuntime.silent(advancing: clock)
    runtime.choreReply = .value(quiet)
    let runner = Fixture.runner(driver: driver, runtime: runtime, clock: clock)
    for _ in 0..<3 { _ = try runner.step(Fixture.request([ActionPayload(type: "click", ref: 3)])) }
    _ = try runner.readChore(presence)
    let result = try runner.step(Fixture.request([ActionPayload(type: "click", ref: 3)])).results[0]
    c.equal("chore: an answered read does not restart the dead tab count", [result.status.rawValue, result.reason ?? ""], ["outcome_unknown", "no_response"])
  } catch { c.check("chore: answered read", false, "\(error)") }
}

func presenceChecks(_ c: Checker) {
  let presence = Presence(nowMs: 1_000)
  c.equal("presence: idle counts from the start", presence.idleMs(nowMs: 4_000), 3_000)
  presence.stamp(nowMs: 3_500)
  c.equal("presence: an activity restarts the idle time", presence.idleMs(nowMs: 4_000), 500)
  presence.stamp(nowMs: 2_000)
  c.equal("presence: an older stamp does not move the newest activity back", presence.idleMs(nowMs: 4_000), 500)
  c.equal("presence: idle is never negative", presence.idleMs(nowMs: 3_000), 0)
  c.equal("presence: the keyboard starts down", presence.keyboard, false)

  c.equal("presence: quiet at the minimum idle", presence.quiet(minIdleMs: 2_500, nowMs: 6_000, active: true), true)
  c.equal("presence: not quiet below the minimum idle", presence.quiet(minIdleMs: 2_500, nowMs: 5_999, active: true), false)
  c.equal("presence: not quiet with the scene inactive", presence.quiet(minIdleMs: 2_500, nowMs: 9_000, active: false), false)
  presence.set(keyboard: true)
  c.equal("presence: the keyboard flag follows a show", presence.keyboard, true)
  c.equal("presence: not quiet with the keyboard up", presence.quiet(minIdleMs: 2_500, nowMs: 9_000, active: true), false)
  presence.set(keyboard: false)
  c.equal("presence: quiet again with the keyboard down", presence.quiet(minIdleMs: 2_500, nowMs: 9_000, active: true), true)
}
