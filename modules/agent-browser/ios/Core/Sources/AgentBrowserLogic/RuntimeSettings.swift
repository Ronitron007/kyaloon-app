import Foundation

public struct RuntimeSettings: Equatable {
  public static let bridgeMarginMs = 1_000

  public var pollMs: Int
  public var quietMs: Int
  public var settleCapMs: Int
  public var settleCapAfterNavigationMs: Int
  public var challengeWaitMs: Int
  public var highlightMs: Int
  public var readCallMs: Int

  public init(pollMs: Int, quietMs: Int, settleCapMs: Int, settleCapAfterNavigationMs: Int, challengeWaitMs: Int, highlightMs: Int, readCallMs: Int) {
    self.pollMs = pollMs
    self.quietMs = quietMs
    self.settleCapMs = settleCapMs
    self.settleCapAfterNavigationMs = settleCapAfterNavigationMs
    self.challengeWaitMs = challengeWaitMs
    self.highlightMs = highlightMs
    self.readCallMs = readCallMs
  }

  public static let standard = RuntimeSettings(
    pollMs: 100,
    quietMs: 300,
    settleCapMs: 2_000,
    settleCapAfterNavigationMs: 5_000,
    challengeWaitMs: 60_000,
    highlightMs: 600,
    readCallMs: 10_000
  )
}
