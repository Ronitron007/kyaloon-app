import Foundation
import AgentBrowserLogic

let scriptStages = ["search", "listing", "product", "cart", "login", "address", "slot", "payment", "confirmation", "challenge", "account", "unknown"]
let checkoutURL = URL(string: "https://blinkit.com/checkout")!

func executeJS(_ script: String? = "return document.title", world: String? = nil) -> ActionPayload {
  var action = ActionPayload(type: "execute_js")
  action.script = script
  action.world = world
  return action
}

func readTexts(_ page: PageSnapshot) -> [String] {
  let lines = observationLines(page)
  guard let start = lines.firstIndex(where: { $0.hasPrefix("[read] ") }) else { return [] }
  return Array(lines[(start + 1)...].prefix { $0.hasPrefix("  text ") })
}

func scriptChecks(_ c: Checker) {
  scriptGateChecks(c)
  scriptReadChecks(c)
  scriptSourceChecks(c)
  checkoutGuardChecks(c)
  scriptRunnerChecks(c)
  scriptErrorChecks(c)
  scriptGuardRunnerChecks(c)
}

private struct ScriptBench {
  let driver = FakeDriver()
  let runtime = FakeRuntime()
  let scripts = FakeScripts()
  let clock = FakeClock()
  let dialogs = FakeDialogs()
  let runner: StepRunner

  init() {
    runner = Fixture.runner(driver: driver, runtime: runtime, clock: clock, dialogs: dialogs, tabs: driver, scripts: scripts)
  }

  func step(_ actions: [ActionPayload], deadlineMs: Int = 30_000) throws -> StepReply {
    try runner.step(Fixture.request(actions, deadlineMs: deadlineMs))
  }
}

func scriptGateChecks(_ c: Checker) {
  let runs: [String: [ScriptWorld]] = [
    "login": [], "payment": [],
    "cart": [.isolated], "address": [.isolated], "slot": [.isolated], "unknown": [.isolated],
    "search": [.isolated, .page], "listing": [.isolated, .page], "product": [.isolated, .page],
    "confirmation": [.isolated, .page], "challenge": [.isolated, .page], "account": [.isolated, .page],
  ]
  c.equal("script: the stage table has one row for each stage of the contract", Set(ScriptGate.worldsByStage.keys), Set(scriptStages))
  for stage in scriptStages {
    for world in [ScriptWorld.isolated, .page] {
      do {
        let bench = ScriptBench()
        bench.scripts.probeReply = .value(ProbeReply(stage: stage, secretFocused: false, href: Fixture.targetURL))
        let reply = try bench.step([executeJS(world: world.rawValue)])
        let allowed = runs[stage]?.contains(world) == true
        c.equal("script: the stage table, \(stage) with world \(world.rawValue) \(allowed ? "runs" : "is not_run stage_not_allowed script_stage")",
                [line(reply.results[0]), "\(bench.scripts.runs.count)"],
                allowed ? ["ok//", "1"] : ["not_run/stage_not_allowed/script_stage", "0"])
      } catch { c.check("script: stage table \(stage) \(world)", false, "\(error)") }
    }
  }
  c.equal("script: a stage outside the table uses the unknown row",
          [ScriptGate.check(stage: "checkout", world: .isolated, secretFocused: false), ScriptGate.check(stage: "checkout", world: .page, secretFocused: false)],
          [.allow, .block(status: .notRun, reason: "stage_not_allowed", detail: "script_stage")])
  for world in [ScriptWorld.isolated, .page] {
    do {
      let bench = ScriptBench()
      bench.scripts.probeReply = .value(ProbeReply(stage: "product", secretFocused: true, href: Fixture.targetURL))
      let reply = try bench.step([executeJS(world: world.rawValue)])
      c.equal("script: a focused secret field refuses world \(world.rawValue) with not_run field_not_allowed secret_focused and runs no script",
              [line(reply.results[0]), "\(bench.scripts.runs.count)"], ["not_run/field_not_allowed/secret_focused", "0"])
    } catch { c.check("script: secret field \(world)", false, "\(error)") }
  }
}

func scriptReadChecks(_ c: Checker) {
  let read = ScriptRead.make(#"{"price_inr":194,"in_stock":true,"sku":"W2LB","html":"<b>x</b>"}"#)
  c.equal("script read: { and < are sanitized, and } stays", read, ActRead(kind: "script", lines: ["\u{FF5B}\"price_inr\":194,\"in_stock\":true,\"sku\":\"W2LB\",\"html\":\"\u{2039}b>x\u{2039}/b>\"}"]))
  c.equal("script read: a 16-digit card with spaces becomes {{secret}}",
          ScriptRead.make(#"{"card":"4111 1111 1111 1111"}"#).lines, ["\u{FF5B}\"card\":\"{{secret}}\"}"])
  let masked: [(String, String)] = [
    ("a 16-digit card with dashes", "4111-1111-1111-1111"),
    ("a bare 16-digit card number", "4111111111111111"),
    ("a 13-digit card that passes the Luhn check", "4222222222222"),
    ("a 19-digit card that passes the Luhn check", "6011000000000000001"),
    ("a 12-digit Aadhaar number that passes the Verhoeff check", "234123412346"),
    ("an Aadhaar number with spaces", "2341 2341 2346"),
  ]
  for (name, number) in masked {
    c.equal("script read: \(name) becomes {{secret}}", ScriptRead.make("[\(number)]").lines, ["[{{secret}}]"])
  }
  let kept: [(String, String)] = [
    ("a 16-digit number that fails the Luhn check", "4111111111111112"),
    ("a 13-digit millisecond time that fails the Luhn check", "1697712345678"),
    ("a 12-digit phone number that fails the Verhoeff check", "919876543210"),
    ("a 20-digit number", "12345678901234567890"),
    ("an 11-digit number", "41111111111"),
    ("a card with two spaces between groups", "4111  1111  1111  1111"),
    ("a date", "2026-10-23"),
  ]
  for (name, number) in kept {
    c.equal("script read: \(name) stays as it is", ScriptRead.make("[\(number)]").lines, ["[\(number)]"])
  }
  c.equal("script read: two cards in one result are both masked",
          ScriptRead.make("[4111111111111111,4222222222222]").lines, ["[{{secret}},{{secret}}]"])
  let cardThenMore: [(String, String, String)] = [
    ("a card followed by an expiry", "4111 1111 1111 1111 12/26", "{{secret}} 12/26"),
    ("a card followed by a CVV group", "4111-1111-1111-1111-123", "{{secret}}-123"),
    ("two cards in one run of groups", "4111 1111 1111 1111 4111 1111 1111 1111", "{{secret}} {{secret}}"),
  ]
  for (name, text, expected) in cardThenMore {
    c.equal("script read: \(name) masks the card and keeps the rest", ScriptRead.make("[\(text)]").lines, ["[\(expected)]"])
  }
  c.equal("script read: a 16-digit run that fails the Luhn check stays as it is when more groups follow",
          ScriptRead.make("[4111 1111 1111 1112 12/26]").lines, ["[4111 1111 1111 1112 12/26]"])

  c.equal("script read: an empty result gives a script block with zero lines", ScriptRead.make(""), ActRead(kind: "script", lines: []))

  let long = "[" + Array(repeating: "\"abcdefghi\"", count: 1_800).joined(separator: ",") + "]"
  let cut = ScriptRead.make(long)
  let units = cut.lines.reduce(0) { $0 + $1.utf16.count }
  let all = ScriptRead.make(String(long.prefix(5_000)))
  c.check("script read: a 20,000-unit result keeps at most 6,000 units", units <= ScriptRead.blockUnits && units >= ScriptRead.blockUnits - 2 * ScriptRead.lineUnits, "\(units)")
  c.equal("script read: truncated counts the units that the cut removed", cut.truncated, long.utf16.count - units)
  c.check("script read: the cut keeps ten whole lines of the head and the tail of the text",
          cut.lines.prefix(10).allSatisfy { $0.utf16.count == ScriptRead.lineUnits } && long.hasPrefix(cut.lines.prefix(10).joined()) && long.hasSuffix(cut.lines.dropFirst(10).joined()),
          "\(cut.lines.count) lines")
  c.equal("script read: a result of 6,000 units or less is not cut", [all.truncated, all.lines.joined().utf16.count], [0, 5_000])

  let cards = Array(repeating: "4111 1111 1111 1111", count: 900).joined(separator: ";")
  let secrets = ScriptRead.make(cards)
  c.check("script read: no line is over 300 units", secrets.lines.allSatisfy { $0.utf16.count <= ScriptRead.lineUnits }, "\(secrets.lines.map(\.utf16.count).max() ?? 0)")
  c.check("script read: no split cuts {{secret}}", secrets.lines.allSatisfy { $0.replacingOccurrences(of: ScriptRead.secretMarker, with: "").allSatisfy { $0 == ";" } }, secrets.lines.first ?? "")
  let full = Array(repeating: ScriptRead.secretMarker, count: 900).joined(separator: ";")
  let lines = secrets.lines
  let boundary = (1..<max(lines.count, 1)).first { full.hasPrefix(lines[..<$0].joined()) && full.hasSuffix(lines[$0...].joined()) }
  c.check("script read: a cut at the head and the tail keeps whole lines and whole masks", secrets.truncated > 0 && boundary != nil, "\(lines.count) lines")
  let emoji = String(repeating: "\u{1F600}", count: 400)
  c.check("script read: a split never cuts a surrogate pair", ScriptRead.make(emoji).lines.allSatisfy { $0.unicodeScalars.allSatisfy { $0 == "\u{1F600}" } && $0.utf16.count <= ScriptRead.lineUnits })
}

func scriptSourceChecks(_ c: Checker) {
  c.equal("script: the isolated world is kyaloon-scratch, not the runtime world kyaloon-agent", ScriptWorld.scratchName, "kyaloon-scratch")
  let body = ScriptSource.body(script: "return 1 // last")
  c.check("script: the wrapper body holds the script inside an async function and a try",
          body.contains("try {\n  __kyValue = await (async () => {\nreturn 1 // last\n})();\n} catch (__kyError) {\n  return 'T';\n}"), body)
  c.check("script: the wrapper puts a newline after the script, so a final // comment cannot hide the closing brace", body.contains("// last\n})();"), body)
  c.check("script: the wrapper normalizes the value before JSON.stringify", body.contains("JSON.stringify(__kyNormalize(__kyValue))"), body)
  let hrefCheck = body.range(of: "if (location.href !== __kyHref) return 'D';")
  c.check("script: the wrapper compares location.href with the href of the probe before the script runs",
          hrefCheck.map { $0.upperBound <= (body.range(of: "return 1 // last")?.lowerBound ?? body.startIndex) } == true, body)
  c.equal("script: the reply tag D is a changed document", ScriptSource.run(fromReply: "D"), .documentChanged)
  c.equal("script: the reply tag R gives the JSON text", ScriptSource.run(fromReply: #"R{"a":1}"#), .returned(#"{"a":1}"#))
  c.equal("script: the reply tag R with no text gives an empty result", ScriptSource.run(fromReply: "R"), .returned(""))
  c.equal("script: the reply tag T is a throw", ScriptSource.run(fromReply: "T"), .threw)
  c.equal("script: a reply with no tag is no run", ScriptSource.run(fromReply: "x"), nil)
}

func checkoutGuardChecks(_ c: Checker) {
  var guardState = CheckoutGuard()
  c.equal("checkout guard: off, it admits a checkout route", guardState.admits(checkoutURL, mode: .agent), true)
  guardState.begin()
  c.equal("checkout guard: on, it admits a product route", guardState.admits(URL(string: "https://blinkit.com/prn/whey/prid/1"), mode: .agent), true)
  c.equal("checkout guard: on, it admits a checkout route in user mode", guardState.admits(checkoutURL, mode: .user), true)
  c.equal("checkout guard: on, it refuses a checkout route in agent mode", guardState.admits(checkoutURL, mode: .agent), false)
  c.equal("checkout guard: end reports the refusal once", [guardState.end(), guardState.end()], [true, false])
  c.equal("checkout guard: end turns it off", guardState.on, false)
}

func scriptRunnerChecks(_ c: Checker) {
  do {
    let bench = ScriptBench()
    bench.runtime.observeReply = .value(productParts())
    bench.runtime.settleReply = .value(settledOk)
    let reply = try bench.step([executeJS()])
    c.equal("script: ok gives one [read] kind=script block", observationLine(reply.page, "[read] "), "[read] index=0 kind=script chars=46")
    c.equal("script: the read shows ｛ for {", readTexts(reply.page), [#"  text "｛\"price_inr\":194,\"in_stock\":true,\"sku\":\"W2LB\"}""#])
    c.equal("script: world absent runs isolated", bench.scripts.runs.map(\.world), [.isolated])
    c.equal("script: the probe carries the payment hosts", bench.scripts.probes.first?.call, ProbeCall(paymentHosts: SitePolicy.paymentHostSuffixes))
    c.equal("script: the probe gets at most 10 s", bench.scripts.probes.first?.deadlineMs, RuntimeSettings.standard.readCallMs)
    c.equal("script: the script runs on the document that the probe saw", bench.scripts.runs.first?.document, 3)
    c.equal("script: the script gets the href that the probe saw", bench.scripts.runs.first?.href, Fixture.targetURL)
    c.check("script: the script gets the time left in the step, at most 45 s", (bench.scripts.runs.first?.deadlineMs ?? 0) <= 30_000 && (bench.scripts.runs.first?.deadlineMs ?? 0) > 29_000, "\(bench.scripts.runs.first?.deadlineMs ?? 0)")
    c.equal("script: settle runs after an ok script", bench.runtime.settleCalls.count, 1)
    c.equal("script: the runtime act call is never used for execute_js", bench.runtime.calls.count, 0)
  } catch { c.check("script: ok", false, "\(error)") }

  do {
    let bench = ScriptBench()
    var skip = executeJS(world: "page")
    skip.settle = "skip"
    let reply = try bench.step([skip])
    c.equal("script: world page runs in the page world", bench.scripts.runs.map(\.world), [.page])
    c.equal("script: settle skip runs no settle", [line(reply.results[0]), "\(bench.runtime.settleCalls.count)"], ["ok//", "0"])
  } catch { c.check("script: page world", false, "\(error)") }

  do {
    let bench = ScriptBench()
    let replies = try [executeJS(world: "agent"), executeJS(nil), executeJS("")].map { try bench.step([$0]).results[0] }
    c.equal("script: a world outside isolated and page, or no script, is not_run invalid_action", replies.map(line), Array(repeating: "not_run/invalid_action/script_fields", count: 3))
    c.equal("script: an invalid action makes no probe", bench.scripts.probes.count, 0)
  } catch { c.check("script: fields", false, "\(error)") }

  do {
    let bench = ScriptBench()
    bench.runtime.settleReply = .value(settledOk)
    bench.scripts.runReply = .value(.documentChanged)
    let reply = try bench.step([executeJS(), executeJS()])
    c.equal("script: a script whose page moved after the probe is not_run stage_not_allowed document_changed, and the rest is after_failure",
            reply.results.map(line), ["not_run/stage_not_allowed/document_changed", "not_run/after_failure/"])
    c.equal("script: a script whose page moved gets no settle and no read block", [bench.runtime.settleCalls.count, observationLine(reply.page, "[read] ") == nil ? 0 : 1], [0, 0])
  } catch { c.check("script: moved page", false, "\(error)") }

  do {
    let runner = Fixture.runner()
    c.equal("script: without a script port execute_js is not_run not_sent phase_unavailable", line(try runner.step(Fixture.request([executeJS()])).results[0]), "not_run/not_sent/phase_unavailable")
  } catch { c.check("script: no port", false, "\(error)") }

  do {
    let bench = ScriptBench()
    bench.scripts.runReply = .value(.returned(""))
    bench.runtime.observeReply = .value(productParts())
    let reply = try bench.step([executeJS("document.title")])
    c.equal("script: a script with no return gives a script block with zero lines",
            [line(reply.results[0]), observationLine(reply.page, "[read] ") ?? "", "\(readTexts(reply.page).count)"],
            ["ok//", "[read] index=0 kind=script chars=0", "0"])
  } catch { c.check("script: empty", false, "\(error)") }
}

func scriptErrorChecks(_ c: Checker) {
  for (name, probe) in [("time out", RuntimeReply<ProbeReply>.timedOut), ("give an invalid reply", .invalid), ("not reach the page", .notSent(detail: "runtime_unavailable"))] {
    do {
      let bench = ScriptBench()
      bench.scripts.probeReply = probe
      let reply = try bench.step([executeJS(), ActionPayload(type: "click", ref: 3)])
      c.equal("script: a probe that does \(name) is not_run stage_not_allowed probe_failed and runs no script",
              [reply.results.map(line).joined(separator: " "), "\(bench.scripts.runs.count)"], ["not_run/stage_not_allowed/probe_failed not_run/after_failure/", "0"])
    } catch { c.check("script: probe \(name)", false, "\(error)") }
  }

  let outcomes: [(String, RuntimeReply<ScriptRun>, String, String)] = [
    ("a syntax error is not_run invalid_action script_syntax", .value(.syntaxError), "not_run/invalid_action/script_syntax", "not_run/after_failure/"),
    ("a throw is outcome_unknown script_error", .value(.threw), "outcome_unknown/script_error/", "not_run/after_failure/"),
    ("a WebKit error after the call started is outcome_unknown script_error", .invalid, "outcome_unknown/script_error/", "not_run/after_failure/"),
    ("a deadline is outcome_unknown deadline", .timedOut, "outcome_unknown/deadline/", "not_run/after_failure/"),
    ("a commit before the reply is outcome_unknown invalid_result navigated", .value(.navigated), "outcome_unknown/invalid_result/navigated", "not_run/after_navigation/"),
    ("a script that did not reach the page is not_run not_sent", .notSent(detail: "document_changed"), "not_run/not_sent/document_changed", "not_run/after_failure/"),
  ]
  for (name, run, first, second) in outcomes {
    do {
      let bench = ScriptBench()
      bench.scripts.runReply = run
      bench.runtime.observeReply = .value(productParts())
      let reply = try bench.step([executeJS(), ActionPayload(type: "click", ref: 3)])
      c.equal("script: \(name)", reply.results.map(line), [first, second])
      c.equal("script: \(name), with no read block", observationLine(reply.page, "[read] "), nil)
    } catch { c.check("script: \(name)", false, "\(error)") }
  }

  do {
    let bench = ScriptBench()
    bench.scripts.onProbe = { bench.clock.now += 40_000 }
    let reply = try bench.step([executeJS()])
    c.equal("script: a script with no time left is outcome_unknown deadline and does not run", [line(reply.results[0]), "\(bench.scripts.runs.count)"], ["outcome_unknown/deadline/", "0"])
  } catch { c.check("script: no time", false, "\(error)") }

  do {
    let bench = ScriptBench()
    bench.scripts.probeReply = .value(ProbeReply(stage: "listing", secretFocused: false, href: Fixture.targetURL))
    bench.scripts.runReply = .invalid
    bench.scripts.onRun = { bench.dialogs.open(removeConfirm) }
    let reply = try bench.step([executeJS(), ActionPayload(type: "click", ref: 3)])
    c.equal("script: a script that a dialog cuts off is outcome_unknown script_error dialog_open, and the rest is after_dialog",
            reply.results.map(line), ["outcome_unknown/script_error/dialog_open", "not_run/after_dialog/"])
    c.equal("script: the dialog page shows the stage of the probe", [reply.page.stage, observationLine(reply.page, "[content] ") ?? ""], ["listing", "[content] unavailable reason=dialog_open"])
  } catch { c.check("script: dialog cut", false, "\(error)") }

  do {
    let bench = ScriptBench()
    bench.scripts.probeReply = .notSent(detail: "dialog_open")
    bench.scripts.onProbe = { bench.dialogs.open(removeConfirm) }
    let reply = try bench.step([executeJS(), ActionPayload(type: "click", ref: 3)])
    c.equal("script: a dialog during the probe is not_run dialog_open, and the rest is after_dialog",
            [reply.results.map(line).joined(separator: " "), "\(bench.scripts.runs.count)"], ["not_run/dialog_open/ not_run/after_dialog/", "0"])
  } catch { c.check("script: dialog probe", false, "\(error)") }

  do {
    let bench = ScriptBench()
    bench.scripts.runReply = .notSent(detail: "dialog_open")
    bench.scripts.onRun = { bench.dialogs.open(removeConfirm) }
    let reply = try bench.step([executeJS()])
    c.equal("script: a dialog before the script reaches the page is not_run dialog_open", line(reply.results[0]), "not_run/dialog_open/")
  } catch { c.check("script: dialog before send", false, "\(error)") }
}

func scriptGuardRunnerChecks(_ c: Checker) {
  do {
    let bench = ScriptBench()
    bench.runtime.observeReply = .value(productParts())
    bench.scripts.onRun = { bench.driver.pageNavigates(to: checkoutURL) }
    let reply = try bench.step([executeJS(), ActionPayload(type: "click", ref: 3)])
    c.equal("script: a checkout route during the script is commit_blocked cart_cta checkout_route, and the rest is after_failure",
            reply.results.map(line), ["commit_blocked/cart_cta/checkout_route", "not_run/after_failure/"])
    c.equal("script: a blocked checkout route keeps the page and drops the read", [bench.driver.facts.url?.path ?? "", observationLine(reply.page, "[read] ") ?? "none"], ["/prn/whey/prid/1", "none"])
    c.equal("script: the guard is off after the step", bench.driver.checkoutGuard.on, false)
  } catch { c.check("script: checkout guard", false, "\(error)") }

  do {
    let bench = ScriptBench()
    bench.runtime.settleReply = .value(settledOk)
    bench.runtime.onSettle = { _ in bench.driver.pageNavigates(to: checkoutURL) }
    let reply = try bench.step([executeJS()])
    c.equal("script: a checkout route during the settle of the script is commit_blocked cart_cta", line(reply.results[0]), "commit_blocked/cart_cta/checkout_route")
  } catch { c.check("script: checkout guard settle", false, "\(error)") }

  do {
    let bench = ScriptBench()
    bench.scripts.onRun = { bench.driver.pageNavigates(to: URL(string: "https://blinkit.com/cn/milk")!) }
    let reply = try bench.step([executeJS(), ActionPayload(type: "click", ref: 3)])
    c.equal("script: a script that loads another route is ok, and the rest is after_navigation", reply.results.map(line), ["ok//", "not_run/after_navigation/"])
  } catch { c.check("script: other navigation", false, "\(error)") }

  do {
    let bench = ScriptBench()
    bench.scripts.probeReply = .value(ProbeReply(stage: "payment", secretFocused: false, href: Fixture.targetURL))
    _ = try bench.step([executeJS()])
    c.equal("script: a refused script turns the guard on and off", [bench.driver.guardBegins, bench.driver.checkoutGuard.on ? 1 : 0], [1, 0])
    _ = try bench.step([ActionPayload(type: "click", ref: 3)])
    c.equal("script: an action that is not execute_js does not turn the guard on", bench.driver.guardBegins, 1)
    c.equal("script: after the guard is off, a checkout route loads", bench.driver.pageNavigates(to: checkoutURL), true)
  } catch { c.check("script: guard lifetime", false, "\(error)") }
}
