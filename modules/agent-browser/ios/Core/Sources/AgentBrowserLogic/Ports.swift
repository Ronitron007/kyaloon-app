import Dispatch
import Foundation

public enum BrowserMode: String, Codable, Equatable {
  case agent
  case user
}

public struct ModeStamp: Codable, Equatable {
  public let mode: BrowserMode
  public let gen: Int

  public init(mode: BrowserMode, gen: Int) {
    self.mode = mode
    self.gen = gen
  }
}

public final class ModeState {
  private let lock = NSLock()
  private var current = ModeStamp(mode: .agent, gen: 0)
  private var observers: [(ModeStamp) -> Void] = []

  public init() {}

  public var mode: BrowserMode { stamp.mode }

  public var stamp: ModeStamp {
    lock.lock()
    defer { lock.unlock() }
    return current
  }

  @discardableResult
  public func set(_ mode: BrowserMode) -> ModeStamp {
    lock.lock()
    let changed = current.mode != mode
    if changed { current = ModeStamp(mode: mode, gen: current.gen + 1) }
    let stamp = current
    let toNotify = observers
    lock.unlock()
    if changed { toNotify.forEach { $0(stamp) } }
    return stamp
  }

  public func observe(_ observer: @escaping (ModeStamp) -> Void) {
    lock.lock()
    observers.append(observer)
    lock.unlock()
  }
}

public protocol MonotonicClock: AnyObject {
  func nowMs() -> Int
  func pause(ms: Int)
}

public final class SystemClock: MonotonicClock {
  public init() {}
  public func nowMs() -> Int { Int(DispatchTime.now().uptimeNanoseconds / 1_000_000) }
  public func pause(ms: Int) {
    let _: DeadlineOutcome<Void> = Deadline.wait(milliseconds: ms) { _ in }
  }
}

public enum LoadOutcome: Equatable {
  case finished
  case failed
  case timedOut
  case noHistory
  case processTerminated
}

public protocol PageDriver: AnyObject {
  func currentPage() -> PageFacts
  var documentCounter: Int { get }
  func load(_ url: URL, deadlineMs: Int) -> LoadOutcome
  func backURL() -> URL?
  func goBack(deadlineMs: Int) -> LoadOutcome
  func forwardURL() -> URL?
  func goForward(deadlineMs: Int) -> LoadOutcome
  func reload(deadlineMs: Int) -> LoadOutcome
  func switchTab(to index: Int) -> Bool
  func lastCommittedGetURL() -> URL?
  func recoverActiveTab(at url: URL?) -> RebuildOutcome
  func beginCheckoutGuard()
  func endCheckoutGuard() -> Bool
}

public enum RuntimeReply<Value> {
  case value(Value)
  case timedOut
  case invalid
  case notSent(detail: String)
}

extension RuntimeReply: Equatable where Value: Equatable {}

public protocol PageRuntime: AnyObject {
  func observe(_ call: ObserveCall, deadlineMs: Int) -> RuntimeReply<ObserveParts>
  func act(_ call: ActCall, deadlineMs: Int) -> RuntimeReply<ActOutcome>
  func settle(_ call: SettleCall, deadlineMs: Int) -> RuntimeReply<SettleOutcome>
  func locate(_ call: LocateCall, deadlineMs: Int) -> RuntimeReply<LocateOutcome>
  func signals(deadlineMs: Int) -> RuntimeReply<Signals>
  func chore(_ call: ChoreCall, deadlineMs: Int) -> RuntimeReply<[String: Bool]>
}
