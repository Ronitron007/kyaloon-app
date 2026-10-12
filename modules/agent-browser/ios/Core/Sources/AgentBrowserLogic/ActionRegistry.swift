import Foundation

public enum ActionSettle: String, Codable, Equatable {
  case auto
  case none
}

public struct ActionRow: Codable, Equatable {
  public var type: String
  public var navigation: Bool
  public var settle: ActionSettle
  public var defaultDeadlineMs: Int
  public var readKind: String?
  public var sideEffect: Bool

  public init(type: String, navigation: Bool, settle: ActionSettle, defaultDeadlineMs: Int, readKind: String?, sideEffect: Bool) {
    self.type = type
    self.navigation = navigation
    self.settle = settle
    self.defaultDeadlineMs = defaultDeadlineMs
    self.readKind = readKind
    self.sideEffect = sideEffect
  }

  private enum CodingKeys: String, CodingKey {
    case type, navigation, settle, defaultDeadlineMs, readKind, sideEffect
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)
    try container.encode(type, forKey: .type)
    try container.encode(navigation, forKey: .navigation)
    try container.encode(settle, forKey: .settle)
    try container.encode(defaultDeadlineMs, forKey: .defaultDeadlineMs)
    try container.encode(readKind, forKey: .readKind)
    try container.encode(sideEffect, forKey: .sideEffect)
  }
}

public enum ActionRegistry {
  public static let rows: [ActionRow] = [
    row("navigate", navigation: true, settle: .auto, deadline: 30_000, sideEffect: true),
    row("go_back", navigation: true, settle: .auto, deadline: 15_000, sideEffect: true),
    row("go_forward", navigation: true, settle: .auto, deadline: 15_000, sideEffect: true),
    row("reload", navigation: true, settle: .auto, deadline: 15_000, sideEffect: true),
    row("get_text", deadline: 10_000, read: "text"),
    row("get_readable", deadline: 10_000, read: "readable"),
    row("find_elements", deadline: 10_000, read: "elements"),
    row("get_page_info", deadline: 10_000, read: "page_info"),
    row("extract", deadline: 10_000, read: "extract"),
    row("screenshot", deadline: 5_000),
    row("click", settle: .auto, deadline: 10_000, sideEffect: true),
    row("input_text", settle: .auto, deadline: 10_000, sideEffect: true),
    row("select_option", settle: .auto, deadline: 10_000, sideEffect: true),
    row("hover", settle: .auto, deadline: 10_000),
    row("press_key", settle: .auto, deadline: 10_000, sideEffect: true),
    row("answer_dialog", deadline: 5_000, sideEffect: true),
    row("scroll", deadline: 5_000),
    row("scroll_to_text", deadline: 5_000),
    row("scroll_and_collect", deadline: 30_000, read: "collect"),
    row("wait_for", deadline: 10_000),
    row("new_tab", navigation: true, settle: .auto, deadline: 30_000, sideEffect: true),
    row("switch_tab", navigation: true, deadline: 5_000, sideEffect: true),
    row("close_tab", navigation: true, deadline: 5_000, sideEffect: true),
    row("list_tabs", deadline: 5_000, read: "tabs"),
    row("get_cookies", deadline: 5_000, read: "cookies"),
    row("set_cookies", deadline: 5_000, sideEffect: true),
    row("set_user_agent", navigation: true, settle: .auto, deadline: 30_000, sideEffect: true),
    row("set_viewport", navigation: true, settle: .auto, deadline: 30_000, sideEffect: true),
    row("execute_js", settle: .auto, deadline: 45_000, read: "script", sideEffect: true),
    row("fetch", deadline: 30_000, read: "fetch", sideEffect: true),
    row("get_location", deadline: 10_000, read: "location"),
  ]

  private static let byType = Dictionary(uniqueKeysWithValues: rows.map { ($0.type, $0) })

  public static func row(_ type: String) -> ActionRow? {
    byType[type]
  }

  private static func row(_ type: String, navigation: Bool = false, settle: ActionSettle = .none, deadline: Int, read: String? = nil, sideEffect: Bool = false) -> ActionRow {
    ActionRow(type: type, navigation: navigation, settle: settle, defaultDeadlineMs: deadline, readKind: read, sideEffect: sideEffect)
  }
}
