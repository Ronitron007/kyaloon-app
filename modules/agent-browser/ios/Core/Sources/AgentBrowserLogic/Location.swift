import Foundation

public enum LocationFix: Equatable {
  case located(latitude: Double, longitude: Double, accuracyM: Double)
  case denied
  case restricted
  case servicesOff
  case unavailable
  case timedOut
}

public protocol LocationProvider: AnyObject {
  func locate(deadlineMs: Int) -> LocationFix
}

public enum LocationRead {
  public static let kind = "location"

  public static func line(latitude: Double, longitude: Double, accuracyM: Double) -> String? {
    guard (-90...90).contains(latitude), (-180...180).contains(longitude),
          accuracyM.isFinite, accuracyM >= 0, accuracyM < 1_000_000_000 else { return nil }
    return "lat=\(coordinate(latitude)) lon=\(coordinate(longitude)) accuracy_m=\(Int(accuracyM.rounded()))"
  }

  static func coordinate(_ value: Double) -> String {
    let rounded = (value * 1_000).rounded() / 1_000
    return String(format: "%.3f", rounded == 0 ? 0 : rounded)
  }
}
