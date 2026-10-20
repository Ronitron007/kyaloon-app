import Foundation

public enum UserAgent {
  public static let agentToken = "Agent/Kyaloon"

  public static func applicationName(osVersion: OperatingSystemVersion) -> String {
    "Version/\(osVersion.majorVersion).\(osVersion.minorVersion) Mobile/15E148 Safari/604.1 \(agentToken)"
  }
}
