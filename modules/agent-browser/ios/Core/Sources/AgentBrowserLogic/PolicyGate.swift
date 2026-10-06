import Foundation

public struct TaskScope: Equatable {
  public let taskId: String
  public let targets: [TargetInfo]
  public let hosts: Set<String>

  public init(context: NativeTaskContext) {
    taskId = context.taskId
    targets = context.spec.targets
    hosts = Set(context.spec.targets.flatMap { $0.scopeHosts.map { $0.lowercased() } })
  }

  public func allows(host: String) -> Bool {
    let host = host.lowercased()
    return hosts.contains { host == $0 || host.hasSuffix("." + $0) }
  }
}

public enum SitePolicy {
  public static let checkoutSegments: Set<String> = ["checkout", "payment", "payments", "pay"]

  public static func isCheckoutRoute(_ url: URL) -> Bool {
    url.path.split(separator: "/").contains { checkoutSegments.contains($0.lowercased()) }
  }

  public static func isCartAdd(_ url: URL) -> Bool {
    guard let host = url.host?.lowercased(), host == "amazon.in" || host.hasSuffix(".amazon.in") else { return false }
    return url.path.lowercased() == "/gp/aws/cart/add.html"
  }

  public static let paymentHostSuffixes: [String] = [
    "razorpay.com", "payu.in", "payumoney.com", "paytm.in", "paytm.com", "phonepe.com",
    "cashfree.com", "juspay.in", "ccavenue.com", "billdesk.com", "stripe.com", "paypal.com",
  ]

  public static func isPaymentHost(_ host: String) -> Bool {
    let host = host.lowercased()
    return paymentHostSuffixes.contains { host == $0 || host.hasSuffix("." + $0) }
  }

  public static func isCheckoutOrPayment(_ url: URL) -> Bool {
    isCheckoutRoute(url) || (url.host.map(isPaymentHost) ?? false)
  }
}

public enum GateDecision: Equatable {
  case allow
  case block(status: ActionStatus, reason: String, detail: String)
}

public enum PolicyGate {
  public static func checkNavigate(targetId: String?, url: String?, scope: TaskScope) -> GateDecision {
    guard let targetId, let url, let parsed = URL(string: url) else {
      return .block(status: .notRun, reason: "invalid_action", detail: "navigate_fields")
    }
    guard parsed.scheme?.lowercased() == "https" else {
      return .block(status: .scopeBlocked, reason: "external_scheme", detail: "scheme")
    }
    guard let host = parsed.host, scope.allows(host: host) else {
      return .block(status: .scopeBlocked, reason: "host_outside_scope", detail: "host")
    }
    guard scope.targets.contains(where: { $0.targetId == targetId && $0.url == url }) else {
      return .block(status: .notRun, reason: "target_unknown", detail: "target_url_pair")
    }
    if SitePolicy.isCheckoutRoute(parsed) {
      return .block(status: .commitBlocked, reason: "cart_cta", detail: "checkout_route")
    }
    return .allow
  }
}
