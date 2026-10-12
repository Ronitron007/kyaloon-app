import Foundation

public final class AppActivity {
  private let lock = NSLock()
  private var active: Bool

  public init(active: Bool = true) {
    self.active = active
  }

  public var isActive: Bool {
    lock.withLock { active }
  }

  public func set(active: Bool) {
    lock.withLock { self.active = active }
  }
}
