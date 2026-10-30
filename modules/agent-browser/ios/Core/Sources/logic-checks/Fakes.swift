import Foundation
import AgentBrowserLogic

final class FakeClock: MonotonicClock {
  var now = 1_000
  var stepPerRead = 0
  var onRead: ((Int) -> Void)?
  private(set) var pauses: [Int] = []
  private var reads = 0
  func nowMs() -> Int {
    now += stepPerRead
    reads += 1
    onRead?(reads)
    return now
  }

  func pause(ms: Int) {
    pauses.append(ms)
    now += ms
  }
}

struct FakeTab {
  var url: URL?
  var title: String
  var opener: Int?
  var popup: Bool
}

final class FakeDriver: PageDriver, TabPort {
  var facts = PageFacts(url: URL(string: "https://blinkit.com/prn/whey/prid/1"), title: "Whey | Blinkit")
  var documentCounter = 3
  var loadOutcome: LoadOutcome = .finished
  var backOutcome: LoadOutcome = .finished
  var back: URL? = URL(string: "https://blinkit.com/")
  var forward: URL?
  var lastCommittedGet: URL? = URL(string: "https://blinkit.com/prn/whey/prid/1")
  var openOutcome: LoadOutcome = .finished
  private(set) var tabs = [FakeTab(url: nil, title: "", opener: nil, popup: false)]
  private(set) var active = 0
  private(set) var loads: [(url: URL, deadlineMs: Int)] = []
  private(set) var opens: [(url: URL, deadlineMs: Int)] = []
  private(set) var backs = 0
  private(set) var forwards: [Int] = []
  private(set) var reloads: [Int] = []
  private(set) var rebuilds: [URL] = []
  private(set) var recoveries: [URL?] = []
  private(set) var checkoutGuard = CheckoutGuard()
  private(set) var guardBegins = 0

  func currentPage() -> PageFacts {
    var page = facts
    page.tabIndex = active
    page.tabCount = tabs.count
    return page
  }

  var onLoad: (() -> Void)?

  func load(_ url: URL, deadlineMs: Int) -> LoadOutcome {
    loads.append((url, deadlineMs))
    onLoad?()
    if loadOutcome == .finished { facts.url = url }
    return loadOutcome
  }

  func blockNextLoad() -> (entered: DispatchSemaphore, release: DispatchSemaphore) {
    let entered = DispatchSemaphore(value: 0)
    let release = DispatchSemaphore(value: 0)
    onLoad = { [weak self] in
      self?.onLoad = nil
      entered.signal()
      release.wait()
    }
    return (entered, release)
  }

  func backURL() -> URL? { back }

  func goBack(deadlineMs: Int) -> LoadOutcome {
    backs += 1
    return backOutcome
  }

  func forwardURL() -> URL? { forward }

  func goForward(deadlineMs: Int) -> LoadOutcome {
    forwards.append(deadlineMs)
    return .finished
  }

  func reload(deadlineMs: Int) -> LoadOutcome {
    reloads.append(deadlineMs)
    return .finished
  }

  func switchTab(to index: Int) -> Bool {
    guard tabs.indices.contains(index) else { return false }
    show(index)
    return true
  }

  func lastCommittedGetURL() -> URL? { lastCommittedGet }

  func recoverActiveTab(at url: URL?) -> RebuildOutcome {
    recoveries.append(url)
    if tabs[active].popup, tabs.count > 1 {
      close(at: active)
      return .closed
    }
    guard let url else { return .refused }
    rebuilds.append(url)
    documentCounter += 1
    return .rebuilt
  }

  func beginCheckoutGuard() {
    guardBegins += 1
    checkoutGuard.begin()
  }

  func endCheckoutGuard() -> Bool {
    checkoutGuard.end()
  }

  @discardableResult
  func pageNavigates(to url: URL, mode: BrowserMode = .agent) -> Bool {
    guard checkoutGuard.admits(url, mode: mode) else { return false }
    facts.url = url
    documentCounter += 1
    return true
  }

  func popup(_ url: URL, title: String = "") {
    add(FakeTab(url: url, title: title, opener: active, popup: true))
  }

  func openTab(_ url: URL, deadlineMs: Int) -> TabOpen {
    opens.append((url, deadlineMs))
    guard tabs.count < TabRule.maxTabs else { return .atLimit }
    add(FakeTab(url: url, title: "", opener: nil, popup: false))
    return .opened(openOutcome)
  }

  func closeTab(at index: Int) -> TabClose {
    guard tabs.indices.contains(index) else { return .missing }
    guard tabs.count > 1 else { return .lastTab }
    close(at: index)
    return .closed
  }

  func listTabs() -> [TabFacts] {
    save()
    return tabs.enumerated().map { TabFacts(index: $0.offset, url: $0.element.url, title: $0.element.title, active: $0.offset == active) }
  }

  private func add(_ tab: FakeTab) {
    tabs.append(tab)
    show(tabs.count - 1)
  }

  private func close(at index: Int) {
    save()
    let next = TabRule.activeAfterClose(closing: index, active: active, opener: tabs[index].opener)
    tabs.remove(at: index)
    for i in tabs.indices {
      guard let opener = tabs[i].opener else { continue }
      tabs[i].opener = opener == index ? nil : opener > index ? opener - 1 : opener
    }
    active = next
    load(tabs[next])
  }

  private func show(_ index: Int) {
    save()
    active = index
    load(tabs[index])
  }

  private func save() {
    tabs[active].url = facts.url
    tabs[active].title = facts.title
  }

  private func load(_ tab: FakeTab) {
    facts.url = tab.url
    facts.title = tab.title
    documentCounter += 1
  }
}

final class FakeRuntime: PageRuntime {
  var outcome: RuntimeReply<ActOutcome> = .value(ActOutcome(status: .ok))
  var actReply: ((ActCall) -> RuntimeReply<ActOutcome>)?
  var onAct: ((Int) -> Void)?
  var settleReply: RuntimeReply<SettleOutcome> = .notSent(detail: "runtime_unavailable")
  var settleLatencyMs: Int?
  var onSettle: ((SettleCall) -> Void)?
  var signalsReplies: [RuntimeReply<Signals>] = []
  var onSignals: ((Int) -> Void)?
  var locateReply: RuntimeReply<LocateOutcome> = .notSent(detail: "runtime_unavailable")
  var observeReply: RuntimeReply<ObserveParts> = .notSent(detail: "runtime_unavailable")
  var observeReplyAfterMs: Int?
  var choreReply: RuntimeReply<[String: Bool]> = .notSent(detail: "runtime_unavailable")
  var onChore: ((ChoreCall) -> Void)?
  private(set) var choreCalls: [ChoreCall] = []
  private(set) var choreDeadlines: [Int] = []
  private(set) var calls: [ActCall] = []
  private(set) var deadlines: [Int] = []
  private(set) var settleCalls: [SettleCall] = []
  private(set) var settleDeadlines: [Int] = []
  private(set) var signalsCalls = 0
  private(set) var locateCalls: [LocateCall] = []
  private(set) var observeCalls: [ObserveCall] = []
  private(set) var observeDeadlines: [Int] = []
  private(set) var events: [String] = []

  static func silent(advancing clock: FakeClock) -> FakeRuntime {
    let runtime = FakeRuntime()
    runtime.outcome = .timedOut
    runtime.observeReply = .timedOut
    runtime.onAct = { _ in clock.now += 30_000 }
    return runtime
  }

  var acted: [ActionPayload] { calls.map { try! ContractCoding.decode(ActionPayload.self, from: $0.rawAction) } }

  func observe(_ call: ObserveCall, deadlineMs: Int) -> RuntimeReply<ObserveParts> {
    events.append("observe")
    observeCalls.append(call)
    observeDeadlines.append(deadlineMs)
    if let observeReplyAfterMs, observeReplyAfterMs > deadlineMs { return .timedOut }
    return observeReply
  }

  func act(_ call: ActCall, deadlineMs: Int) -> RuntimeReply<ActOutcome> {
    events.append("act")
    calls.append(call)
    deadlines.append(deadlineMs)
    onAct?(call.index)
    return actReply?(call) ?? outcome
  }

  func settle(_ call: SettleCall, deadlineMs: Int) -> RuntimeReply<SettleOutcome> {
    events.append("settle")
    settleCalls.append(call)
    settleDeadlines.append(deadlineMs)
    onSettle?(call)
    if let settleLatencyMs, call.capMs + settleLatencyMs > deadlineMs { return .timedOut }
    return settleReply
  }

  func locate(_ call: LocateCall, deadlineMs: Int) -> RuntimeReply<LocateOutcome> {
    events.append("locate")
    locateCalls.append(call)
    return locateReply
  }

  func signals(deadlineMs: Int) -> RuntimeReply<Signals> {
    events.append("signals")
    signalsCalls += 1
    onSignals?(signalsCalls)
    guard let last = signalsReplies.last else { return .notSent(detail: "runtime_unavailable") }
    return signalsCalls <= signalsReplies.count ? signalsReplies[signalsCalls - 1] : last
  }

  func chore(_ call: ChoreCall, deadlineMs: Int) -> RuntimeReply<[String: Bool]> {
    events.append("chore")
    choreCalls.append(call)
    choreDeadlines.append(deadlineMs)
    onChore?(call)
    return choreReply
  }
}

final class UnavailableRuntime: PageRuntime {
  func observe(_ call: ObserveCall, deadlineMs: Int) -> RuntimeReply<ObserveParts> { unavailable() }
  func act(_ call: ActCall, deadlineMs: Int) -> RuntimeReply<ActOutcome> { unavailable() }
  func settle(_ call: SettleCall, deadlineMs: Int) -> RuntimeReply<SettleOutcome> { unavailable() }
  func locate(_ call: LocateCall, deadlineMs: Int) -> RuntimeReply<LocateOutcome> { unavailable() }
  func signals(deadlineMs: Int) -> RuntimeReply<Signals> { unavailable() }
  func chore(_ call: ChoreCall, deadlineMs: Int) -> RuntimeReply<[String: Bool]> { unavailable() }

  private func unavailable<Value>() -> RuntimeReply<Value> {
    .notSent(detail: "runtime_unavailable")
  }
}

extension Fixture {
  static func runner(
    driver: FakeDriver = FakeDriver(),
    runtime: PageRuntime = FakeRuntime(),
    clock: FakeClock = FakeClock(),
    activity: AppActivity = AppActivity(),
    location: LocationProvider? = nil,
    dialogs: DialogPort? = nil,
    tabs: TabPort? = nil,
    scripts: ScriptPort? = nil,
    onHighlight: ((PageRect) -> Void)? = nil
  ) -> StepRunner {
    let runner = StepRunner(driver: driver, runtime: runtime, mode: ModeState(), clock: clock, activity: activity, location: location, dialogs: dialogs, tabs: tabs, scripts: scripts, onHighlight: onHighlight)
    _ = runner.configure(context())
    return runner
  }
}

final class FakeOpener: ExternalAppOpener {
  private(set) var opened: [URL] = []
  private var waiting: [(Bool) -> Void] = []
  var onOpen: ((URL) -> Void)?

  func open(_ url: URL, completion: @escaping (Bool) -> Void) {
    opened.append(url)
    onOpen?(url)
    waiting.append(completion)
  }

  func answer(_ found: Bool) {
    guard !waiting.isEmpty else { return }
    waiting.removeFirst()(found)
  }
}

final class FakeDialogs: DialogPort {
  private(set) var held: HeldDialog?
  private(set) var answers: [DialogReply] = []
  private(set) var endAllCalls = 0
  var endsBeforeAnswer = false
  var onAnswer: (() -> Void)?
  private var tokens = 0

  func open(_ facts: DialogFacts) {
    tokens += 1
    held = HeldDialog(token: tokens, facts: facts)
  }

  func activeDialog() -> HeldDialog? { held }

  func answer(_ token: Int, with reply: DialogReply) -> Bool {
    if endsBeforeAnswer { held = nil }
    guard held?.token == token else { return false }
    held = nil
    answers.append(reply)
    onAnswer?()
    return true
  }

  func endAll() {
    endAllCalls += 1
    held = nil
  }
}

final class FakeScripts: ScriptPort {
  var probeReply: RuntimeReply<ProbeReply> = .value(ProbeReply(stage: "product", secretFocused: false, href: Fixture.targetURL))
  var runReply: RuntimeReply<ScriptRun> = .value(.returned(#"{"price_inr":194,"in_stock":true,"sku":"W2LB"}"#))
  var onProbe: (() -> Void)?
  var onRun: (() -> Void)?
  private(set) var probes: [(call: ProbeCall, deadlineMs: Int)] = []
  private(set) var runs: [(script: String, world: ScriptWorld, document: Int, href: String, deadlineMs: Int)] = []

  func probe(_ call: ProbeCall, deadlineMs: Int) -> RuntimeReply<ProbeReply> {
    probes.append((call, deadlineMs))
    onProbe?()
    return probeReply
  }

  func run(_ script: String, world: ScriptWorld, document: Int, href: String, deadlineMs: Int) -> RuntimeReply<ScriptRun> {
    runs.append((script, world, document, href, deadlineMs))
    onRun?()
    return runReply
  }
}
