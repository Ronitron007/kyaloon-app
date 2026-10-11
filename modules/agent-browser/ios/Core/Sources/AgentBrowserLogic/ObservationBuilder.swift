import Foundation

/// What the native layer knows about the active tab.
public struct PageFacts: Equatable {
  public var url: URL?
  public var title: String
  public var tabIndex: Int
  public var tabCount: Int
  /// True after the web content process of the tab dies, until the next navigation commits.
  public var terminated: Bool

  public init(url: URL?, title: String, tabIndex: Int = 0, tabCount: Int = 1, terminated: Bool = false) {
    self.url = url
    self.title = title
    self.tabIndex = tabIndex
    self.tabCount = tabCount
    self.terminated = terminated
  }
}

struct PageLine {
  let text: String
  let url: String
  let stage: String
  let tab: TabInfo

  init(_ facts: PageFacts, stage: String) {
    let location = ObservationBuilder.snapshotLocation(facts.url)
    let host = location?.host ?? "invalid.local"
    let path = location?.path ?? "/unavailable"
    self.stage = location == nil ? "unknown" : stage
    url = "https://\(host)\(path)"
    tab = TabInfo(index: facts.tabIndex, count: facts.tabCount)
    text = "[page] host=\(PageString.quote(host)) path=\(PageString.quote(path)) stage=\(self.stage) tab=\(facts.tabIndex) tabs=\(facts.tabCount) title=\(PageString.render(facts.title))"
  }
}

/// Builds the phase A page snapshot. Node 13 replaces the content block later.
/// Until then the content is `unavailable reason=loading`, which format 2 allows.
/// After the web content process dies, the content is `unavailable reason=process_terminated`.
public enum ObservationBuilder {
  public static let unavailableURL = "https://invalid.local/unavailable"

  public static func snapshot(_ facts: PageFacts) -> PageSnapshot {
    let page = PageLine(facts, stage: "unknown")
    // The content reason and the observation_meta fallback must agree (node 06 invariant I06).
    let reason = facts.terminated ? "process_terminated" : "loading"
    let lines = [
      "<<PAGE>>",
      page.text,
      "[content] unavailable reason=\(reason)",
      "[signals]",
      "<</PAGE>>",
    ]
    var meta = ObservationMeta()
    meta.fallback = reason
    return PageSnapshot(
      observation: lines.joined(separator: "\n"),
      stage: page.stage,
      url: page.url,
      tab: page.tab,
      signals: Signals(),
      observationMeta: meta,
      withheld: nil
    )
  }

  /// User mode: no page data leaves the phone (D51).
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

  /// The host and the raw path of an HTTPS page, or nil when the contract cannot carry it.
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

  /// Two or more DNS labels of lowercase ASCII, and a top label that is not all digits.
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

  /// The contract path characters, and every `%` followed by two hex digits.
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
