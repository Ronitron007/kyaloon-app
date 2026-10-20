import Foundation

public final class Presence {
  private let lock = NSLock()
  private var activityMs: Int
  private var keyboardUp = false

  public init(nowMs: Int) {
    activityMs = nowMs
  }

  public func stamp(nowMs: Int) {
    lock.withLock { activityMs = max(activityMs, nowMs) }
  }

  public var keyboard: Bool {
    lock.withLock { keyboardUp }
  }

  public func set(keyboard up: Bool) {
    lock.withLock { keyboardUp = up }
  }

  public func idleMs(nowMs: Int) -> Int {
    lock.withLock { max(nowMs - activityMs, 0) }
  }

  public func quiet(minIdleMs: Int, nowMs: Int, active: Bool) -> Bool {
    active && !keyboard && idleMs(nowMs: nowMs) >= minIdleMs
  }
}
