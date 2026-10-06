import Dispatch
import Foundation

/// Agent mode or user mode (spec section 10).
public enum BrowserMode: String, Codable, Equatable {
  case agent
  case user
}

/// The current mode. The first user touch sets `.user`. Only Resume sets `.agent` again.
public final class ModeState {
  private let lock = NSLock()
  private var current: BrowserMode = .agent
  private var observers: [(BrowserMode) -> Void] = []

  public init() {}

  public var mode: BrowserMode {
    lock.lock()
    defer { lock.unlock() }
    return current
  }

  public func set(_ mode: BrowserMode) {
    lock.lock()
    let changed = current != mode
    current = mode
    let toNotify = observers
    lock.unlock()
    if changed { toNotify.forEach { $0(mode) } }
  }

  public func observe(_ observer: @escaping (BrowserMode) -> Void) {
    lock.lock()
    observers.append(observer)
    lock.unlock()
  }
}

public protocol MonotonicClock: AnyObject {
  func nowMs() -> Int
}

public final class SystemClock: MonotonicClock {
  public init() {}
  public func nowMs() -> Int { Int(DispatchTime.now().uptimeNanoseconds / 1_000_000) }
}

public enum LoadOutcome: Equatable {
  case finished
  case failed
  case timedOut
  case noHistory
  /// The web content process of the tab died before the navigation ended (spec section 11).
  case processTerminated
}

/// The native browser that the step runner drives. Node 12 implements it with WKWebView.
/// The runner calls it on its own queue, never on the main thread.
public protocol PageDriver: AnyObject {
  func currentPage() -> PageFacts
  func load(_ url: URL, deadlineMs: Int) -> LoadOutcome
  /// The URL of the back item of the active tab, or nil when there is no history.
  func backURL() -> URL?
  func goBack(deadlineMs: Int) -> LoadOutcome
  func switchTab(to index: Int) -> Bool
}

public struct RuntimeActResult: Equatable {
  public var status: ActionStatus
  public var reason: String?
  public var detail: String?

  public init(status: ActionStatus, reason: String? = nil, detail: String? = nil) {
    self.status = status
    self.reason = reason
    self.detail = detail
  }
}

/// The page runtime (node 13). It runs page actions inside the page.
public protocol PageRuntime: AnyObject {
  func act(_ action: ActionPayload, index: Int, deadlineMs: Int) -> RuntimeActResult
}

/// Phase A has no page runtime. Every page action is `not_run` until node 13 lands.
public final class UnavailableRuntime: PageRuntime {
  public init() {}
  public func act(_ action: ActionPayload, index: Int, deadlineMs: Int) -> RuntimeActResult {
    RuntimeActResult(status: .notRun, reason: "not_sent", detail: "runtime_unavailable")
  }
}
