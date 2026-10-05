import Dispatch
import Foundation

/// The result of a wait that has a deadline.
public enum DeadlineOutcome<Value> {
  case value(Value)
  case timedOut
}

/// Races a piece of work against a GCD timer (`DispatchSourceTimer`).
///
/// Spec rule 1.4.3: never use `Task.sleep` for a deadline. Minis measured a 10 s
/// `Task.sleep` at about 42 s in the background. The timer uses the monotonic `DispatchTime`
/// clock, so a change of the device clock does not move it. This clock stops while the device
/// sleeps. Phase B sets the background rules (spec section 11).
public enum Deadline {
  /// Starts `work`, then blocks the calling thread until `work` calls its completion
  /// or `milliseconds` pass. The first of the two wins. A late completion is ignored.
  ///
  /// Never call this on the main thread when `work` needs the main thread.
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

/// Keeps the first outcome only.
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
