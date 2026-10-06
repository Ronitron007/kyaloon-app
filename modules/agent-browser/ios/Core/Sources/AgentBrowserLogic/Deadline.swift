import Dispatch
import Foundation

public enum DeadlineOutcome<Value> {
  case value(Value)
  case timedOut
}

public enum Deadline {
  public static func wait<Value>(
    milliseconds: Int,
    work: (@escaping (Value) -> Void) -> Void
  ) -> DeadlineOutcome<Value> {
    let box = OneShot<Value>()
    let semaphore = DispatchSemaphore(value: 0)
    let timer = DispatchSource.makeTimerSource(queue: .global(qos: .userInitiated))
    timer.schedule(deadline: .now() + .milliseconds(max(0, milliseconds)))
    timer.setEventHandler {
      if box.settle(.timedOut) { semaphore.signal() }
    }
    timer.resume()
    work { value in
      if box.settle(.value(value)) { semaphore.signal() }
    }
    semaphore.wait()
    timer.cancel()
    return box.outcome ?? .timedOut
  }
}

final class OneShot<Value> {
  private let lock = NSLock()
  private(set) var outcome: DeadlineOutcome<Value>?

  func settle(_ candidate: DeadlineOutcome<Value>) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    guard outcome == nil else { return false }
    outcome = candidate
    return true
  }
}
