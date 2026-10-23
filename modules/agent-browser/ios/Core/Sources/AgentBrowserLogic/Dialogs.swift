import Foundation

public enum DialogKind: String, Equatable {
  case alert
  case confirm
  case prompt
}

public struct DialogFacts: Equatable {
  public let kind: DialogKind
  public let text: String
  public let defaultText: String?

  public init(kind: DialogKind, text: String, defaultText: String? = nil) {
    self.kind = kind
    self.text = text
    self.defaultText = defaultText
  }
}

public struct HeldDialog: Equatable {
  public let token: Int
  public let facts: DialogFacts

  public init(token: Int, facts: DialogFacts) {
    self.token = token
    self.facts = facts
  }
}

public enum DialogReply: Equatable {
  case dismiss
  case confirm(Bool)
  case prompt(String?)

  public var confirmed: Bool { self == .confirm(true) }

  public var promptText: String? {
    guard case .prompt(let text) = self else { return nil }
    return text
  }
}

public enum DialogEnd: Equatable {
  case answered(DialogReply)
  case navigation
  case tabClosed
  case processTerminated
  case cleared
  case expired
  case background
  case tabBusy
}

public enum DialogRule {
  public static let lifetimeMs = 120_000
  public static let textUnits = 500

  private static let conditionActions: Set<String> = ["wait_for", "scroll", "scroll_to_text"]

  public static func reply(to facts: DialogFacts, accept: Bool, text: String?) -> DialogReply? {
    switch (facts.kind, accept, text) {
    case (.alert, _, nil): return .dismiss
    case (.confirm, _, nil): return .confirm(accept)
    case (.prompt, true, let text?): return .prompt(text)
    case (.prompt, true, nil): return .prompt(facts.defaultText ?? "")
    case (.prompt, false, nil): return .prompt(nil)
    case (_, _, .some): return nil
    }
  }

  public static func fallback(for kind: DialogKind) -> DialogReply {
    switch kind {
    case .alert: return .dismiss
    case .confirm: return .confirm(false)
    case .prompt: return .prompt(nil)
    }
  }

  public static func reply(for kind: DialogKind, ending end: DialogEnd) -> DialogReply {
    guard case .answered(let reply) = end else { return fallback(for: kind) }
    return reply
  }

  public static func holds(mode: BrowserMode, activeTab: Bool) -> Bool {
    mode == .user || activeTab
  }

  public static func okNeedsReply(_ row: ActionRow) -> Bool {
    row.readKind != nil || conditionActions.contains(row.type)
  }
}

public final class DialogAnswer {
  private let kind: DialogKind
  private let lock = NSLock()
  private var deliver: ((DialogReply) -> Void)?

  public init(kind: DialogKind, deliver: @escaping (DialogReply) -> Void) {
    self.kind = kind
    self.deliver = deliver
  }

  @discardableResult
  public func finish(_ end: DialogEnd) -> Bool {
    let pending = lock.withLock { () -> ((DialogReply) -> Void)? in
      let pending = deliver
      deliver = nil
      return pending
    }
    pending?(DialogRule.reply(for: kind, ending: end))
    return pending != nil
  }

  deinit {
    deliver?(DialogRule.fallback(for: kind))
  }
}

public final class DialogBook<Tab: Hashable> {
  public typealias Schedule = (_ afterMs: Int, _ fire: @escaping () -> Void) -> () -> Void

  private struct Entry {
    let held: HeldDialog
    let answer: DialogAnswer
    let cancelTimer: () -> Void
  }

  private let lifetimeMs: Int
  private let schedule: Schedule
  private var entries: [Tab: Entry] = [:]
  private var tokens = 0
  public var onEnd: ((HeldDialog) -> Void)?

  public init(lifetimeMs: Int = DialogRule.lifetimeMs, schedule: @escaping Schedule) {
    self.lifetimeMs = lifetimeMs
    self.schedule = schedule
  }

  @discardableResult
  public func open(_ facts: DialogFacts, on tab: Tab, answer: DialogAnswer) -> HeldDialog? {
    guard entries[tab] == nil else {
      answer.finish(.tabBusy)
      return nil
    }
    tokens += 1
    let held = HeldDialog(token: tokens, facts: facts)
    let cancelTimer = schedule(lifetimeMs) { [weak self] in self?.end(tab, .expired, token: held.token) }
    entries[tab] = Entry(held: held, answer: answer, cancelTimer: cancelTimer)
    return held
  }

  public func dialog(on tab: Tab) -> HeldDialog? {
    entries[tab]?.held
  }

  public var oldest: (tab: Tab, dialog: HeldDialog)? {
    entries.min { $0.value.held.token < $1.value.held.token }.map { ($0.key, $0.value.held) }
  }

  @discardableResult
  public func end(token: Int, _ cause: DialogEnd) -> Bool {
    guard let tab = entries.first(where: { $0.value.held.token == token })?.key else { return false }
    return end(tab, cause, token: token)
  }

  @discardableResult
  public func end(_ tab: Tab, _ cause: DialogEnd, token: Int? = nil) -> Bool {
    guard let entry = entries[tab], token == nil || token == entry.held.token else { return false }
    entries[tab] = nil
    entry.cancelTimer()
    entry.answer.finish(cause)
    onEnd?(entry.held)
    return true
  }

  public func endAll(_ cause: DialogEnd, except kept: Tab? = nil) {
    for tab in Array(entries.keys) where tab != kept { end(tab, cause) }
  }
}

public protocol DialogPort: AnyObject {
  func activeDialog() -> HeldDialog?
  func answer(_ token: Int, with reply: DialogReply) -> Bool
  func endAll()
}
