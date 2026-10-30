import Foundation

public enum ExternalAppOutcome: String, Equatable {
  case blocked
  case opening
  case opened
  case noApp = "no_app"
}

public struct ExternalAppEvent: Equatable {
  public let scheme: String
  public let mode: BrowserMode
  public let outcome: ExternalAppOutcome

  public init(scheme: String, mode: BrowserMode, outcome: ExternalAppOutcome) {
    self.scheme = scheme
    self.mode = mode
    self.outcome = outcome
  }
}

public protocol ExternalAppOpener: AnyObject {
  func open(_ url: URL, completion: @escaping (Bool) -> Void)
}

public enum ExternalAppHandoff {
  public static func run(url: URL, scheme: String, mode: BrowserMode, opener: ExternalAppOpener, send: @escaping (ExternalAppEvent) -> Void) {
    let scheme = scheme.lowercased()
    switch mode {
    case .agent:
      send(ExternalAppEvent(scheme: scheme, mode: .agent, outcome: .blocked))
    case .user:
      send(ExternalAppEvent(scheme: scheme, mode: .user, outcome: .opening))
      opener.open(url) { opened in
        send(ExternalAppEvent(scheme: scheme, mode: .user, outcome: opened ? .opened : .noApp))
      }
    }
  }
}
