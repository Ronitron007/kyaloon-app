import Foundation

/// Recovery settings (spec section 4.4). Owner decision, 2026-10-05: the dead-tab limit is
/// 120 s, as a setting. A dead tab shows only on page calls, so the phase B watchdog reads it.
public struct RecoverySettings: Equatable {
  public var deadTabLimitMs: Int

  public init(deadTabLimitMs: Int) {
    self.deadTabLimitMs = deadTabLimitMs
  }

  public static let standard = RecoverySettings(deadTabLimitMs: 120_000)
}

/// The one place that decides if native code may load a page again by itself.
public enum TabRecovery {
  /// Owner decision, 2026-10-05: never rebuild or reload a tab on a checkout or payment page.
  /// A direct load of Blinkit `/checkout` started a payment transaction and locked the cart
  /// (probe, 2026-10-05). An automatic reload of such a page can do the same harm.
  public static func mayReload(_ url: URL) -> Bool {
    url.scheme?.lowercased() == "https" && !SitePolicy.isCheckoutOrPayment(url) && !SitePolicy.isCartAdd(url)
  }

  /// The page on screen can differ from the reload target: a script can move the page to
  /// `/checkout` with `history.pushState`, and that makes no new committed page. Native code
  /// reloads only when the target may reload and the page on screen is not a checkout,
  /// payment or cart-add page. With no page on screen, the target rule decides.
  public static func mayReload(current: URL?, target: URL) -> Bool {
    guard mayReload(target) else { return false }
    guard let current else { return true }
    return !SitePolicy.isCheckoutOrPayment(current) && !SitePolicy.isCartAdd(current)
  }
}
