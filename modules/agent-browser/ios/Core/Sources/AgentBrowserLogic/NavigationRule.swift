import Foundation

public enum SchemeClass: Equatable {
  case web
  case paymentApp
  case refused
}

public enum NavigationRule {
  public static let webSchemes: Set<String> = ["https", "about", "blob"]
  public static let paymentAppSchemes: Set<String> = ["upi", "tez", "phonepe", "paytmmp", "credpay", "bhim"]

  public static func classify(scheme: String?) -> SchemeClass {
    guard let scheme = scheme?.lowercased() else { return .refused }
    if webSchemes.contains(scheme) { return .web }
    if paymentAppSchemes.contains(scheme) { return .paymentApp }
    return .refused
  }

  public static func allows(scheme: String?, isFormResubmission: Bool) -> Bool {
    classify(scheme: scheme) == .web && !isFormResubmission
  }
}
