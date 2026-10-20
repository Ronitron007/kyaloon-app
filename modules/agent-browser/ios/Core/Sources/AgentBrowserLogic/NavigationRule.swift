import Foundation

public enum NavigationRule {
  public static func allows(scheme: String?, isFormResubmission: Bool) -> Bool {
    guard let scheme = scheme?.lowercased(), ["https", "about", "blob"].contains(scheme) else { return false }
    return !isFormResubmission
  }
}
