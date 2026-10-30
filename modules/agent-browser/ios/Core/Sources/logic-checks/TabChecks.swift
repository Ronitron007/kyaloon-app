import Foundation
import AgentBrowserLogic

let razorpayCheckout = URL(string: "https://checkout.razorpay.com/v1/checkout/public")!

func newTab(targetId: String? = nil, url: String? = nil) -> ActionPayload {
  ActionPayload(type: "new_tab", targetId: targetId, url: url)
}

func closeTab(_ index: Int) -> ActionPayload {
  ActionPayload(type: "close_tab", index: index)
}

func tabChecks(_ c: Checker) {
  tabRuleChecks(c)
  popupGateChecks(c)
  newTabChecks(c)
  closeTabChecks(c)
  listTabsChecks(c)
  popupStopChecks(c)
  deadPopupChecks(c)
  tabSilenceChecks(c)
}

func tabRuleChecks(_ c: Checker) {
  c.equal("tabs: close_tab of the active tab moves to its opener",
          [TabRule.activeAfterClose(closing: 2, active: 2, opener: 0), TabRule.activeAfterClose(closing: 0, active: 0, opener: 2)], [0, 1])
  c.equal("tabs: close_tab of the active tab with no open opener moves to the next lower index",
          TabRule.activeAfterClose(closing: 2, active: 2, opener: nil), 1)
  c.equal("tabs: close_tab of the active tab at index 0 with no open opener moves to index 0",
          TabRule.activeAfterClose(closing: 0, active: 0, opener: nil), 0)
  c.equal("tabs: close_tab of a lower tab keeps the same active tab at index minus one",
          TabRule.activeAfterClose(closing: 0, active: 2, opener: nil), 1)
  c.equal("tabs: close_tab of a higher tab keeps the active index",
          TabRule.activeAfterClose(closing: 2, active: 1, opener: 0), 1)

  let lines = TabRule.readLines([
    TabFacts(index: 0, url: URL(string: "https://Blinkit.COM/cart"), title: "Cart | Blinkit", active: false),
    TabFacts(index: 1, url: razorpayCheckout, title: "Razorpay Checkout", active: true),
    TabFacts(index: 2, url: TabRule.blank, title: "", active: false),
  ])
  c.equal("tabs: list_tabs lines have the index, host and title, and a star before the active line", lines, [
    "0 host=blinkit.com title=Cart | Blinkit",
    "*1 host=checkout.razorpay.com title=Razorpay Checkout",
    "2 host=none title=",
  ])
  let hostile = TabRule.readLines([TabFacts(index: 0, url: URL(string: "https://shop.example/"), title: "<b>{Deal}</b> " + String(repeating: "é", count: 200), active: true)])[0]
  c.check("tabs: a list_tabs title is a sanitized page string", !hostile.contains("<") && !hostile.contains("{"), hostile)
  c.equal("tabs: a list_tabs title is cut at 120 units",
          hostile.dropFirst("*0 host=shop.example title=".count).utf16.count, PageString.labelUnits)
  let longHost = String(repeating: "a", count: 60) + "." + String(repeating: "b", count: 60) + "." + String(repeating: "c", count: 60) + "." + String(repeating: "d", count: 60) + ".example"
  let long = TabRule.readLines([TabFacts(index: 0, url: URL(string: "https://\(longHost)/"), title: String(repeating: "t", count: 120), active: true)])[0]
  c.equal("tabs: a list_tabs line holds at most 300 units", long.utf16.count, TabRule.lineUnits)

  c.equal("popup: below the limit an open popup opens", TabRule.admit(.open, tabCount: TabRule.maxTabs - 1), .open)
  c.equal("popup: at the limit an open popup is refused with tab_limit, so it never replaces the current page", TabRule.admit(.open, tabCount: TabRule.maxTabs), .block(.tabLimit))
  c.equal("popup: at the limit a payment app still hands off and a refused popup keeps its reason",
          [TabRule.admit(.paymentApp, tabCount: TabRule.maxTabs), TabRule.admit(.block(.hostOutsideScope), tabCount: TabRule.maxTabs)], [.paymentApp, .block(.hostOutsideScope)])
}

func popupGateChecks(_ c: Checker) {
  let scope = TaskScope(context: Fixture.context())
  func check(_ url: String?, _ mode: BrowserMode, scope: TaskScope? = scope) -> PopupDecision {
    PopupGate.check(url: url.flatMap { URL(string: $0) }, scope: scope, mode: mode)
  }
  c.equal("popup: about:blank opens in agent mode", check("about:blank", .agent), .open)
  c.equal("popup: blob: opens in agent mode", check("blob:https://blinkit.com/0f6c", .agent), .open)
  c.equal("popup: a popup with no URL opens as a blank tab", [check(nil, .agent), check(nil, .agent, scope: nil)], [.open, .open])
  c.equal("popup: an in-scope https URL opens in agent mode", check("https://blinkit.com/prn/x", .agent), .open)
  c.equal("popup: an out-of-scope https URL is blocked in agent mode", check("https://zeptonow.com/", .agent), .block(.hostOutsideScope))
  c.equal("popup: an out-of-scope https URL opens in user mode", check("https://zeptonow.com/", .user), .open)
  c.equal("popup: a payment host with a checkout path opens in agent mode", check(razorpayCheckout.absoluteString, .agent), .open)
  c.equal("popup: a scope host with a checkout path opens in agent mode", check("https://blinkit.com/checkout", .agent), .open)
  c.equal("popup: a upi: URL is a payment app in both modes", [check("upi://pay?pa=x@y", .agent), check("upi://pay?pa=x@y", .user)], [.paymentApp, .paymentApp])
  c.equal("popup: a refused scheme is external_scheme in both modes",
          [check("tel:+911234567890", .agent), check("http://blinkit.com/", .user)], [.block(.externalScheme), .block(.externalScheme)])
  c.equal("popup: with no configured task, agent mode refuses every https popup, a payment host too",
          [check("https://blinkit.com/", .agent, scope: nil), check(razorpayCheckout.absoluteString, .agent, scope: nil)], [.block(.hostOutsideScope), .block(.hostOutsideScope)])
  c.equal("popup: with no configured task, user mode opens an https popup", check("https://zeptonow.com/", .user, scope: nil), .open)

  let runner = Fixture.runner()
  c.equal("popup: the runner decides with the configured scope", [runner.popupDecision(for: URL(string: "https://blinkit.com/x")), runner.popupDecision(for: URL(string: "https://zeptonow.com/"))], [.open, .block(.hostOutsideScope)])
  _ = runner.clear(ClearTaskRequest(taskId: Fixture.taskId))
  c.equal("popup: after clearTask the runner refuses an https popup in agent mode", runner.popupDecision(for: URL(string: "https://blinkit.com/x")), .block(.hostOutsideScope))
  runner.mode.set(.user)
  c.equal("popup: the runner reads the mode at the decision", runner.popupDecision(for: URL(string: "https://zeptonow.com/")), .open)
}

func newTabChecks(_ c: Checker) {
  do {
    let runner = Fixture.runner()
    for action in [newTab(), closeTab(0), ActionPayload(type: "list_tabs")] {
      c.equal("tabs: without a tab port \(action.type) is not_run not_sent phase_unavailable", line(try runner.step(Fixture.request([action])).results[0]), "not_run/not_sent/phase_unavailable")
    }
  } catch { c.check("tabs: phase", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let reply = try Fixture.runner(driver: driver, tabs: driver).step(Fixture.request([newTab()]))
    c.equal("tabs: new_tab {} opens about:blank", driver.opens.map(\.url), [TabRule.blank])
    c.equal("tabs: new_tab {} is ok", line(reply.results[0]), "ok//")
    c.equal("tabs: new_tab waits at most 30 s", driver.opens.first?.deadlineMs, 30_000)
    c.equal("tabs: the page after new_tab shows the new tab", [reply.page.tab.index, reply.page.tab.count], [1, 2])
  } catch { c.check("tabs: new_tab blank", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let runner = Fixture.runner(driver: driver, tabs: driver)
    let results = try [
      newTab(url: "https://zeptonow.com/"),
      newTab(url: "http://blinkit.com/"),
      newTab(url: "https://blinkit.com/checkout"),
      newTab(targetId: "t1", url: "https://blinkit.com/prn/whey/prid/9"),
    ].map { try runner.step(Fixture.request([$0])).results[0] }
    c.equal("tabs: new_tab outside the scope is scope_blocked and opens nothing", line(results[0]), "scope_blocked/host_outside_scope/host")
    c.equal("tabs: new_tab to a URL that is not https is scope_blocked external_scheme", line(results[1]), "scope_blocked/external_scheme/scheme")
    c.equal("tabs: new_tab to a checkout route is commit_blocked", line(results[2]), "commit_blocked/cart_cta/checkout_route")
    c.equal("tabs: new_tab with a target and another URL is target_unknown", line(results[3]), "not_run/target_unknown/target_url_pair")
    c.equal("tabs: a refused new_tab opens no tab", [driver.opens.count, driver.tabs.count], [0, 1])
  } catch { c.check("tabs: new_tab gate", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let action = newTab(targetId: "t1", url: Fixture.targetURL)
    let reply = try Fixture.runner(driver: driver, tabs: driver).step(Fixture.request([action]))
    c.equal("tabs: new_tab with a target opens the target URL", driver.opens.map(\.url), [URL(string: Fixture.targetURL)!])
    c.equal("tabs: new_tab with a target echoes target_id", reply.results[0].targetId, "t1")
    c.check("tabs: new_tab results follow the echo rule", echoesCall(reply, [action]), ContractCoding.encode(reply.results))
  } catch { c.check("tabs: new_tab target", false, "\(error)") }

  for (outcome, expected) in [
    (LoadOutcome.timedOut, "ok//load_incomplete"),
    (.failed, "no_effect/no_change/load_failed"),
    (.processTerminated, "outcome_unknown/process_terminated/"),
  ] {
    do {
      let driver = FakeDriver()
      driver.openOutcome = outcome
      let r = try Fixture.runner(driver: driver, tabs: driver).step(Fixture.request([newTab(url: Fixture.targetURL)])).results[0]
      c.equal("tabs: new_tab \(outcome) maps as navigate", line(r), expected)
    } catch { c.check("tabs: new_tab \(outcome)", false, "\(error)") }
  }

  do {
    let driver = FakeDriver()
    driver.popup(razorpayCheckout)
    driver.popup(razorpayCheckout)
    let r = try Fixture.runner(driver: driver, tabs: driver).step(Fixture.request([newTab()])).results[0]
    c.equal("tabs: new_tab at the limit is not_run tab_limit", line(r), "not_run/tab_limit/")
    c.equal("tabs: new_tab at the limit opens no tab", driver.tabs.count, TabRule.maxTabs)
  } catch { c.check("tabs: new_tab limit", false, "\(error)") }
}

func closeTabChecks(_ c: Checker) {
  do {
    let driver = FakeDriver()
    let runner = Fixture.runner(driver: driver, tabs: driver)
    c.equal("tabs: close_tab with one tab is not_run invalid_action", line(try runner.step(Fixture.request([closeTab(0)])).results[0]), "not_run/invalid_action/")
    c.equal("tabs: close_tab of a missing index is not_run tab_missing", line(try runner.step(Fixture.request([closeTab(2)])).results[0]), "not_run/tab_missing/")
    c.equal("tabs: a refused close_tab closes nothing", driver.tabs.count, 1)
  } catch { c.check("tabs: close_tab refusals", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let runner = Fixture.runner(driver: driver, tabs: driver)
    _ = try runner.step(Fixture.request([newTab(url: "https://blinkit.com/cart")]))
    _ = try runner.step(Fixture.request([ActionPayload(type: "switch_tab", index: 0)]))
    driver.popup(razorpayCheckout)
    let reply = try runner.step(Fixture.request([closeTab(2)]))
    c.equal("tabs: close_tab of an active popup is ok", line(reply.results[0]), "ok//")
    c.equal("tabs: close_tab of an active popup returns to its opener, not to the next lower index",
            [reply.page.tab.index, reply.page.tab.count], [0, 2])
    c.equal("tabs: the opener page shows after the close", reply.page.url, Fixture.targetURL)
  } catch { c.check("tabs: close_tab opener", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let runner = Fixture.runner(driver: driver, tabs: driver)
    _ = try runner.step(Fixture.request([newTab(url: "https://blinkit.com/cart")]))
    _ = try runner.step(Fixture.request([newTab(url: "https://blinkit.com/prn/whey/prid/1")]))
    let reply = try runner.step(Fixture.request([closeTab(1)]))
    c.equal("tabs: close_tab of a lower tab keeps the same active tab at index minus one",
            [reply.page.tab.index, reply.page.tab.count], [1, 2])
  } catch { c.check("tabs: close_tab lower", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let runtime = FakeRuntime()
    let runner = Fixture.runner(driver: driver, runtime: runtime, tabs: driver)
    driver.popup(razorpayCheckout)
    func base() throws -> Int? {
      _ = try runner.observe(ObserveRequest(taskId: Fixture.taskId, maxChars: 8_000, deadlineMs: 4_000))
      return runtime.observeCalls.last?.refBase
    }
    let before = try base() ?? 0
    _ = try runner.step(Fixture.request([ActionPayload(type: "switch_tab", index: 0)]))
    let switched = try base() ?? 0
    _ = try runner.step(Fixture.request([closeTab(1)]))
    let closed = try base() ?? 0
    c.check("tabs: switch_tab and close_tab raise the document counter", before < switched && switched < closed, "\([before, switched, closed])")
  } catch { c.check("tabs: counter", false, "\(error)") }
}

func listTabsChecks(_ c: Checker) {
  do {
    let driver = FakeDriver()
    let runtime = FakeRuntime()
    runtime.observeReply = .value(productParts())
    let runner = Fixture.runner(driver: driver, runtime: runtime, tabs: driver)
    driver.popup(razorpayCheckout, title: "Razorpay Checkout")
    _ = driver.switchTab(to: 0)
    let reply = try runner.step(Fixture.request([ActionPayload(type: "list_tabs")]))
    c.equal("tabs: list_tabs is ok", line(reply.results[0]), "ok//")
    let lines = observationLines(reply.page)
    c.equal("tabs: list_tabs gives one [read] kind=tabs block", lines.filter { $0.hasPrefix("[read] ") }, ["[read] index=0 kind=tabs chars=92"])
    c.equal("tabs: the block lists every tab and stars the active one",
            Array(lines.drop { !$0.hasPrefix("[read] ") }.dropFirst().prefix { $0.hasPrefix("  ") }), [#"  text "*0 host=blinkit.com title=Whey | Blinkit""#, #"  text "1 host=checkout.razorpay.com title=Razorpay Checkout""#])
  } catch { c.check("tabs: list_tabs", false, "\(error)") }
}

func popupStopChecks(_ c: Checker) {
  let click = ActionPayload(type: "click", ref: 3)
  let clickWithExpect = try! ContractCoding.decode(ActionPayload.self, from: #"{"type":"click","ref":3,"expect":{"kind":"cart_count_delta","delta":1}}"#)

  do {
    let driver = FakeDriver()
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(SettleOutcome(result: .expectFailed, ms: 2_000, stage: "payment"))
    runtime.onAct = { index in if index == 0 { driver.popup(razorpayCheckout) } }
    let reply = try Fixture.runner(driver: driver, runtime: runtime, tabs: driver).step(Fixture.request([clickWithExpect, click]))
    c.equal("tabs: a click that opens a popup is ok and the rest is after_new_tab", reply.results.map(line), ["ok//method:pointer", "not_run/after_new_tab/"])
    c.equal("tabs: no settle runs on the popup, so the click keeps its own result", runtime.settleCalls.count, 0)
    c.equal("tabs: the page after the popup shows the popup", [reply.page.tab.index, reply.page.tab.count], [1, 2])
  } catch { c.check("tabs: popup click", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(settledOk)
    runtime.onSettle = { _ in if driver.tabs.count == 1 { driver.popup(razorpayCheckout) } }
    let reply = try Fixture.runner(driver: driver, runtime: runtime, tabs: driver).step(Fixture.request([click, click]))
    c.equal("tabs: a popup that opens during the settle stops the rest with after_new_tab", reply.results.map(line), ["ok//method:pointer", "not_run/after_new_tab/"])
  } catch { c.check("tabs: popup settle", false, "\(error)") }

  do {
    let driver = FakeDriver()
    let reply = try Fixture.runner(driver: driver, tabs: driver).step(Fixture.request([newTab(), click]))
    c.equal("tabs: the action after a new_tab is after_navigation, not after_new_tab", line(reply.results[1]), "not_run/after_navigation/")
  } catch { c.check("tabs: new_tab stop", false, "\(error)") }
}

func deadPopupChecks(_ c: Checker) {
  do {
    let clock = FakeClock()
    let driver = FakeDriver()
    driver.popup(razorpayCheckout)
    driver.lastCommittedGet = nil
    let click = ActionPayload(type: "click", ref: 3)
    let runner = Fixture.runner(driver: driver, runtime: FakeRuntime.silent(advancing: clock), clock: clock, tabs: driver)
    var last = ""
    for _ in 0..<4 { last = line(try runner.step(Fixture.request([click])).results[0]) }
    c.equal("tabs: a dead tab that the driver closes is outcome_unknown no_response tab_closed", last, "outcome_unknown/no_response/tab_closed")
    c.equal("tabs: a dead popup tab is closed with detail tab_closed, with no URL gate on a payment-host POST page", driver.recoveries, [nil])
    c.equal("tabs: the closed popup leaves its opener active", [driver.tabs.count, driver.active], [1, 0])
    c.equal("tabs: the silence count restarts after a close", line(try runner.step(Fixture.request([click])).results[0]), "outcome_unknown/deadline/")
  } catch { c.check("tabs: dead popup", false, "\(error)") }
}

func tabSilenceChecks(_ c: Checker) {
  let click = ActionPayload(type: "click", ref: 3)
  let changes: [(String, (StepRunner, FakeDriver) throws -> Void)] = [
    ("switch_tab", { runner, _ in _ = try runner.step(Fixture.request([ActionPayload(type: "switch_tab", index: 0)])) }),
    ("close_tab", { runner, _ in _ = try runner.step(Fixture.request([ActionPayload(type: "close_tab", index: 1)])) }),
    ("a popup", { _, driver in driver.popup(URL(string: "https://blinkit.com/offers")!) }),
  ]
  for (change, apply) in changes {
    do {
      let clock = FakeClock()
      let driver = FakeDriver()
      driver.popup(URL(string: "https://blinkit.com/prn/whey/prid/2")!)
      let runner = Fixture.runner(driver: driver, runtime: FakeRuntime.silent(advancing: clock), clock: clock, tabs: driver)
      var lines: [String] = []
      for _ in 0..<3 { lines.append(line(try runner.step(Fixture.request([click])).results[0])) }
      try apply(runner, driver)
      lines.append(line(try runner.step(Fixture.request([click])).results[0]))
      c.equal("tabs: 90 s of silence, then \(change), then a silent click is only a deadline, not a dead tab",
              lines, Array(repeating: "outcome_unknown/deadline/", count: 4))
      c.equal("tabs: the silence of another tab after \(change) rebuilds and closes no tab", [driver.recoveries.count, driver.rebuilds.count], [0, 0])
    } catch { c.check("tabs: silence after \(change)", false, "\(error)") }
  }
}
