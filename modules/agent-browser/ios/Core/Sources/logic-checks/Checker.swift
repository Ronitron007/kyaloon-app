import Foundation

/// A small check runner. XCTest needs Xcode, so the logic checks run as a plain program.
final class Checker {
  private(set) var failures = 0
  private(set) var passes = 0

  func check(_ name: String, _ condition: Bool, _ detail: @autoclosure () -> String = "") {
    if condition {
      passes += 1
      print("PASS \(name)")
    } else {
      failures += 1
      let extra = detail()
      print("FAIL \(name)\(extra.isEmpty ? "" : "\n     \(extra)")")
    }
  }

  func equal<T: Equatable>(_ name: String, _ actual: T, _ expected: T) {
    check(name, actual == expected, "expected: \(expected)\n     actual:   \(actual)")
  }
}
