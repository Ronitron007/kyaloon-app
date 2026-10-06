import Foundation

/// The phase A navigation rule of the web view (spec section 7, phase A part).
/// Phase C adds the full navigation policy: scope, app schemes and universal links.
public enum NavigationRule {
  /// Only `https`, `about` and `blob` pages load.
  /// A form resubmission never loads. It is a back or a reload to a page that a POST request
  /// made, and WebKit then sends the form again. The form can be an order or a payment.
  public static func allows(scheme: String?, isFormResubmission: Bool) -> Bool {
    guard let scheme = scheme?.lowercased(), ["https", "about", "blob"].contains(scheme) else { return false }
    return !isFormResubmission
  }
}
