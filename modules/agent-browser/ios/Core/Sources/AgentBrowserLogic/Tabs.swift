import Foundation

public enum TabOpen: Equatable {
  case opened(LoadOutcome)
  case atLimit
}

public enum TabClose: Equatable {
  case closed
  case missing
  case lastTab
}

public struct TabFacts: Equatable {
  public let index: Int
  public let url: URL?
  public let title: String
  public let active: Bool

  public init(index: Int, url: URL?, title: String, active: Bool) {
    self.index = index
    self.url = url
    self.title = title
    self.active = active
  }
}

public enum RebuildOutcome: Equatable {
  case rebuilt
  case closed
  case refused
}

public enum NavBlockReason: String, Equatable {
  case externalScheme = "external_scheme"
  case hostOutsideScope = "host_outside_scope"
  case checkoutRoute = "checkout_route"
  case targetUnknown = "target_unknown"
  case tabLimit = "tab_limit"
}

public enum PopupDecision: Equatable {
  case open
  case paymentApp
  case block(NavBlockReason)
}

public protocol TabPort: AnyObject {
  func openTab(_ url: URL, deadlineMs: Int) -> TabOpen
  func closeTab(at index: Int) -> TabClose
  func listTabs() -> [TabFacts]
}

public enum TabRule {
  public static let maxTabs = 3
  public static let readKind = "tabs"
  public static let lineUnits = 300
  public static let blank = URL(string: "about:blank")!

  public static func activeAfterClose(closing: Int, active: Int, opener: Int?) -> Int {
    guard closing == active else { return active < closing ? active : active - 1 }
    guard let opener else { return max(closing - 1, 0) }
    return opener < closing ? opener : opener - 1
  }

  public static func admit(_ decision: PopupDecision, tabCount: Int) -> PopupDecision {
    decision == .open && tabCount >= maxTabs ? .block(.tabLimit) : decision
  }

  public static func readLines(_ tabs: [TabFacts]) -> [String] {
    tabs.map { tab in
      let host = tab.url?.host.map { PageString.sanitize($0.lowercased()) } ?? "none"
      let title = PageString.cap(PageString.sanitize(tab.title), units: PageString.labelUnits)
      return PageString.cap("\(tab.active ? "*" : "")\(tab.index) host=\(host) title=\(title)", units: lineUnits)
    }
  }
}

public enum PopupGate {
  public static func check(url: URL?, scope: TaskScope?, mode: BrowserMode) -> PopupDecision {
    guard let url, !url.absoluteString.isEmpty else { return .open }
    switch NavigationRule.classify(scheme: url.scheme) {
    case .paymentApp: return .paymentApp
    case .refused: return .block(.externalScheme)
    case .web: break
    }
    guard mode == .agent, url.scheme?.lowercased() == "https" else { return .open }
    guard let scope, let host = url.host, scope.allows(host: host) || SitePolicy.isPaymentHost(host) else {
      return .block(.hostOutsideScope)
    }
    return .open
  }
}
