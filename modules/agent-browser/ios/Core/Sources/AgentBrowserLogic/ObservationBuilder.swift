import Foundation

public struct PageFacts: Equatable {
  public var url: URL?
  public var title: String
  public var tabIndex: Int
  public var tabCount: Int
  public var terminated: Bool

  public init(url: URL?, title: String, tabIndex: Int = 0, tabCount: Int = 1, terminated: Bool = false) {
    self.url = url
    self.title = title
    self.tabIndex = tabIndex
    self.tabCount = tabCount
    self.terminated = terminated
  }
}

public enum ObservationBuilder {
  public static let unavailableURL = "https://invalid.local/unavailable"

  public static func snapshot(_ facts: PageFacts) -> PageSnapshot {
    let location = snapshotLocation(facts.url) ?? (host: "invalid.local", path: "/unavailable")
    let url = "https://\(location.host)\(location.path)"
    let reason = facts.terminated ? "process_terminated" : "loading"
    let lines = [
      "<<PAGE>>",
      "[page] host=\(PageString.quote(location.host)) path=\(PageString.quote(location.path)) stage=unknown tab=\(facts.tabIndex) tabs=\(facts.tabCount) title=\(PageString.render(facts.title))",
      "[content] unavailable reason=\(reason)",
      "[signals]",
      "<</PAGE>>",
    ]
    var meta = ObservationMeta()
    meta.fallback = reason
    return PageSnapshot(
      observation: lines.joined(separator: "\n"),
      stage: "unknown",
      url: url,
      tab: TabInfo(index: facts.tabIndex, count: facts.tabCount),
      signals: Signals(),
      observationMeta: meta,
      withheld: nil
    )
  }

  public static func withheld(_ facts: PageFacts) -> PageSnapshot {
    PageSnapshot(
      observation: "",
      stage: "unknown",
      url: unavailableURL,
      tab: TabInfo(index: facts.tabIndex, count: facts.tabCount),
      signals: Signals(),
      observationMeta: ObservationMeta(),
      withheld: "user_control"
    )
  }

  static func snapshotLocation(_ url: URL?) -> (host: String, path: String)? {
    guard let url, url.scheme?.lowercased() == "https",
          let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
          components.user == nil, components.password == nil,
          components.port == nil || components.port == 443,
          let host = components.host?.lowercased(), isHostname(host) else { return nil }
    let path = components.percentEncodedPath.isEmpty ? "/" : components.percentEncodedPath
    guard isPath(path), 8 + host.count + path.count <= 2048 else { return nil }
    return (host, path)
  }

  static func isHostname(_ host: String) -> Bool {
    guard host.count <= 253 else { return false }
    let labels = host.split(separator: ".", omittingEmptySubsequences: false)
    guard labels.count >= 2 else { return false }
    for label in labels {
      guard (1...63).contains(label.count), label.first != "-", label.last != "-",
            label.allSatisfy({ ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "-" }) else { return false }
    }
    return !(labels.last ?? "").allSatisfy({ ("0"..."9").contains($0) })
  }

  static func isPath(_ path: String) -> Bool {
    let allowed = Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~!$&'()*+,;=:@/%")
    let chars = Array(path)
    guard path.hasPrefix("/"), chars.allSatisfy({ allowed.contains($0) }) else { return false }
    for (i, char) in chars.enumerated() where char == "%" {
      guard i + 2 < chars.count, chars[i + 1].isHexDigit, chars[i + 2].isHexDigit else { return false }
    }
    return true
  }
}
