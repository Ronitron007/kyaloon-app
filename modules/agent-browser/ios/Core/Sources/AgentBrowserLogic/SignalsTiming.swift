import Foundation

public struct SignalsTimingRequest: Codable, Equatable {
  public var count: Int

  public init(count: Int) {
    self.count = count
  }
}

public struct SignalsTiming: Codable, Equatable {
  public var count: Int
  public var notValues: Int
  public var p50Ms: Double?
  public var p95Ms: Double?
  public var maxMs: Double?

  public init(count: Int, notValues: Int, p50Ms: Double?, p95Ms: Double?, maxMs: Double?) {
    self.count = count
    self.notValues = notValues
    self.p50Ms = p50Ms
    self.p95Ms = p95Ms
    self.maxMs = maxMs
  }

  public static func summarize(count: Int, notValues: Int, sampleMs: [Double]) -> SignalsTiming {
    let sorted = sampleMs.sorted()
    func rank(_ percent: Int) -> Double? {
      sorted.isEmpty ? nil : sorted[(percent * sorted.count + 99) / 100 - 1]
    }
    return SignalsTiming(count: count, notValues: notValues, p50Ms: rank(50), p95Ms: rank(95), maxMs: sorted.last)
  }
}
