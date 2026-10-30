import Foundation

public enum RefBase {
  public static func of(document: Int) -> Int {
    document * 100_000
  }
}

public struct ObserveCall: Equatable {
  public var refBase: Int
  public var paymentHosts: [String]

  public init(refBase: Int, paymentHosts: [String]) {
    self.refBase = refBase
    self.paymentHosts = paymentHosts
  }
}

public struct ActCall: Equatable {
  public var index: Int
  public var rawAction: String
  public var refBase: Int

  public init(index: Int, rawAction: String, refBase: Int) {
    self.index = index
    self.rawAction = rawAction
    self.refBase = refBase
  }
}

public struct SettleCall: Equatable {
  public var rawAction: String
  public var before: ActBefore?
  public var pollMs: Int
  public var quietMs: Int
  public var capMs: Int

  public init(rawAction: String, before: ActBefore?, pollMs: Int, quietMs: Int, capMs: Int) {
    self.rawAction = rawAction
    self.before = before
    self.pollMs = pollMs
    self.quietMs = quietMs
    self.capMs = capMs
  }
}

public struct LocateCall: Equatable {
  public var rawAction: String
  public var refBase: Int

  public init(rawAction: String, refBase: Int) {
    self.rawAction = rawAction
    self.refBase = refBase
  }
}

public enum RuntimeCallError: Error, Equatable {
  case actionNotJSON
}

extension ObserveCall {
  public func bridgeObject() -> [String: Any] {
    ["ref_base": refBase, "payment_hosts": paymentHosts]
  }
}

extension ActCall {
  public func bridgeObject() throws -> [String: Any] {
    ["index": index, "action": try BridgeObject.action(rawAction), "ref_base": refBase]
  }
}

extension SettleCall {
  public func bridgeObject() throws -> [String: Any] {
    var object: [String: Any] = ["action": try BridgeObject.action(rawAction), "poll_ms": pollMs, "quiet_ms": quietMs, "cap_ms": capMs]
    if let before {
      object["before"] = try BridgeObject.encoded(before)
    }
    return object
  }
}

extension LocateCall {
  public func bridgeObject() throws -> [String: Any] {
    ["action": try BridgeObject.action(rawAction), "ref_base": refBase]
  }
}

enum BridgeObject {
  static func action(_ rawAction: String) throws -> [String: Any] {
    guard let object = try? JSONSerialization.jsonObject(with: Data(rawAction.utf8)) as? [String: Any] else {
      throw RuntimeCallError.actionNotJSON
    }
    return object
  }

  static func encoded<Value: Encodable>(_ value: Value) throws -> Any {
    try JSONSerialization.jsonObject(with: Data(ContractCoding.encode(value).utf8))
  }
}

public struct ObserveParts: Codable, Equatable {
  public var stage: String
  public var view: View?
  public var blocking: [Layer]
  public var content: Content
  public var offscreen: Offscreen?
  public var frames: [Frame]?
  public var signals: Signals

  public init(stage: String, view: View? = nil, blocking: [Layer] = [], content: Content, offscreen: Offscreen? = nil, frames: [Frame]? = nil, signals: Signals = Signals()) {
    self.stage = stage
    self.view = view
    self.blocking = blocking
    self.content = content
    self.offscreen = offscreen
    self.frames = frames
    self.signals = signals
  }

  public struct View: Codable, Equatable {
    public var screen: Int
    public var screens: Int
    public var width: Int
    public var height: Int
    public var scrolled: Int

    public init(screen: Int, screens: Int, width: Int, height: Int, scrolled: Int) {
      self.screen = screen
      self.screens = screens
      self.width = width
      self.height = height
      self.scrolled = scrolled
    }
  }

  public struct Layer: Codable, Equatable {
    public var kind: String
    public var label: String
    public var covers: Int
    public var items: [ObservationItemPart]

    public init(kind: String, label: String, covers: Int, items: [ObservationItemPart]) {
      self.kind = kind
      self.label = label
      self.covers = covers
      self.items = items
    }
  }

  public enum Content: Codable, Equatable {
    case items([ObservationItemPart], truncated: Int)
    case unavailable(String)

    private enum CodingKeys: String, CodingKey {
      case items, truncated, unavailable
    }

    public init(from decoder: Decoder) throws {
      let container = try decoder.container(keyedBy: CodingKeys.self)
      if let reason = try container.decodeIfPresent(String.self, forKey: .unavailable) {
        self = .unavailable(reason)
      } else {
        self = .items(try container.decode([ObservationItemPart].self, forKey: .items), truncated: try container.decode(Int.self, forKey: .truncated))
      }
    }

    public func encode(to encoder: Encoder) throws {
      var container = encoder.container(keyedBy: CodingKeys.self)
      switch self {
      case .items(let items, let truncated):
        try container.encode(items, forKey: .items)
        try container.encode(truncated, forKey: .truncated)
      case .unavailable(let reason):
        try container.encode(reason, forKey: .unavailable)
      }
    }
  }

  public struct Offscreen: Codable, Equatable {
    public var above: Int
    public var below: Int
    public var landmarksBelow: [String]?

    public init(above: Int, below: Int, landmarksBelow: [String]? = nil) {
      self.above = above
      self.below = below
      self.landmarksBelow = landmarksBelow
    }
  }

  public struct Frame: Codable, Equatable {
    public var origin: String
    public var frameClass: String
    public var covers: Int

    private enum CodingKeys: String, CodingKey {
      case origin
      case frameClass = "class"
      case covers
    }

    public init(origin: String, frameClass: String, covers: Int) {
      self.origin = origin
      self.frameClass = frameClass
      self.covers = covers
    }
  }
}

public enum ObservationItemPart: Codable, Equatable {
  case element(Element)
  case heading(level: Int, text: String)
  case text(String)
  case img(String)
  case list(text: String, items: Int, loaded: Int)

  public struct Element: Codable, Equatable {
    public var fresh: Bool
    public var ref: Int
    public var role: String
    public var name: String
    public var attrs: Attributes
    public var options: [Option]

    public init(fresh: Bool = false, ref: Int, role: String, name: String, attrs: Attributes = Attributes(), options: [Option] = []) {
      self.fresh = fresh
      self.ref = ref
      self.role = role
      self.name = name
      self.attrs = attrs
      self.options = options
    }
  }

  public struct Attributes: Codable, Equatable {
    public var checked: Bool?
    public var selected: Bool?
    public var disabled: Bool?
    public var required: Bool?
    public var expanded: Bool?
    public var collapsed: Bool?
    public var value: String?
    public var field: String?
    public var pos: String?
    public var options: Int?

    public init() {}
  }

  public struct Option: Codable, Equatable {
    public var text: String
    public var selected: Bool

    public init(text: String, selected: Bool) {
      self.text = text
      self.selected = selected
    }
  }

  private enum CodingKeys: String, CodingKey {
    case kind, level, text, items, loaded
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    switch try container.decode(String.self, forKey: .kind) {
    case "element":
      self = .element(try Element(from: decoder))
    case "heading":
      self = .heading(level: try container.decode(Int.self, forKey: .level), text: try container.decode(String.self, forKey: .text))
    case "text":
      self = .text(try container.decode(String.self, forKey: .text))
    case "img":
      self = .img(try container.decode(String.self, forKey: .text))
    case "list":
      self = .list(text: try container.decode(String.self, forKey: .text), items: try container.decode(Int.self, forKey: .items), loaded: try container.decode(Int.self, forKey: .loaded))
    case let kind:
      throw DecodingError.dataCorruptedError(forKey: .kind, in: container, debugDescription: "unknown item kind \(kind)")
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)
    switch self {
    case .element(let element):
      try container.encode("element", forKey: .kind)
      try element.encode(to: encoder)
    case .heading(let level, let text):
      try container.encode("heading", forKey: .kind)
      try container.encode(level, forKey: .level)
      try container.encode(text, forKey: .text)
    case .text(let text):
      try container.encode("text", forKey: .kind)
      try container.encode(text, forKey: .text)
    case .img(let text):
      try container.encode("img", forKey: .kind)
      try container.encode(text, forKey: .text)
    case .list(let text, let items, let loaded):
      try container.encode("list", forKey: .kind)
      try container.encode(text, forKey: .text)
      try container.encode(items, forKey: .items)
      try container.encode(loaded, forKey: .loaded)
    }
  }
}

public struct ActBefore: Codable, Equatable {
  public var href: String
  public var cartCount: Int?
  public var stage: String

  public init(href: String, cartCount: Int? = nil, stage: String) {
    self.href = href
    self.cartCount = cartCount
    self.stage = stage
  }
}

public struct ActRead: Codable, Equatable {
  public var kind: String
  public var lines: [String]
  public var truncated: Int

  public init(kind: String, lines: [String], truncated: Int = 0) {
    self.kind = kind
    self.lines = lines
    self.truncated = truncated
  }
}

public struct ActOutcome: Codable, Equatable {
  public var status: ActionStatus
  public var reason: String?
  public var detail: String?
  public var refHint: Int?
  public var read: ActRead?
  public var before: ActBefore?

  public init(status: ActionStatus, reason: String? = nil, detail: String? = nil, refHint: Int? = nil, read: ActRead? = nil, before: ActBefore? = nil) {
    self.status = status
    self.reason = reason
    self.detail = detail
    self.refHint = refHint
    self.read = read
    self.before = before
  }
}

public enum SettleResult: String, Codable, Equatable {
  case ok
  case expectFailed = "expect_failed"
  case challenge
}

public struct SettleOutcome: Codable, Equatable {
  public var result: SettleResult
  public var ms: Int
  public var stage: String

  public init(result: SettleResult, ms: Int, stage: String) {
    self.result = result
    self.ms = ms
    self.stage = stage
  }
}

public struct PageRect: Codable, Equatable {
  public var x: Double
  public var y: Double
  public var width: Double
  public var height: Double

  public init(x: Double, y: Double, width: Double, height: Double) {
    self.x = x
    self.y = y
    self.width = width
    self.height = height
  }
}

public enum LocateOutcome: Codable, Equatable {
  case rect(PageRect)
  case reason(String)

  private enum CodingKeys: String, CodingKey {
    case rect, reason
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    if let rect = try container.decodeIfPresent(PageRect.self, forKey: .rect) {
      self = .rect(rect)
    } else {
      self = .reason(try container.decode(String.self, forKey: .reason))
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)
    switch self {
    case .rect(let rect):
      try container.encode(rect, forKey: .rect)
    case .reason(let reason):
      try container.encode(reason, forKey: .reason)
    }
  }
}

public struct ChoreCall: Equatable {
  public var paymentHosts: [String]

  public init(paymentHosts: [String]) {
    self.paymentHosts = paymentHosts
  }

  public func bridgeObject() -> [String: Any] {
    ["payment_hosts": paymentHosts]
  }
}

public struct ProbeCall: Equatable {
  public var paymentHosts: [String]

  public init(paymentHosts: [String]) {
    self.paymentHosts = paymentHosts
  }

  public func bridgeObject() -> [String: Any] {
    ["payment_hosts": paymentHosts]
  }
}

public struct ProbeReply: Codable, Equatable {
  public var stage: String
  public var secretFocused: Bool
  public var href: String

  public init(stage: String, secretFocused: Bool, href: String) {
    self.stage = stage
    self.secretFocused = secretFocused
    self.href = href
  }
}

public struct ChorePresence: Equatable {
  public var idleMs: Int
  public var active: Bool
  public var keyboard: Bool
  public var loading: Bool

  public init(idleMs: Int, active: Bool, keyboard: Bool, loading: Bool) {
    self.idleMs = idleMs
    self.active = active
    self.keyboard = keyboard
    self.loading = loading
  }
}

public struct ChoreRead: Encodable, Equatable {
  public let facts: [String: Bool]
  public let idleMs: Int
  public let active: Bool
  public let keyboard: Bool
  public let loading: Bool

  public init(facts: [String: Bool], presence: ChorePresence) {
    self.facts = facts
    idleMs = presence.idleMs
    active = presence.active
    keyboard = presence.keyboard
    loading = presence.loading
  }
}
