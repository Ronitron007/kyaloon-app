import Foundation

public struct RecoverySettings: Equatable {
  public var deadTabLimitMs: Int

  public init(deadTabLimitMs: Int) {
    self.deadTabLimitMs = deadTabLimitMs
  }

  public static let standard = RecoverySettings(deadTabLimitMs: 120_000)
}

public enum TabRecovery {
  public static func mayReload(_ url: URL) -> Bool {
    url.scheme?.lowercased() == "https" && !SitePolicy.isCheckoutOrPayment(url) && !SitePolicy.isCartAdd(url)
  }

  public static func mayReload(current: URL?, target: URL) -> Bool {
    guard mayReload(target) else { return false }
    guard let current else { return true }
    return !SitePolicy.isCheckoutOrPayment(current) && !SitePolicy.isCartAdd(current)
  }
}
