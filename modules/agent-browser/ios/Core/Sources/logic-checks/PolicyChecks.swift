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
}
