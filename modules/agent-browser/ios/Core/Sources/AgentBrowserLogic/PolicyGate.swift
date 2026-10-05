import Foundation

/// The hosts and targets of the configured task (node 06 `configureTask`).
public struct TaskScope: Equatable {
  public let taskId: String
  public let targets: [TargetInfo]
  public let hosts: Set<String>

  public init(context: NativeTaskContext) {
    taskId = context.taskId
    targets = context.spec.targets
    hosts = Set(context.spec.targets.flatMap { $0.scopeHosts.map { $0.lowercased() } })
  }

  /// A scope host, or a subdomain of one.
  public func allows(host: String) -> Bool {
    let host = host.lowercased()
    return hosts.contains { host == $0 || host.hasSuffix("." + $0) }
  }
}

/// Site rules that native code enforces, whatever the model asks.
public enum SitePolicy {
  /// Never open these routes by URL. A direct load of Blinkit `/checkout` started a payment
  /// transaction that locked the cart (probe, 2026-10-05). The agent reaches checkout only
  /// through the site's own cart button.
  public static let checkoutSegments: Set<String> = ["checkout", "payment", "payments", "pay"]

  /// A path segment that is a checkout word, at any depth: `/checkout`, `/shop/checkout/address`.
  /// A segment must equal the word, so `/prn/checkout-cookies` does not match.
  public static func isCheckoutRoute(_ url: URL) -> Bool {
    url.path.split(separator: "/").contains { checkoutSegments.contains($0.lowercased()) }
  }

  /// The Amazon cart-add URL of a contract target (entry `amazon_cart_add`). A load of it adds
  /// the item again, so native code never repeats it by itself.
  public static func isCartAdd(_ url: URL) -> Bool {
    guard let host = url.host?.lowercased(), host == "amazon.in" || host.hasSuffix(".amazon.in") else { return false }
    return url.path.lowercased() == "/gp/aws/cart/add.html"
  }

  /// Payment provider hosts. A suffix matches the host itself and its subdomains.
  /// The list is broad on purpose: a wrong match only stops an automatic reload.
  public static let paymentHostSuffixes: [String] = [
    "razorpay.com", "payu.in", "payumoney.com", "paytm.in", "paytm.com", "phonepe.com",
    "cashfree.com", "juspay.in", "ccavenue.com", "billdesk.com", "stripe.com", "paypal.com",
  ]

  public static func isPaymentHost(_ host: String) -> Bool {
    let host = host.lowercased()
    return paymentHostSuffixes.contains { host == $0 || host.hasSuffix("." + $0) }
  }

  /// A checkout route of any site, or any page of a payment provider.
  public static func isCheckoutOrPayment(_ url: URL) -> Bool {
    isCheckoutRoute(url) || (url.host.map(isPaymentHost) ?? false)
  }
}

public enum GateDecision: Equatable {
  case allow
  case block(status: ActionStatus, reason: String, detail: String)
}

/// The phase A policy gate. Phase C adds the order gate for clicks, the secret gate and the power rules.
public enum PolicyGate {
  /// A `navigate` must name a pinned target, use that target's URL, stay in scope,
  /// and must not be a checkout route.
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
