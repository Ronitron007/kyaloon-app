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
  var loadOutcome: LoadOutcome = .finished
  var backOutcome: LoadOutcome = .finished
  var back: URL? = URL(string: "https://blinkit.com/")
  var tabCount = 1
  private(set) var loads: [(url: URL, deadlineMs: Int)] = []
  private(set) var backs = 0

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

  func switchTab(to index: Int) -> Bool {
    guard index < tabCount else { return false }
    facts.tabIndex = index
    return true
  }
}

final class FakeRuntime: PageRuntime {
  var outcome = RuntimeActResult(status: .ok)
  var onAct: ((Int) -> Void)?
  private(set) var acted: [ActionPayload] = []

  func act(_ action: ActionPayload, index: Int, deadlineMs: Int) -> RuntimeActResult {
    acted.append(action)
    onAct?(index)
    return outcome
  }
}

extension Fixture {
  static func runner(driver: FakeDriver = FakeDriver(), runtime: PageRuntime = FakeRuntime(), clock: FakeClock = FakeClock()) -> StepRunner {
    let runner = StepRunner(driver: driver, runtime: runtime, mode: ModeState(), clock: clock)
    _ = runner.configure(context())
    return runner
  }
}
