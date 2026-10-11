import Foundation
import AgentBrowserLogic

func runtimePortChecks(_ c: Checker) {
  let click = ActionPayload(type: "click", ref: 3)
  let rawClick = #"{"ref":3,"type":"click"}"#
  let unavailable = UnavailableRuntime()
  let notSent = "not_sent/runtime_unavailable"
  c.equal("unavailable runtime: observe", describe(unavailable.observe(ObserveCall(refBase: 0, paymentHosts: []), deadlineMs: 10)), notSent)
  c.equal("unavailable runtime: act", describe(unavailable.act(ActCall(index: 0, action: click, rawAction: rawClick, refBase: 0), deadlineMs: 10)), notSent)
  c.equal("unavailable runtime: settle", describe(unavailable.settle(SettleCall(action: click, rawAction: rawClick, before: nil, pollMs: 100, quietMs: 300, capMs: 2_000), deadlineMs: 10)), notSent)
  c.equal("unavailable runtime: locate", describe(unavailable.locate(LocateCall(rawAction: rawClick, refBase: 0), deadlineMs: 10)), notSent)
  c.equal("unavailable runtime: signals", describe(unavailable.signals(deadlineMs: 10)), notSent)

  c.equal("runtime settings: standard has the plan's values", RuntimeSettings.standard,
          RuntimeSettings(pollMs: 100, quietMs: 300, settleCapMs: 2_000, settleCapAfterNavigationMs: 5_000, challengeWaitMs: 60_000, highlightMs: 600, readCallMs: 10_000))

  let rawSelectorClick = #"{"match":"ADD","selector":".add","type":"click"}"#
  let act = try? ActCall(index: 1, action: click, rawAction: rawSelectorClick, refBase: 300_000).bridgeObject()
  c.equal("act call object: the keys are index, action and ref_base", act.map { Set($0.keys) }, ["index", "action", "ref_base"])
  c.equal("act call object: index", act?["index"] as? Int, 1)
  c.equal("act call object: ref_base", act?["ref_base"] as? Int, 300_000)
  c.equal("act call object: the action is the raw JSON object", (act?["action"] as? [String: Any]).map(NSDictionary.init(dictionary:)),
          ["type": "click", "selector": ".add", "match": "ADD"] as NSDictionary)
  c.check("act call object: a raw action that is not JSON throws",
          rejectsCall { try ActCall(index: 0, action: click, rawAction: "{nope", refBase: 0).bridgeObject() } == .actionNotJSON)

  let before = ActBefore(href: "https://blinkit.com/prn/whey/prid/1", cartCount: 2, stage: "product")
  let settle = try? SettleCall(action: click, rawAction: rawClick, before: before, pollMs: 100, quietMs: 300, capMs: 2_000).bridgeObject()
  c.equal("settle call object: the keys are action, before, poll_ms, quiet_ms and cap_ms", settle.map { Set($0.keys) }, ["action", "before", "poll_ms", "quiet_ms", "cap_ms"])
  c.equal("settle call object: before has snake_case keys", (settle?["before"] as? [String: Any]).map(NSDictionary.init(dictionary:)),
          ["href": "https://blinkit.com/prn/whey/prid/1", "cart_count": 2, "stage": "product"] as NSDictionary)
  c.equal("settle call object: the times", [settle?["poll_ms"] as? Int, settle?["quiet_ms"] as? Int, settle?["cap_ms"] as? Int], [100, 300, 2_000])
  c.equal("settle call object: the action is the raw JSON object", (settle?["action"] as? [String: Any]).map(NSDictionary.init(dictionary:)), ["type": "click", "ref": 3] as NSDictionary)
  let settleWithoutBefore = try? SettleCall(action: click, rawAction: rawClick, before: nil, pollMs: 100, quietMs: 300, capMs: 2_000).bridgeObject()
  c.equal("settle call object: no before key without a before", settleWithoutBefore.map { Set($0.keys) }, ["action", "poll_ms", "quiet_ms", "cap_ms"])

  c.equal("observe call object: ref_base and payment_hosts", NSDictionary(dictionary: ObserveCall(refBase: 200_000, paymentHosts: ["razorpay.com", "payu.in"]).bridgeObject()),
          ["ref_base": 200_000, "payment_hosts": ["razorpay.com", "payu.in"]] as NSDictionary)
  let locate = try? LocateCall(rawAction: rawClick, refBase: 200_000).bridgeObject()
  c.equal("locate call object: the keys are action and ref_base", locate.map { Set($0.keys) }, ["action", "ref_base"])
  c.equal("locate call object: ref_base", locate?["ref_base"] as? Int, 200_000)

  for (reply, expected) in [
    (RuntimeReply<ActOutcome>.timedOut, "outcome_unknown/deadline/"),
    (.invalid, "outcome_unknown/invalid_result/"),
    (.notSent(detail: "runtime_version"), "not_run/not_sent/runtime_version"),
    (.value(ActOutcome(status: .noEffect, reason: "no_change", detail: "value_reverted")), "no_effect/no_change/value_reverted"),
    (.value(ActOutcome(status: .ok, detail: "method:pointer")), "ok//method:pointer"),
  ] {
    do {
      let runtime = FakeRuntime()
      runtime.outcome = reply
      let results = try Fixture.runner(runtime: runtime).step(Fixture.request([click, click])).results
      c.equal("runner: a runtime reply \(reply) is \(expected)", "\(results[0].status.rawValue)/\(results[0].reason ?? "")/\(results[0].detail ?? "")", expected)
      c.equal("runner: after \(expected) the rest is \(expected.hasPrefix("ok") ? "run" : "not_run after_failure")",
              "\(results[1].status.rawValue)/\(results[1].reason ?? "")", expected.hasPrefix("ok") ? "ok/" : "not_run/after_failure")
    } catch { c.check("runner: reply \(reply)", false, "\(error)") }
  }

  do {
    let runtime = FakeRuntime()
    runtime.outcome = .value(ActOutcome(status: .notRun, reason: "covered", refHint: 300_213))
    let result = try Fixture.runner(runtime: runtime).step(Fixture.request([click])).results[0]
    c.equal("runner: a covered reply carries its ref_hint", result.refHint, 300_213)
    c.equal("runner: a covered reply is not_run covered", "\(result.status.rawValue)/\(result.reason ?? "")", "not_run/covered")
  } catch { c.check("runner: ref_hint", false, "\(error)") }

  do {
    let driver = FakeDriver()
    driver.documentCounter = 3
    let runtime = FakeRuntime()
    let runner = Fixture.runner(driver: driver, runtime: runtime)
    let request = try ContractCoding.decodeStep(#"{"task_id":"\#(Fixture.taskId)","tool_use_id":"tu_1","deadline_ms":5000,"actions":[{"type":"click","selector":".add","match":"ADD"}]}"#)
    _ = try runner.step(request)
    c.equal("runner: act gets ref_base = documentCounter x 100000", runtime.calls.first?.refBase, 300_000)
    c.equal("runner: act gets the raw action text of the request", runtime.calls.first?.rawAction, request.rawActions[0])
    c.check("runner: the raw action keeps selector and match", runtime.calls.first.map { sameJSON($0.rawAction, #"{"type":"click","selector":".add","match":"ADD"}"#) } == true,
            runtime.calls.first?.rawAction ?? "no call")
    c.equal("runner: act gets its index", runtime.calls.first?.index, 0)
    _ = try runner.step(Fixture.request([click], deadlineMs: 30_000))
    c.equal("runner: act gets at most 10 s", runtime.deadlines.last, 10_000)
  } catch { c.check("runner: ref_base and raw action", false, "\(error)") }

  c.equal("StepRequest: a Swift-built request carries one raw action per action", Fixture.request([click, click]).rawActions.count, 2)
  c.check("StepRequest: a Swift-built raw action is the action's JSON", sameJSON(Fixture.request([click]).rawActions[0], rawClick), Fixture.request([click]).rawActions[0])
  let decoded = try? ContractCoding.decode(StepRequest.self, from: #"{"task_id":"t","tool_use_id":"u","deadline_ms":5000,"actions":[{"type":"click","ref":3},{"type":"go_back"}]}"#)
  c.equal("StepRequest: a plain decode carries one raw action per action", decoded?.rawActions.count, 2)
}

func describe<Value>(_ reply: RuntimeReply<Value>) -> String {
  switch reply {
  case .value: return "value"
  case .timedOut: return "timed_out"
  case .invalid: return "invalid"
  case .notSent(let detail): return "not_sent/\(detail)"
  }
}

func rejectsCall(_ body: () throws -> [String: Any]) -> RuntimeCallError? {
  do {
    _ = try body()
    return nil
  } catch {
    return error as? RuntimeCallError
  }
}
