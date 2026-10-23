import Foundation
import AgentBrowserLogic

let removeConfirm = DialogFacts(kind: .confirm, text: "Remove Whey Protein 2 lb from the cart?")
let cartFacts = PageFacts(url: URL(string: "https://blinkit.com/cart"), title: "Cart | Blinkit")

func answerDialog(_ accept: Bool?, text: String? = nil) -> ActionPayload {
  var action = ActionPayload(type: "answer_dialog")
  action.accept = accept
  action.text = text
  return action
}

func dialogChecks(_ c: Checker) {
  dialogRuleChecks(c)
  dialogAnswerChecks(c)
  dialogBookChecks(c)
  dialogPageChecks(c)
  dialogStepChecks(c)
  dialogAnswerActionChecks(c)
  dialogLifetimeChecks(c)
}

private final class Counter {
  private let lock = NSLock()
  private var value = 0
  var count: Int { lock.withLock { value } }
  func increment() { lock.withLock { value += 1 } }
}

func dialogRuleChecks(_ c: Checker) {
  let alert = DialogFacts(kind: .alert, text: "Out of stock")
  let pincode = DialogFacts(kind: .prompt, text: "Pincode?", defaultText: "560001")
  let note = DialogFacts(kind: .prompt, text: "Note?")
  let rows: [(String, DialogFacts, Bool, String?, DialogReply?)] = [
    ("an alert with accept true is dismissed", alert, true, nil, .dismiss),
    ("an alert with accept false is dismissed", alert, false, nil, .dismiss),
    ("a confirm with accept true answers true", removeConfirm, true, nil, .confirm(true)),
    ("a confirm with accept false answers false", removeConfirm, false, nil, .confirm(false)),
    ("a prompt with accept true and text answers the text", pincode, true, "110001", .prompt("110001")),
    ("a prompt with accept true and no text answers its default", pincode, true, nil, .prompt("560001")),
    ("a prompt accepted with no text and no default gets an empty string", note, true, nil, .prompt("")),
    ("a prompt with accept false answers null", pincode, false, nil, .prompt(nil)),
    ("text on an alert is no reply", alert, true, "x", nil),
    ("text on a confirm is no reply", removeConfirm, true, "x", nil),
  ]
  for (name, facts, accept, text, expected) in rows {
    c.equal("dialog: \(name)", DialogRule.reply(to: facts, accept: accept, text: text), expected)
  }
  c.equal("dialog: the fallback is dismiss, false and null", [DialogKind.alert, .confirm, .prompt].map(DialogRule.fallback), [.dismiss, .confirm(false), .prompt(nil)])
  c.equal("dialog: only a confirm answered true is confirmed", [DialogReply.confirm(true), .confirm(false), .dismiss, .prompt("x")].map(\.confirmed), [true, false, false, false])
  c.equal("dialog: only a prompt reply carries prompt text", [DialogReply.prompt("x"), .prompt(nil), .confirm(true), .dismiss].map(\.promptText), ["x", nil, nil, nil])
  c.equal("dialog: agent mode holds only the dialog of the active tab, and user mode holds every dialog",
          [(BrowserMode.agent, true), (.agent, false), (.user, true), (.user, false)].map { DialogRule.holds(mode: $0, activeTab: $1) }, [true, false, true, true])
  c.equal("dialog: the ok of a read, wait_for, scroll or scroll_to_text needs a page reply", ActionRegistry.rows.filter(DialogRule.okNeedsReply).map(\.type), [
    "get_text", "get_readable", "find_elements", "get_page_info", "extract", "scroll", "scroll_to_text", "scroll_and_collect", "wait_for",
    "list_tabs", "get_cookies", "execute_js", "fetch", "get_location",
  ])
}

func dialogAnswerChecks(_ c: Checker) {
  var delivered: [DialogReply] = []
  let answer = DialogAnswer(kind: .confirm) { delivered.append($0) }
  c.equal("dialog answer: the first end delivers its reply", answer.finish(.answered(.confirm(true))), true)
  c.equal("dialog answer: a second end delivers nothing", answer.finish(.unanswered), false)
  c.equal("dialog answer: the handler gets exactly one reply", delivered, [.confirm(true)])

  var unanswered: [DialogReply] = []
  DialogAnswer(kind: .prompt) { unanswered.append($0) }.finish(.unanswered)
  c.equal("dialog answer: an end with no answer gives a prompt its default answer null", unanswered, [.prompt(nil)])

  var dropped: [DialogReply] = []
  do { _ = DialogAnswer(kind: .confirm) { dropped.append($0) } }
  c.equal("dialog answer: an answer released with no end delivers the default once", dropped, [.confirm(false)])

  var answeredThenReleased: [DialogReply] = []
  do { DialogAnswer(kind: .alert) { answeredThenReleased.append($0) }.finish(.answered(.dismiss)) }
  c.equal("dialog answer: an answer released after its end delivers nothing more", answeredThenReleased, [.dismiss])

  let calls = Counter()
  let racing = DialogAnswer(kind: .alert) { _ in calls.increment() }
  DispatchQueue.concurrentPerform(iterations: 64) { _ in racing.finish(.unanswered) }
  c.equal("dialog answer: 64 ends at the same time deliver one reply", calls.count, 1)
}

private final class FakeSchedule {
  private(set) var delays: [Int] = []
  private(set) var cancelled: [Bool] = []
  private var fires: [() -> Void] = []

  func schedule(_ afterMs: Int, _ fire: @escaping () -> Void) -> () -> Void {
    let index = fires.count
    delays.append(afterMs)
    cancelled.append(false)
    fires.append(fire)
    return { [weak self] in self?.cancelled[index] = true }
  }

  func fire(_ index: Int) {
    fires[index]()
  }
}

private final class AnswerLog {
  private(set) var replies: [String: [DialogReply]] = [:]

  func answer(_ name: String, _ kind: DialogKind) -> DialogAnswer {
    DialogAnswer(kind: kind) { [weak self] in self?.replies[name, default: []].append($0) }
  }
}

func dialogBookChecks(_ c: Checker) {
  let pincode = DialogFacts(kind: .prompt, text: "Pincode?", defaultText: "560001")

  do {
    let timers = FakeSchedule()
    let log = AnswerLog()
    let book = DialogBook<String>(schedule: timers.schedule)
    var ended: [Int] = []
    book.onEnd = { ended.append($0.token) }
    let held = book.open(removeConfirm, on: "tab", answer: log.answer("confirm", .confirm))
    c.equal("dialog book: a held dialog gets a token and a timer of the 120 s lifetime", [held?.token, timers.delays.first], [1, 120_000])
    timers.fire(0)
    c.equal("dialog book: an unanswered confirm gets false when its lifetime ends", log.replies["confirm"], [.confirm(false)])
    c.equal("dialog book: the lifetime end frees the tab and reports the end once", [book.dialog(on: "tab") == nil, ended == [1]], [true, true])
  }

  do {
    let timers = FakeSchedule()
    let log = AnswerLog()
    let book = DialogBook<String>(lifetimeMs: 500, schedule: timers.schedule)
    book.open(removeConfirm, on: "tab", answer: log.answer("first", .confirm))
    c.equal("dialog book: the lifetime is a setting", timers.delays, [500])
    c.equal("dialog book: an answer ends the dialog", book.end("tab", .answered(.confirm(true))), true)
    c.equal("dialog book: an answer cancels the lifetime timer", timers.cancelled, [true])
    let second = book.open(pincode, on: "tab", answer: log.answer("second", .prompt))
    timers.fire(0)
    c.equal("dialog book: a late fire of an old timer answers nothing more and leaves the next dialog held",
            [log.replies["first"] ?? [], log.replies["second"] ?? []], [[.confirm(true)], []])
    c.equal("dialog book: the next dialog of the tab is still held", book.dialog(on: "tab"), second)
    c.equal("dialog book: an end with a stale token does nothing", book.end("tab", .answered(.prompt("1")), token: 1), false)
    c.equal("dialog book: an end of a stale token by token does nothing", book.end(token: 1, .answered(.prompt("1"))), false)
    c.equal("dialog book: an end by the current token ends it", book.end(token: second?.token ?? -1, .answered(.prompt("110001"))), true)
    c.equal("dialog book: the prompt gets the text of its answer", log.replies["second"], [.prompt("110001")])
  }

  do {
    let timers = FakeSchedule()
    let log = AnswerLog()
    let book = DialogBook<String>(schedule: timers.schedule)
    book.open(pincode, on: "tab", answer: log.answer("prompt", .prompt))
    let first = book.end("tab", .unanswered)
    let second = book.end("tab", .answered(.prompt("x")))
    timers.fire(0)
    c.equal("dialog book: an end with no answer answers a prompt null once, and later ends answer nothing", [log.replies["prompt"] ?? []], [[.prompt(nil)]])
    c.equal("dialog book: an end with no answer ends the dialog only the first time", [first, second], [true, false])
  }

  do {
    let timers = FakeSchedule()
    let log = AnswerLog()
    let book = DialogBook<String>(schedule: timers.schedule)
    book.open(removeConfirm, on: "tab", answer: log.answer("first", .confirm))
    c.equal("dialog book: a second dialog on a tab that holds one is not held", book.open(pincode, on: "tab", answer: log.answer("second", .prompt)), nil)
    c.equal("dialog book: the second dialog gets its default at once, and the first stays held",
            [log.replies["second"] ?? [], log.replies["first"] ?? []], [[.prompt(nil)], []])
    c.equal("dialog book: the busy tab arms no second timer", timers.delays.count, 1)
  }

  do {
    let timers = FakeSchedule()
    let log = AnswerLog()
    let book = DialogBook<String>(schedule: timers.schedule)
    book.open(removeConfirm, on: "opener", answer: log.answer("opener", .confirm))
    book.open(pincode, on: "popup", answer: log.answer("popup", .prompt))
    c.equal("dialog book: the oldest dialog is the one that opened first", book.oldest?.tab, "opener")
    book.end("popup", .answered(.prompt("110001")))
    c.equal("dialog book: an end on one tab leaves the dialog of another tab held", [book.dialog(on: "opener") != nil, log.replies["opener"]?.isEmpty ?? true], [true, true])
    book.open(pincode, on: "popup", answer: log.answer("again", .prompt))
    book.endAll(.unanswered, except: "opener")
    c.equal("dialog book: endAll except a tab ends the others and keeps that tab", [log.replies["again"] ?? [], log.replies["opener"] ?? []], [[.prompt(nil)], []])
    book.open(pincode, on: "popup", answer: log.answer("third", .prompt))
    book.endAll(.unanswered)
    c.equal("dialog book: endAll answers every tab once with its default", [log.replies["opener"] ?? [], log.replies["third"] ?? []], [[.confirm(false)], [.prompt(nil)]])
    c.equal("dialog book: endAll cancels every timer", timers.cancelled, [true, true, true, true])
  }

  do {
    let timers = FakeSchedule()
    var replies: [DialogReply] = []
    do {
      let book = DialogBook<String>(schedule: timers.schedule)
      book.open(removeConfirm, on: "tab", answer: DialogAnswer(kind: .confirm) { replies.append($0) })
    }
    c.equal("dialog book: a book released with a held dialog answers it with its default", replies, [.confirm(false)])
    timers.fire(0)
    c.equal("dialog book: a timer that fires after the book is gone answers nothing more", replies, [.confirm(false)])
  }
}

func dialogPageChecks(_ c: Checker) {
  let page = ObservationComposer.compose(facts: cartFacts, dialog: removeConfirm, stage: "cart", reads: [])
  c.equal("composer: a dialog page has [dialog] after [page], [content] unavailable reason=dialog_open and dialog_open=true", observationLines(page), [
    "<<PAGE>>",
    #"[page] host="blinkit.com" path="/cart" stage=cart tab=0 tabs=1 title="Cart | Blinkit""#,
    #"[dialog] kind=confirm text="Remove Whey Protein 2 lb from the cart?""#,
    "[content] unavailable reason=dialog_open",
    "[signals] dialog_open=true",
    "<</PAGE>>",
  ])
  c.equal("composer: a dialog page has no fallback and no cut", ContractCoding.encode(page.observationMeta), #"{"format":2,"omitted_items":0,"truncated":false}"#)
  c.equal("composer: the signals of a dialog page hold only dialog_open", ContractCoding.encode(page.signals), #"{"dialog_open":true}"#)

  let pincode = ObservationComposer.compose(facts: cartFacts, dialog: DialogFacts(kind: .prompt, text: "Pincode <new>?", defaultText: "{560001}"), stage: "cart", reads: [])
  c.equal("composer: a prompt with a default adds default=, and both strings are sanitized", observationLine(pincode, "[dialog] "),
          "[dialog] kind=prompt text=\"Pincode \u{2039}new>?\" default=\"\u{FF5B}560001}\"")

  let long = String(repeating: "x", count: 600)
  let cut = ObservationComposer.compose(facts: cartFacts, dialog: DialogFacts(kind: .prompt, text: long, defaultText: long), stage: "cart", reads: [])
  let kept = String(repeating: "x", count: 500)
  c.equal("composer: a 600-unit dialog text and default are cut to 500 units", observationLine(cut, "[dialog] "), "[dialog] kind=prompt text=\"\(kept)\" default=\"\(kept)\"")

  let read = IndexedRead(index: 0, read: ActRead(kind: "text", lines: fillerLines(20)))
  let squeezed = ObservationComposer.compose(facts: cartFacts, dialog: removeConfirm, stage: "cart", reads: [read], limits: CompositionLimits(targetUnits: 50, maxUnits: 50, replyBytes: 61_440))
  c.equal("composer: a budget fallback keeps the dialog line and the dialog_open content line",
          [observationLine(squeezed, "[dialog] "), observationLine(squeezed, "[content] ")],
          [#"[dialog] kind=confirm text="Remove Whey Protein 2 lb from the cart?""#, "[content] unavailable reason=dialog_open"])
  c.equal("composer: a squeezed dialog page names no fallback and is truncated", [squeezed.observationMeta.fallback, "\(squeezed.observationMeta.truncated)"], [nil, "true"])
}

func dialogStepChecks(_ c: Checker) {
  let click = ActionPayload(type: "click", ref: 3)
  let getText = ActionPayload(type: "get_text")
  let observeRequest = ObserveRequest(taskId: Fixture.taskId, maxChars: 8_000, deadlineMs: 4_000)

  do {
    let dialogs = FakeDialogs()
    let runtime = FakeRuntime()
    runtime.actReply = { call in
      guard call.index == 0 else { return .value(okClick) }
      dialogs.open(removeConfirm)
      return .invalid
    }
    runtime.settleReply = .value(settledOk)
    let reply = try Fixture.runner(runtime: runtime, dialogs: dialogs).step(Fixture.request([click, click]))
    c.equal("dialog: a click that opens a confirm is ok, and the next action is after_dialog", reply.results.map(line), ["ok//", "not_run/after_dialog/"])
    c.equal("dialog: settle does not run after the click that opened the dialog", runtime.settleCalls.count, 0)
    c.equal("dialog: the action after the dialog makes no runtime call", runtime.calls.count, 1)
    c.equal("dialog: the page has [dialog], [content] unavailable reason=dialog_open and dialog_open=true",
            Array(observationLines(reply.page).dropFirst(2)),
            [#"[dialog] kind=confirm text="Remove Whey Protein 2 lb from the cart?""#, "[content] unavailable reason=dialog_open", "[signals] dialog_open=true", "<</PAGE>>"])
    c.equal("dialog: the dialog page has no fallback and dialog_open in its signals", [reply.page.observationMeta.fallback, reply.page.signals.dialogOpen.map { "\($0)" }], [nil, "true"])
    c.equal("dialog: the dialog page makes no observe call", runtime.observeCalls.count, 0)
  } catch { c.check("dialog: a click opens a confirm", false, "\(error)") }

  do {
    let dialogs = FakeDialogs()
    let runtime = FakeRuntime()
    runtime.actReply = { _ in
      dialogs.open(removeConfirm)
      return .invalid
    }
    let reply = try Fixture.runner(runtime: runtime, dialogs: dialogs).step(Fixture.request([getText, click]))
    c.equal("dialog: a get_text that a dialog interrupts is not_run dialog_open", reply.results.map(line), ["not_run/dialog_open/", "not_run/after_dialog/"])
    c.equal("dialog: an interrupted get_text has no read block", observationLine(reply.page, "[read] "), nil)
  } catch { c.check("dialog: get_text interrupted", false, "\(error)") }

  for (type, expected) in [
    ("wait_for", "not_run/dialog_open/"), ("scroll", "not_run/dialog_open/"), ("scroll_to_text", "not_run/dialog_open/"),
    ("scroll_and_collect", "not_run/dialog_open/"), ("hover", "ok//"), ("press_key", "ok//"), ("input_text", "ok//"), ("select_option", "ok//"),
  ] {
    for cut in [RuntimeReply<ActOutcome>.invalid, .timedOut] {
      do {
        let dialogs = FakeDialogs()
        let runtime = FakeRuntime()
        runtime.actReply = { _ in
          dialogs.open(removeConfirm)
          return cut
        }
        let reply = try Fixture.runner(runtime: runtime, dialogs: dialogs).step(Fixture.request([ActionPayload(type: type, ref: 3), click]))
        c.equal("dialog: a \(type) that a dialog cuts off (\(describe(cut))) is \(expected)", reply.results.map(line), [expected, "not_run/after_dialog/"])
      } catch { c.check("dialog: \(type) cut off", false, "\(error)") }
    }
  }

  for (name, outcome, expected) in [
    ("an ok click", okClick, "ok//method:pointer"),
    ("a no_effect click", ActOutcome(status: .noEffect, reason: "no_change"), "no_effect/no_change/"),
  ] {
    do {
      let dialogs = FakeDialogs()
      let runtime = FakeRuntime()
      runtime.actReply = { call in
        if call.index == 0 { dialogs.open(removeConfirm) }
        return .value(outcome)
      }
      runtime.settleReply = .value(settledOk)
      let reply = try Fixture.runner(runtime: runtime, dialogs: dialogs).step(Fixture.request([click, click]))
      c.equal("dialog: \(name) whose reply came before the dialog keeps its status, and the rest is after_dialog", reply.results.map(line), [expected, "not_run/after_dialog/"])
      c.equal("dialog: \(name) that a dialog follows gets no settle", runtime.settleCalls.count, 0)
    } catch { c.check("dialog: \(name) then a dialog", false, "\(error)") }
  }

  do {
    let dialogs = FakeDialogs()
    let runtime = FakeRuntime()
    runtime.actReply = { _ in
      dialogs.open(removeConfirm)
      return .notSent(detail: "dialog_open")
    }
    let reply = try Fixture.runner(runtime: runtime, dialogs: dialogs).step(Fixture.request([click, click]))
    c.equal("dialog: a dialog that opens before the action reaches the page is not_run dialog_open", reply.results.map(line), ["not_run/dialog_open/", "not_run/after_dialog/"])
  } catch { c.check("dialog: before the page", false, "\(error)") }

  do {
    let dialogs = FakeDialogs()
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.onSettle = { _ in dialogs.open(removeConfirm) }
    runtime.settleReply = .invalid
    let reply = try Fixture.runner(runtime: runtime, dialogs: dialogs).step(Fixture.request([click, click]))
    c.equal("dialog: a dialog that opens during settle keeps the ok, and the rest is after_dialog", reply.results.map(line), ["ok//method:pointer", "not_run/after_dialog/"])
    c.equal("dialog: settle runs once and the next click never runs", [runtime.settleCalls.count, runtime.calls.count], [1, 1])
  } catch { c.check("dialog: during settle", false, "\(error)") }

  do {
    let dialogs = FakeDialogs()
    let runtime = FakeRuntime()
    runtime.actReply = { call in
      guard call.index == 1 else { return .value(readTextReply) }
      dialogs.open(removeConfirm)
      return .invalid
    }
    let reply = try Fixture.runner(runtime: runtime, dialogs: dialogs).step(Fixture.request([getText, click]))
    let chars = readTextReply.read?.lines.reduce(0) { $0 + $1.utf16.count } ?? -1
    c.equal("dialog: a get_text before the click that opens a confirm keeps its read on the dialog page",
            [reply.results.map(line).joined(separator: " "), observationLine(reply.page, "[read] ") ?? "", observationLine(reply.page, "[content] ") ?? ""],
            ["ok// ok//", "[read] index=0 kind=text chars=\(chars)", "[content] unavailable reason=dialog_open"])
  } catch { c.check("dialog: read then dialog", false, "\(error)") }

  do {
    let dialogs = FakeDialogs()
    dialogs.open(removeConfirm)
    let runtime = FakeRuntime()
    let runner = Fixture.runner(runtime: runtime, dialogs: dialogs)
    let reply = try runner.step(Fixture.request([click, click]))
    c.equal("dialog: a click while a dialog is pending is not_run dialog_open, and the rest is after_failure", reply.results.map(line), ["not_run/dialog_open/", "not_run/after_failure/"])
    c.equal("dialog: a click while a dialog is pending makes no runtime call", [runtime.calls.count, runtime.observeCalls.count], [0, 0])
    c.equal("dialog: execute_js while a dialog is pending is not_run dialog_open", line(try runner.step(Fixture.request([ActionPayload(type: "execute_js")])).results[0]), "not_run/dialog_open/")
    c.equal("dialog: observe while a dialog is pending shows the dialog with no runtime call",
            [observationLine(try runner.observe(observeRequest), "[dialog] ") ?? "", "\(runtime.observeCalls.count)"],
            [#"[dialog] kind=confirm text="Remove Whey Protein 2 lb from the cart?""#, "0"])
    c.check("dialog: readChore while a dialog is pending is no_runtime", rejection { try runner.readChore(ChorePresence(idleMs: 0, active: true, keyboard: false, loading: false)) } == .noRuntime)
    c.equal("dialog: readChore while a dialog is pending makes no runtime call", runtime.choreCalls.count, 0)
    runner.mode.set(.user)
    c.equal("dialog: user mode withholds the page while a dialog is pending", try runner.observe(observeRequest).withheld, "user_control")
  } catch { c.check("dialog: pending dialog", false, "\(error)") }

  do {
    let dialogs = FakeDialogs()
    dialogs.open(removeConfirm)
    let driver = FakeDriver()
    let reply = try Fixture.runner(driver: driver, dialogs: dialogs).step(Fixture.request([ActionPayload(type: "navigate", targetId: "t1", url: Fixture.targetURL)]))
    c.equal("dialog: a navigate while a dialog is pending still loads", [line(reply.results[0]), "\(driver.loads.count)"], ["ok//", "1"])
  } catch { c.check("dialog: navigate while pending", false, "\(error)") }

  do {
    let dialogs = FakeDialogs()
    let driver = FakeDriver()
    driver.loadOutcome = .timedOut
    driver.onLoad = { [unowned driver] in
      driver.documentCounter += 1
      dialogs.open(DialogFacts(kind: .alert, text: "Welcome"))
    }
    let runtime = FakeRuntime()
    runtime.settleReply = .value(settledOk)
    let reply = try Fixture.runner(driver: driver, runtime: runtime, dialogs: dialogs).step(Fixture.request([ActionPayload(type: "navigate", targetId: "t1", url: Fixture.targetURL), click]))
    c.equal("dialog: a navigate whose load a dialog ends is ok load_incomplete, and the rest is after_dialog", reply.results.map(line), ["ok//load_incomplete", "not_run/after_dialog/"])
    c.equal("dialog: a navigate that a dialog ends gets no settle, and the page is the dialog page with no observe call", [runtime.settleCalls.count, runtime.observeCalls.count, runtime.calls.count], [0, 0, 0])
    c.equal("dialog: the page after the navigate shows the dialog", observationLine(reply.page, "[dialog] "), #"[dialog] kind=alert text="Welcome""#)
  } catch { c.check("dialog: a dialog during a navigate", false, "\(error)") }

  do {
    let dialogs = FakeDialogs()
    let driver = FakeDriver()
    let runtime = FakeRuntime()
    runtime.observeReply = .value(productParts())
    let runner = Fixture.runner(driver: driver, runtime: runtime, dialogs: dialogs)
    _ = try runner.observe(observeRequest)
    dialogs.open(removeConfirm)
    c.equal("dialog: the dialog page keeps the last stage of the document from observe", try runner.observe(observeRequest).stage, "product")
    driver.documentCounter += 1
    c.equal("dialog: a dialog page on a newer document has stage unknown", try runner.observe(observeRequest).stage, "unknown")
  } catch { c.check("dialog: last stage from observe", false, "\(error)") }

  do {
    let dialogs = FakeDialogs()
    let runtime = FakeRuntime()
    runtime.actReply = { _ in
      dialogs.open(removeConfirm)
      return .value(okClick)
    }
    let reply = try Fixture.runner(runtime: runtime, dialogs: dialogs).step(Fixture.request([click]))
    c.equal("dialog: the dialog page keeps the stage that the click saw before it acted", reply.page.stage, "product")
  } catch { c.check("dialog: last stage from act", false, "\(error)") }

  do {
    let dialogs = FakeDialogs()
    let runtime = FakeRuntime()
    runtime.actReply = { call in
      guard call.index == 1 else { return .value(ActOutcome(status: .ok)) }
      dialogs.open(removeConfirm)
      return .invalid
    }
    runtime.settleReply = .value(SettleOutcome(result: .ok, ms: 300, stage: "cart"))
    let reply = try Fixture.runner(runtime: runtime, dialogs: dialogs).step(Fixture.request([ActionPayload(type: "hover", ref: 3), click]))
    c.equal("dialog: the dialog page keeps the stage of the last settle", reply.page.stage, "cart")
  } catch { c.check("dialog: last stage from settle", false, "\(error)") }
}

func dialogAnswerActionChecks(_ c: Checker) {
  let click = ActionPayload(type: "click", ref: 3)

  do {
    let reply = try Fixture.runner(dialogs: FakeDialogs()).step(Fixture.request([answerDialog(true)]))
    c.equal("dialog: answer_dialog with no dialog is not_run no_dialog", line(reply.results[0]), "not_run/no_dialog/")
  } catch { c.check("dialog: no dialog", false, "\(error)") }

  for (name, facts) in [("a confirm", removeConfirm), ("an alert", DialogFacts(kind: .alert, text: "Out of stock"))] {
    do {
      let dialogs = FakeDialogs()
      dialogs.open(facts)
      let reply = try Fixture.runner(dialogs: dialogs).step(Fixture.request([answerDialog(true, text: "x")]))
      c.equal("dialog: answer_dialog with text on \(name) is not_run invalid_action", line(reply.results[0]), "not_run/invalid_action/")
      c.equal("dialog: answer_dialog with text on \(name) answers nothing and the dialog stays", [dialogs.answers.isEmpty, dialogs.held != nil], [true, true])
    } catch { c.check("dialog: text on \(name)", false, "\(error)") }
  }

  do {
    let dialogs = FakeDialogs()
    dialogs.open(removeConfirm)
    let reply = try Fixture.runner(dialogs: dialogs).step(Fixture.request([answerDialog(nil)]))
    c.equal("dialog: answer_dialog with no accept is not_run invalid_action", line(reply.results[0]), "not_run/invalid_action/")
  } catch { c.check("dialog: no accept", false, "\(error)") }

  do {
    let dialogs = FakeDialogs()
    dialogs.open(removeConfirm)
    let runtime = FakeRuntime()
    runtime.outcome = .value(okClick)
    runtime.settleReply = .value(settledOk)
    let reply = try Fixture.runner(runtime: runtime, dialogs: dialogs).step(Fixture.request([answerDialog(false), click]))
    c.equal("dialog: answer_dialog accept false on a confirm is ok, and the next click runs on the resumed page", reply.results.map(line), ["ok//", "ok//method:pointer"])
    c.equal("dialog: the confirm handler gets false", dialogs.answers, [.confirm(false)])
    c.equal("dialog: answer_dialog makes no runtime call and gets no settle", [runtime.calls.count, runtime.settleCalls.count], [1, 1])
  } catch { c.check("dialog: answer then click", false, "\(error)") }

  for (facts, accept, text, expected) in [
    (DialogFacts(kind: .prompt, text: "Pincode?", defaultText: "560001"), true, "110001", DialogReply.prompt("110001")),
    (DialogFacts(kind: .prompt, text: "Pincode?", defaultText: "560001"), true, nil, .prompt("560001")),
    (DialogFacts(kind: .alert, text: "Out of stock"), false, nil, .dismiss),
    (removeConfirm, true, nil, .confirm(true)),
  ] {
    do {
      let dialogs = FakeDialogs()
      dialogs.open(facts)
      let reply = try Fixture.runner(dialogs: dialogs).step(Fixture.request([answerDialog(accept, text: text)]))
      c.equal("dialog: answer_dialog on a \(facts.kind) with accept \(accept) and text \(text ?? "absent") gives \(expected)", [line(reply.results[0])] + dialogs.answers.map { "\($0)" }, ["ok//", "\(expected)"])
    } catch { c.check("dialog: answer \(facts.kind)", false, "\(error)") }
  }

  do {
    let dialogs = FakeDialogs()
    dialogs.open(removeConfirm)
    dialogs.endsBeforeAnswer = true
    let reply = try Fixture.runner(dialogs: dialogs).step(Fixture.request([answerDialog(true)]))
    c.equal("dialog: answer_dialog on a dialog that ended before the answer is not_run no_dialog", line(reply.results[0]), "not_run/no_dialog/")
  } catch { c.check("dialog: lost race", false, "\(error)") }

  do {
    let dialogs = FakeDialogs()
    dialogs.open(removeConfirm)
    dialogs.onAnswer = { dialogs.open(DialogFacts(kind: .alert, text: "Removed")) }
    let runtime = FakeRuntime()
    let reply = try Fixture.runner(runtime: runtime, dialogs: dialogs).step(Fixture.request([answerDialog(true), click]))
    c.equal("dialog: a new dialog that the page opens after the answer stops the rest with after_dialog", reply.results.map(line), ["ok//", "not_run/after_dialog/"])
    c.equal("dialog: the page shows the new dialog", observationLine(reply.page, "[dialog] "), #"[dialog] kind=alert text="Removed""#)
  } catch { c.check("dialog: a second dialog", false, "\(error)") }

  do {
    let reply = try Fixture.runner().step(Fixture.request([answerDialog(true)]))
    c.equal("dialog: answer_dialog without a dialog port is not_run not_sent phase_unavailable", line(reply.results[0]), "not_run/not_sent/phase_unavailable")
  } catch { c.check("dialog: no port", false, "\(error)") }

  do {
    let dialogs = FakeDialogs()
    dialogs.open(removeConfirm)
    let runner = Fixture.runner(dialogs: dialogs)
    runner.mode.set(.user)
    let reply = try runner.step(Fixture.request([answerDialog(true)]))
    c.equal("dialog: answer_dialog in user mode is refused_user_control", line(reply.results[0]), "refused_user_control/user_control/")
    c.equal("dialog: answer_dialog in user mode answers nothing", dialogs.answers, [])
  } catch { c.check("dialog: user mode", false, "\(error)") }
}

func dialogLifetimeChecks(_ c: Checker) {
  let click = ActionPayload(type: "click", ref: 3)

  do {
    let clock = FakeClock()
    let dialogs = FakeDialogs()
    let driver = FakeDriver()
    let runtime = FakeRuntime.silent(advancing: clock)
    runtime.actReply = { _ in
      if runtime.calls.count == 4 { dialogs.open(removeConfirm) }
      return .timedOut
    }
    let runner = Fixture.runner(driver: driver, runtime: runtime, clock: clock, dialogs: dialogs)
    var lines: [String] = []
    for _ in 0..<4 { lines.append(line(try runner.step(Fixture.request([click])).results[0])) }
    c.equal("dialog: a click that a dialog cuts off after 90 s of silence is ok, not no_response", lines, ["outcome_unknown/deadline/", "outcome_unknown/deadline/", "outcome_unknown/deadline/", "ok//"])
    _ = try runner.step(Fixture.request([answerDialog(false)]))
    let after = line(try runner.step(Fixture.request([click])).results[0])
    c.equal("dialog: a pending dialog keeps silentSinceMs nil, so the silence count restarts after it", after, "outcome_unknown/deadline/")
    c.equal("dialog: the watchdog never rebuilds the tab of a dialog", driver.rebuilds, [])
  } catch { c.check("dialog: watchdog", false, "\(error)") }

  do {
    let dialogs = FakeDialogs()
    dialogs.open(removeConfirm)
    let runner = Fixture.runner(dialogs: dialogs)
    _ = runner.clear(ClearTaskRequest(taskId: "task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2G"))
    c.equal("dialog: clear of another task ends no dialog", [dialogs.endAllCalls == 0, dialogs.held != nil], [true, true])
    _ = runner.clear(ClearTaskRequest(taskId: Fixture.taskId))
    c.equal("dialog: clear ends every pending dialog", [dialogs.endAllCalls == 1, dialogs.held == nil], [true, true])
  }
}
