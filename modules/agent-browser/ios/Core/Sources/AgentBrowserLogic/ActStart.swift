import Foundation

public enum CallReach: Equatable {
  case notSent
  case queued
  case started

  public func cutByDialog<Value>() -> RuntimeReply<Value> {
    self == .started ? .invalid : .notSent(detail: "dialog_open")
  }
}

public struct CallTrack: Equatable {
  public let acknowledges: Bool
  public private(set) var reach = CallReach.notSent

  public init(acknowledges: Bool) {
    self.acknowledges = acknowledges
  }

  public mutating func sent() {
    reach = acknowledges ? .queued : .started
  }

  public mutating func acknowledged() {
    if reach == .queued { reach = .started }
  }
}

public enum ActStart {
  public static let messageName = "kyActStart"
  public static let lateDetail = "late_start"
  public static let windowMs = RuntimeSettings.bridgeMarginMs
  public static let late = ActOutcome(status: .notRun, reason: "not_sent", detail: lateDetail)

  public static func notAfter(sentAtMs: Int) -> Int {
    sentAtMs + windowMs
  }

  public static func reply(_ outcome: ActOutcome) -> RuntimeReply<ActOutcome> {
    outcome == late ? .notSent(detail: lateDetail) : .value(outcome)
  }
}
