import Foundation

public enum RuntimeBridge {
  public static let version = 1
}

public struct ViewPart: Codable, Equatable {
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

public struct OptionPart: Codable, Equatable {
  public var text: String
  public var selected: Bool

  public init(text: String, selected: Bool) {
    self.text = text
    self.selected = selected
  }
}

public struct ElementAttributes: Codable, Equatable {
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

  public init(
    checked: Bool? = nil, selected: Bool? = nil, disabled: Bool? = nil, required: Bool? = nil,
    expanded: Bool? = nil, collapsed: Bool? = nil, value: String? = nil, field: String? = nil,
    pos: String? = nil, options: Int? = nil
  ) {
    self.checked = checked
    self.selected = selected
    self.disabled = disabled
    self.required = required
    self.expanded = expanded
    self.collapsed = collapsed
    self.value = value
    self.field = field
    self.pos = pos
    self.options = options
  }
}

public struct ElementPart: Equatable {
  public var fresh: Bool
  public var ref: Int
  public var role: String
  public var name: String
  public var attrs: ElementAttributes
  public var options: [OptionPart]

  public init(fresh: Bool, ref: Int, role: String, name: String, attrs: ElementAttributes = ElementAttributes(), options: [OptionPart] = []) {
    self.fresh = fresh
    self.ref = ref
    self.role = role
    self.name = name
    self.attrs = attrs
    self.options = options
  }
}

public enum ObservationItemPart: Codable, Equatable {
  case element(ElementPart)
  case heading(level: Int, text: String)
  case text(String)
  case img(String)
  case list(text: String, items: Int, loaded: Int)

  private enum Kind: String, Codable {
    case element, heading, text, img, list
  }

  private enum CodingKeys: String, CodingKey {
    case kind, fresh, ref, role, name, attrs, options, level, text, items, loaded
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    switch try container.decode(Kind.self, forKey: .kind) {
    case .element:
      self = .element(ElementPart(
        fresh: try container.decode(Bool.self, forKey: .fresh),
        ref: try container.decode(Int.self, forKey: .ref),
        role: try container.decode(String.self, forKey: .role),
        name: try container.decode(String.self, forKey: .name),
        attrs: try container.decode(ElementAttributes.self, forKey: .attrs),
        options: try container.decode([OptionPart].self, forKey: .options)
      ))
    case .heading:
      self = .heading(level: try container.decode(Int.self, forKey: .level), text: try container.decode(String.self, forKey: .text))
    case .text:
      self = .text(try container.decode(String.self, forKey: .text))
    case .img:
      self = .img(try container.decode(String.self, forKey: .text))
    case .list:
      self = .list(
        text: try container.decode(String.self, forKey: .text),
        items: try container.decode(Int.self, forKey: .items),
        loaded: try container.decode(Int.self, forKey: .loaded)
      )
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)
    switch self {
    case .element(let element):
      try container.encode(Kind.element, forKey: .kind)
      try container.encode(element.fresh, forKey: .fresh)
      try container.encode(element.ref, forKey: .ref)
      try container.encode(element.role, forKey: .role)
      try container.encode(element.name, forKey: .name)
      try container.encode(element.attrs, forKey: .attrs)
      try container.encode(element.options, forKey: .options)
    case .heading(let level, let text):
      try container.encode(Kind.heading, forKey: .kind)
      try container.encode(level, forKey: .level)
      try container.encode(text, forKey: .text)
    case .text(let text):
      try container.encode(Kind.text, forKey: .kind)
      try container.encode(text, forKey: .text)
    case .img(let text):
      try container.encode(Kind.img, forKey: .kind)
      try container.encode(text, forKey: .text)
    case .list(let text, let items, let loaded):
      try container.encode(Kind.list, forKey: .kind)
      try container.encode(text, forKey: .text)
      try container.encode(items, forKey: .items)
      try container.encode(loaded, forKey: .loaded)
    }
  }
}

public struct BlockingLayerPart: Codable, Equatable {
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

public enum ContentPart: Codable, Equatable {
  case items([ObservationItemPart], truncated: Int)
  case unavailable(String)

  private enum CodingKeys: String, CodingKey {
    case items, truncated, unavailable
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    if container.contains(.unavailable) {
      guard !container.contains(.items), !container.contains(.truncated) else {
        throw DecodingError.dataCorruptedError(forKey: .unavailable, in: container, debugDescription: "content is either unavailable or a list of items")
      }
      self = .unavailable(try container.decode(String.self, forKey: .unavailable))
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

public struct OffscreenPart: Codable, Equatable {
  public var above: Int
  public var below: Int
  public var landmarksBelow: [String]?

  public init(above: Int, below: Int, landmarksBelow: [String]? = nil) {
    self.above = above
    self.below = below
    self.landmarksBelow = landmarksBelow
  }
}

public struct FramePart: Codable, Equatable {
  public var origin: String
  public var frameClass: String
  public var covers: Int

  private enum CodingKeys: String, CodingKey {
    case origin, frameClass = "class", covers
  }

  public init(origin: String, frameClass: String, covers: Int) {
    self.origin = origin
    self.frameClass = frameClass
    self.covers = covers
  }
}

public struct ObserveParts: Codable, Equatable {
  public var stage: String
  public var view: ViewPart?
  public var blocking: [BlockingLayerPart]
  public var content: ContentPart
  public var offscreen: OffscreenPart?
  public var frames: [FramePart]?
  public var signals: Signals

  public init(
    stage: String, view: ViewPart? = nil, blocking: [BlockingLayerPart] = [], content: ContentPart,
    offscreen: OffscreenPart? = nil, frames: [FramePart]? = nil, signals: Signals = Signals()
  ) {
    self.stage = stage
    self.view = view
    self.blocking = blocking
    self.content = content
    self.offscreen = offscreen
    self.frames = frames
    self.signals = signals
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

public enum LocateOutcome: Codable, Equatable {
  case rect(x: Double, y: Double, width: Double, height: Double)
  case reason(String)

  private enum CodingKeys: String, CodingKey {
    case rect, reason
  }

  private enum RectKeys: String, CodingKey {
    case x, y, width, height
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    if container.contains(.rect) {
      guard !container.contains(.reason) else {
        throw DecodingError.dataCorruptedError(forKey: .rect, in: container, debugDescription: "a locate outcome is either a rect or a reason")
      }
      let rect = try container.nestedContainer(keyedBy: RectKeys.self, forKey: .rect)
      self = .rect(
        x: try rect.decode(Double.self, forKey: .x),
        y: try rect.decode(Double.self, forKey: .y),
        width: try rect.decode(Double.self, forKey: .width),
        height: try rect.decode(Double.self, forKey: .height)
      )
    } else {
      self = .reason(try container.decode(String.self, forKey: .reason))
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)
    switch self {
    case .rect(let x, let y, let width, let height):
      var rect = container.nestedContainer(keyedBy: RectKeys.self, forKey: .rect)
      try rect.encode(x, forKey: .x)
      try rect.encode(y, forKey: .y)
      try rect.encode(width, forKey: .width)
      try rect.encode(height, forKey: .height)
    case .reason(let reason):
      try container.encode(reason, forKey: .reason)
    }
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

/// `paymentHosts` lets the runtime compute `before.stage` with the same payment rule as `observe` (ruling PB-19).
public struct ActCall: Equatable {
  public var index: Int
  public var action: ActionPayload
  public var rawAction: String
  public var refBase: Int
  public var paymentHosts: [String]

  public init(index: Int, action: ActionPayload, rawAction: String, refBase: Int, paymentHosts: [String]) {
    self.index = index
    self.action = action
    self.rawAction = rawAction
    self.refBase = refBase
    self.paymentHosts = paymentHosts
  }
}

public struct SettleCall: Equatable {
  public var action: ActionPayload
  public var rawAction: String
  public var before: ActBefore?
  public var paymentHosts: [String]
  public var pollMs: Int
  public var quietMs: Int
  public var capMs: Int

  public init(action: ActionPayload, rawAction: String, before: ActBefore? = nil, paymentHosts: [String], pollMs: Int, quietMs: Int, capMs: Int) {
    self.action = action
    self.rawAction = rawAction
    self.before = before
    self.paymentHosts = paymentHosts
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
