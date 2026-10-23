import Foundation

public enum ScriptWorld: String, Equatable {
  case isolated
  case page

  public static let scratchName = "kyaloon-scratch"

  public init?(field: String?) {
    guard let field else {
      self = .isolated
      return
    }
    guard let world = ScriptWorld(rawValue: field) else { return nil }
    self = world
  }
}

public enum ScriptRun: Equatable {
  case returned(String)
  case syntaxError
  case threw
  case navigated
  case documentChanged
}

public protocol ScriptPort: AnyObject {
  func probe(_ call: ProbeCall, deadlineMs: Int) -> RuntimeReply<ProbeReply>
  func run(_ script: String, world: ScriptWorld, document: Int, href: String, deadlineMs: Int) -> RuntimeReply<ScriptRun>
}

public enum ScriptGate {
  public static let worldsByStage: [String: Set<ScriptWorld>] = [
    "login": [],
    "payment": [],
    "cart": [.isolated],
    "address": [.isolated],
    "slot": [.isolated],
    "unknown": [.isolated],
    "search": [.isolated, .page],
    "listing": [.isolated, .page],
    "product": [.isolated, .page],
    "confirmation": [.isolated, .page],
    "challenge": [.isolated, .page],
    "account": [.isolated, .page],
  ]

  public static func check(stage: String, world: ScriptWorld, secretFocused: Bool) -> GateDecision {
    guard (worldsByStage[stage] ?? worldsByStage["unknown", default: []]).contains(world) else {
      return .block(status: .notRun, reason: "stage_not_allowed", detail: "script_stage")
    }
    guard !secretFocused else { return .block(status: .notRun, reason: "field_not_allowed", detail: "secret_focused") }
    return .allow
  }
}

public enum ScriptRead {
  public static let kind = "script"
  public static let lineUnits = 300
  public static let blockUnits = 6_000
  public static let endUnits = 3_000
  public static let secretMarker = "{{secret}}"

  public static func make(_ json: String) -> ActRead {
    let lines = split(mask(PageString.sanitize(json)))
    let total = units(lines)
    guard total > blockUnits else { return ActRead(kind: kind, lines: lines) }
    let head = leading(lines, units: endUnits)
    let tail = Array(leading(lines[head.count...].reversed(), units: endUnits).reversed())
    let kept = head + tail
    return ActRead(kind: kind, lines: kept, truncated: total - units(kept))
  }

  private enum Piece {
    case scalar(Unicode.Scalar)
    case secret
  }

  private static func mask(_ text: String) -> [Piece] {
    let scalars = Array(text.unicodeScalars)
    var pieces: [Piece] = []
    var start = 0
    while start < scalars.count {
      guard let first = digit(scalars[start]) else {
        pieces.append(.scalar(scalars[start]))
        start += 1
        continue
      }
      var digits = [first]
      var groupEnds: [(digits: Int, end: Int)] = []
      var end = start + 1
      while end < scalars.count {
        if let next = digit(scalars[end]) {
          digits.append(next)
          end += 1
        } else if scalars[end] == " " || scalars[end] == "-", end + 1 < scalars.count, let next = digit(scalars[end + 1]) {
          groupEnds.append((digits.count, end))
          digits.append(next)
          end += 2
        } else {
          break
        }
      }
      if isSecretNumber(digits) {
        pieces.append(.secret)
      } else if let card = groupEnds.first(where: { cardLengths.contains($0.digits) && CheckDigit.luhn(Array(digits.prefix($0.digits))) }) {
        pieces.append(.secret)
        end = card.end
      } else {
        pieces += scalars[start..<end].map(Piece.scalar)
      }
      start = end
    }
    return pieces
  }

  private static func split(_ pieces: [Piece]) -> [String] {
    var lines: [String] = []
    var line = String.UnicodeScalarView()
    var used = 0
    for piece in pieces {
      let text: [Unicode.Scalar]
      switch piece {
      case .scalar(let scalar): text = [scalar]
      case .secret: text = Array(secretMarker.unicodeScalars)
      }
      let size = text.reduce(0) { $0 + $1.utf16.count }
      if used + size > lineUnits {
        lines.append(String(line))
        line = String.UnicodeScalarView()
        used = 0
      }
      line.append(contentsOf: text)
      used += size
    }
    if used > 0 { lines.append(String(line)) }
    return lines
  }

  private static func leading<Lines: Sequence>(_ lines: Lines, units cap: Int) -> [String] where Lines.Element == String {
    var kept: [String] = []
    var used = 0
    for line in lines {
      let size = line.utf16.count
      guard used + size <= cap else { break }
      kept.append(line)
      used += size
    }
    return kept
  }

  private static func units(_ lines: [String]) -> Int {
    lines.reduce(0) { $0 + $1.utf16.count }
  }

  private static func digit(_ scalar: Unicode.Scalar) -> Int? {
    ("0"..."9").contains(scalar) ? Int(scalar.value - 48) : nil
  }

  private static let cardLengths = 13...19

  static func isSecretNumber(_ digits: [Int]) -> Bool {
    switch digits.count {
    case 12: return CheckDigit.verhoeff(digits)
    case cardLengths: return CheckDigit.luhn(digits)
    default: return false
    }
  }
}

public enum CheckDigit {
  public static func luhn(_ digits: [Int]) -> Bool {
    let sum = digits.reversed().enumerated().reduce(0) { sum, entry in
      let doubled = entry.offset % 2 == 1 ? entry.element * 2 : entry.element
      return sum + (doubled > 9 ? doubled - 9 : doubled)
    }
    return sum % 10 == 0
  }

  public static func verhoeff(_ digits: [Int]) -> Bool {
    digits.reversed().enumerated().reduce(0) { check, entry in
      verhoeffProduct[check][verhoeffPermutation[entry.offset % 8][entry.element]]
    } == 0
  }

  private static let verhoeffProduct: [[Int]] = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
    [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
    [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
    [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
    [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
    [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
    [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
    [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
    [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
  ]

  private static let verhoeffPermutation: [[Int]] = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
    [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
    [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
    [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
    [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
    [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
    [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
  ]
}

public enum ScriptSource {
  public static let returnedTag = "R"
  public static let threwTag = "T"
  public static let movedTag = "D"
  public static let hrefArgument = "__kyHref"
  public static let maxDepth = 32
  public static let maxItems = 1_000
  public static let nodeTextUnits = 300

  public static func body(script: String) -> String {
    normalizer + """
    if (location.href !== \(hrefArgument)) return '\(movedTag)';
    let __kyValue;
    try {
      __kyValue = await (async () => {
    \(script)
    })();
    } catch (__kyError) {
      return '\(threwTag)';
    }
    try {
      const __kyText = JSON.stringify(__kyNormalize(__kyValue));
      return '\(returnedTag)' + (typeof __kyText === 'string' ? __kyText : '');
    } catch (__kyError) {
      return '\(threwTag)';
    }

    """
  }

  public static func run(fromReply reply: String) -> ScriptRun? {
    if reply == threwTag { return .threw }
    if reply == movedTag { return .documentChanged }
    guard reply.hasPrefix(returnedTag) else { return nil }
    return .returned(String(reply.dropFirst(returnedTag.count)))
  }

  private static let normalizer = """
  const __kyNormalize = (root) => {
    const path = new Set();
    const walk = (value, depth) => {
      if (value === null || typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') return value;
      if (typeof value === 'bigint') return String(value);
      if (typeof value !== 'object') return undefined;
      if (depth >= \(maxDepth)) return '[depth]';
      if (path.has(value)) return '[cycle]';
      if (typeof Node === 'function' && value instanceof Node) {
        return { nodeName: value.nodeName, id: typeof value.id === 'string' ? value.id : '', text: String(value.textContent ?? '').slice(0, \(nodeTextUnits)) };
      }
      path.add(value);
      try {
        if (typeof value.toJSON === 'function') return walk(value.toJSON(), depth + 1);
        if (Array.isArray(value)) return value.slice(0, \(maxItems)).map((item) => walk(item, depth + 1));
        const out = {};
        for (const key of Object.keys(value)) {
          const item = walk(value[key], depth + 1);
          if (item !== undefined) out[key] = item;
        }
        return out;
      } finally {
        path.delete(value);
      }
    };
    return walk(root, 0);
  };

  """
}

public struct CheckoutGuard: Equatable {
  public private(set) var on = false
  public private(set) var blocked = false

  public init() {}

  public mutating func begin() {
    on = true
    blocked = false
  }

  public mutating func end() -> Bool {
    let was = blocked
    on = false
    blocked = false
    return was
  }

  public mutating func admits(_ url: URL?, mode: BrowserMode) -> Bool {
    guard on, mode == .agent, let url, SitePolicy.isCheckoutRoute(url) else { return true }
    blocked = true
    return false
  }
}
