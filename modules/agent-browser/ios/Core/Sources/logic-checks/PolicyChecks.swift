import Foundation
import AgentBrowserLogic

func policyChecks(_ c: Checker) {
  let scope = TaskScope(context: Fixture.context())
  c.check("scope: a scope host is allowed", scope.allows(host: "blinkit.com"))
  c.check("scope: a subdomain of a scope host is allowed", scope.allows(host: "www.blinkit.com"))
  c.check("scope: a lookalike host is refused", !scope.allows(host: "evilblinkit.com"))
  c.check("scope: another site is refused", !scope.allows(host: "zeptonow.com"))

  c.equal("gate: the pinned target URL is allowed",
          PolicyGate.checkNavigate(targetId: "t1", url: Fixture.targetURL, scope: scope), .allow)
  c.equal("gate: http is an external scheme",
          PolicyGate.checkNavigate(targetId: "t1", url: "http://blinkit.com/prn/whey/prid/1", scope: scope),
          .block(status: .scopeBlocked, reason: "external_scheme", detail: "scheme"))
  c.equal("gate: a host outside the scope is blocked",
          PolicyGate.checkNavigate(targetId: "t1", url: "https://zeptonow.com/", scope: scope),
          .block(status: .scopeBlocked, reason: "host_outside_scope", detail: "host"))
  c.equal("gate: a URL that is not the target URL is refused",
          PolicyGate.checkNavigate(targetId: "t1", url: "https://blinkit.com/other", scope: scope),
          .block(status: .notRun, reason: "target_unknown", detail: "target_url_pair"))
  c.equal("gate: a checkout route is commit_blocked even for a pinned target",
          PolicyGate.checkNavigate(targetId: "t2", url: "https://blinkit.com/checkout", scope: scope),
          .block(status: .commitBlocked, reason: "cart_cta", detail: "checkout_route"))
  c.equal("gate: a missing url is an invalid action",
          PolicyGate.checkNavigate(targetId: "t1", url: nil, scope: scope),
          .block(status: .notRun, reason: "invalid_action", detail: "navigate_fields"))

  c.equal("gate: a URL with no target_id is allowed when it is https and in scope",
          PolicyGate.checkNavigate(targetId: nil, url: "https://blinkit.com/s/?q=whey", scope: scope), .allow)
  c.equal("gate: a URL with no target_id is allowed for a subdomain of a scope host",
          PolicyGate.checkNavigate(targetId: nil, url: "https://www.blinkit.com/", scope: scope), .allow)
  c.equal("gate: a URL with no target_id outside the scope is blocked",
          PolicyGate.checkNavigate(targetId: nil, url: "https://zeptonow.com/", scope: scope),
          .block(status: .scopeBlocked, reason: "host_outside_scope", detail: "host"))
  c.equal("gate: a URL with no target_id and http is an external scheme",
          PolicyGate.checkNavigate(targetId: nil, url: "http://blinkit.com/", scope: scope),
          .block(status: .scopeBlocked, reason: "external_scheme", detail: "scheme"))
  c.equal("gate: a checkout URL with no target_id is commit_blocked",
          PolicyGate.checkNavigate(targetId: nil, url: "https://blinkit.com/checkout", scope: scope),
          .block(status: .commitBlocked, reason: "cart_cta", detail: "checkout_route"))
  c.equal("gate: no target_id and no url is an invalid action",
          PolicyGate.checkNavigate(targetId: nil, url: nil, scope: scope),
          .block(status: .notRun, reason: "invalid_action", detail: "navigate_fields"))

  for path in ["/checkout", "/Checkout/step", "/payment", "/payments/upi", "/pay"] {
    c.check("site policy: \(path) is a checkout route", SitePolicy.isCheckoutRoute(URL(string: "https://x.example\(path)")!))
  }
  for path in ["/", "/cart", "/prn/checkout-cookies", "/paytm-offers"] {
    c.check("site policy: \(path) is not a checkout route", !SitePolicy.isCheckoutRoute(URL(string: "https://x.example\(path)")!))
  }

  for host in ["api.razorpay.com", "razorpay.com", "securegw.paytm.in", "secure.payu.in", "payments.cashfree.com"] {
    c.check("site policy: \(host) is a payment host", SitePolicy.isPaymentHost(host))
  }
  for host in ["blinkit.com", "notrazorpay.com", "www.amazon.in"] {
    c.check("site policy: \(host) is not a payment host", !SitePolicy.isPaymentHost(host))
  }

  c.equal("recovery: the dead-tab limit is 120 s", RecoverySettings.standard.deadTabLimitMs, 120_000)
  c.check("recovery: a product page may reload", TabRecovery.mayReload(URL(string: "https://blinkit.com/prn/whey/prid/1")!))
  c.check("recovery: a checkout page may not reload", !TabRecovery.mayReload(URL(string: "https://blinkit.com/checkout")!))
  c.check("recovery: a payment provider page may not reload", !TabRecovery.mayReload(URL(string: "https://api.razorpay.com/v1/checkout/embedded")!))
  c.check("recovery: a page that is not https may not reload", !TabRecovery.mayReload(URL(string: "http://blinkit.com/")!))
  c.check("recovery: about:blank may not reload", !TabRecovery.mayReload(URL(string: "about:blank")!))

  // Final review I1: a checkout word in any path segment, and the Amazon cart-add URL of the contract.
  for path in ["/shop/checkout", "/instamart/checkout/address"] {
    c.check("site policy: \(path) is a checkout route", SitePolicy.isCheckoutRoute(URL(string: "https://x.example\(path)")!))
  }
  c.check("recovery: an Amazon cart-add page may not reload",
          !TabRecovery.mayReload(URL(string: "https://www.amazon.in/gp/aws/cart/add.html?ASIN.1=B0EXAMPLE1&Quantity.1=1")!))

  // Final review I1: the page on screen can differ from the reload target (history.pushState).
  let product = URL(string: "https://blinkit.com/prn/whey/prid/1")!
  c.check("recovery: no reload when the page on screen moved to checkout",
          !TabRecovery.mayReload(current: URL(string: "https://blinkit.com/checkout"), target: product))
  c.check("recovery: no reload when the page on screen is a payment provider",
          !TabRecovery.mayReload(current: URL(string: "https://api.razorpay.com/v1/checkout/embedded"), target: product))
  c.check("recovery: no reload when the page on screen is an Amazon cart-add",
          !TabRecovery.mayReload(current: URL(string: "https://www.amazon.in/gp/aws/cart/add.html?ASIN.1=B0EXAMPLE1&Quantity.1=1"),
                                 target: URL(string: "https://www.amazon.in/dp/B0EXAMPLE1")!))
  c.check("recovery: a product page on screen may reload", TabRecovery.mayReload(current: product, target: product))
  c.check("recovery: with no page on screen the target rule decides", TabRecovery.mayReload(current: nil, target: product))
  c.check("recovery: a checkout target may not reload from a product page",
          !TabRecovery.mayReload(current: product, target: URL(string: "https://blinkit.com/checkout")!))

  // Final review M4: a form resubmission (a back or reload to a POST page) sends the form again.
  c.check("navigation: an https page loads", NavigationRule.allows(scheme: "https", isFormResubmission: false))
  c.check("navigation: about and blob load", NavigationRule.allows(scheme: "about", isFormResubmission: false) && NavigationRule.allows(scheme: "BLOB", isFormResubmission: false))
  c.check("navigation: http is refused", !NavigationRule.allows(scheme: "http", isFormResubmission: false))
  c.check("navigation: no scheme is refused", !NavigationRule.allows(scheme: nil, isFormResubmission: false))
  c.check("navigation: a form resubmission is refused", !NavigationRule.allows(scheme: "https", isFormResubmission: true))
}
