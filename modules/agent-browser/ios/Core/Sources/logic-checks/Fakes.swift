import Foundation
import AgentBrowserLogic

final class FakeClock: MonotonicClock {
  var now = 1_000
  var stepPerRead = 0
  var onRead: ((Int) -> Void)?
  private var reads = 0
  func nowMs() -> Int {
    now += stepPerRead
    reads += 1
    onRead?(reads)
    return now
  }
}

final class FakeDriver: PageDriver {
  var facts = PageFacts(url: URL(string: "https://blinkit.com/prn/whey/prid/1"), title: "Whey | Blinkit")
  var documentCounter = 3
  var loadOutcome: LoadOutcome = .finished
  var backOutcome: LoadOutcome = .finished
  var forwardOutcome: LoadOutcome = .finished
  var reloadOutcome: LoadOutcome = .finished
  var back: URL? = URL(string: "https://blinkit.com/")
  var forward: URL?
  var tabCount = 1
  private(set) var loads: [(url: URL, deadlineMs: Int)] = []
  private(set) var backs = 0
  private(set) var forwards = 0
  private(set) var reloads = 0
  private(set) var rebuilds: [URL] = []

  func currentPage() -> PageFacts { facts }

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
    forwards += 1
    return forwardOutcome
  }

  func reload(deadlineMs: Int) -> LoadOutcome {
    reloads += 1
    return reloadOutcome
  }

  func switchTab(to index: Int) -> Bool {
    guard index < tabCount else { return false }
    facts.tabIndex = index
    return true
  }

  func rebuildActiveTab(at url: URL) -> Bool {
    rebuilds.append(url)
    documentCounter += 1
    return true
  }
}

final class FakeRuntime: PageRuntime {
  var outcome: RuntimeReply<ActOutcome> = .value(ActOutcome(status: .ok))
  var onAct: ((Int) -> Void)?
  private(set) var calls: [ActCall] = []
  private(set) var deadlines: [Int] = []

  var acted: [ActionPayload] { calls.map(\.action) }

  func observe(_ call: ObserveCall, deadlineMs: Int) -> RuntimeReply<ObserveParts> { .notSent(detail: "runtime_unavailable") }

  func act(_ call: ActCall, deadlineMs: Int) -> RuntimeReply<ActOutcome> {
    calls.append(call)
    deadlines.append(deadlineMs)
    onAct?(call.index)
    return outcome
  }

  func settle(_ call: SettleCall, deadlineMs: Int) -> RuntimeReply<SettleOutcome> { .notSent(detail: "runtime_unavailable") }
  func locate(_ call: LocateCall, deadlineMs: Int) -> RuntimeReply<LocateOutcome> { .notSent(detail: "runtime_unavailable") }
  func signals(deadlineMs: Int) -> RuntimeReply<Signals> { .notSent(detail: "runtime_unavailable") }
}

extension Fixture {
  static func runner(driver: FakeDriver = FakeDriver(), runtime: PageRuntime = FakeRuntime(), clock: FakeClock = FakeClock()) -> StepRunner {
    let runner = StepRunner(driver: driver, runtime: runtime, mode: ModeState(), clock: clock)
    _ = runner.configure(context())
    return runner
  }
}
