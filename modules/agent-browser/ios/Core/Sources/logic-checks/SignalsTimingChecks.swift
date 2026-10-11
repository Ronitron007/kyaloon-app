import Foundation
import AgentBrowserLogic

func signalsTimingChecks(_ c: Checker) {
  let countdown = { (n: Int) in (1...n).reversed().map(Double.init) }
  let thirty = SignalsTiming.summarize(count: 30, notValues: 0, sampleMs: countdown(30))
  c.equal("timing: p50 of 30 samples is the 15th", thirty.p50Ms, 15)
  c.equal("timing: p95 of 30 samples is the 29th", thirty.p95Ms, 29)
  c.equal("timing: max of 30 samples", thirty.maxMs, 30)
  let fiveHundred = SignalsTiming.summarize(count: 500, notValues: 0, sampleMs: countdown(500))
  c.equal("timing: p50 of 500 samples is the 250th", fiveHundred.p50Ms, 250)
  c.equal("timing: p95 of 500 samples is the 475th", fiveHundred.p95Ms, 475)
  c.equal("timing: no samples gives no percentiles",
          SignalsTiming.summarize(count: 3, notValues: 3, sampleMs: []),
          SignalsTiming(count: 3, notValues: 3, p50Ms: nil, p95Ms: nil, maxMs: nil))
  c.equal("timing: the JSON keys that the lab reads",
          ContractCoding.encode(SignalsTiming(count: 1, notValues: 0, p50Ms: 1.5, p95Ms: 2, maxMs: 2)),
          #"{"count":1,"max_ms":2,"not_values":0,"p50_ms":1.5,"p95_ms":2}"#)

  do {
    let runtime = FakeRuntime()
    runtime.signalsReplies = [.value(Signals()), .timedOut, .value(Signals()), .notSent(detail: "runtime_version"), .value(Signals())]
    let runner = Fixture.runner(runtime: runtime)
    let timing = try runner.timeSignals(SignalsTimingRequest(count: 5))
    c.equal("timing: every call reaches the runtime", runtime.signalsCalls, 5)
    c.equal("timing: the count is the number of calls", timing.count, 5)
    c.equal("timing: a timed-out and a not-sent call are not values", timing.notValues, 2)
    c.check("timing: the percentiles come from the value calls and are ordered",
            timing.p50Ms != nil && timing.p50Ms! <= timing.p95Ms! && timing.p95Ms! <= timing.maxMs!, "\(timing)")
    c.equal("timing: a count of 0 is invalid_call", rejection { try runner.timeSignals(SignalsTimingRequest(count: 0)) }, .invalidCall)
    c.equal("timing: a count over 10000 is invalid_call", rejection { try runner.timeSignals(SignalsTimingRequest(count: 10_001)) }, .invalidCall)
  } catch { c.check("timing on the fake runtime", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    let runner = Fixture.runner(runtime: runtime)
    var inner: BrowserError?
    runtime.onAct = { _ in inner = rejection { try runner.timeSignals(SignalsTimingRequest(count: 1)) } }
    _ = try runner.step(Fixture.request([ActionPayload(type: "click", ref: 3)]))
    c.equal("timing: during a step it is busy", inner, .busy)
    c.equal("timing: during a step no signals call is made", runtime.signalsCalls, 0)
  } catch { c.check("timing during a step", false, "\(error)") }

  let bridge = BrowserBridge(runner: StepRunner(driver: FakeDriver(), runtime: UnavailableRuntime(), mode: ModeState(), clock: FakeClock()))
  c.equal("bridge: timeSignals needs no task and counts every unavailable call as not a value",
          bridge.timeSignals(#"{"count":3}"#), #"{"ok":true,"value":{"count":3,"not_values":3}}"#)
  c.equal("bridge: timeSignals with a count of 0 is invalid_call", bridge.timeSignals(#"{"count":0}"#), #"{"error":"invalid_call","ok":false}"#)
  c.equal("bridge: timeSignals with bad JSON is invalid_call", bridge.timeSignals("{nope"), #"{"error":"invalid_call","ok":false}"#)
}
