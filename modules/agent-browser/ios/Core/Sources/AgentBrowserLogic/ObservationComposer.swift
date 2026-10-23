import Foundation

public struct IndexedRead: Equatable {
  public var index: Int
  public var read: ActRead

  public init(index: Int, read: ActRead) {
    self.index = index
    self.read = read
  }
}

public struct CompositionLimits: Equatable {
  public var targetUnits: Int
  public var maxUnits: Int
  public var replyBytes: Int

  public init(targetUnits: Int, maxUnits: Int, replyBytes: Int) {
    self.targetUnits = targetUnits
    self.maxUnits = maxUnits
    self.replyBytes = replyBytes
  }

  public static let standard = CompositionLimits(targetUnits: 8_000, maxUnits: 16_000, replyBytes: 61_440)
}

public enum ObservationComposer {
  public static func compose(facts: PageFacts, parts: ObserveParts, reads: [IndexedRead], limits: CompositionLimits = .standard) -> PageSnapshot {
    fit(Draft(facts: facts, parts: parts, reads: reads, dialog: nil), items: parts.itemCount, limits: limits)
  }

  public static func compose(facts: PageFacts, dialog: DialogFacts, stage: String, reads: [IndexedRead], limits: CompositionLimits = .standard) -> PageSnapshot {
    let parts = ObserveParts(stage: stage, content: .unavailable(dialogReason))
    return fit(Draft(facts: facts, parts: parts, reads: reads, dialog: dialog), items: 0, limits: limits)
  }

  private static func fit(_ draft: Draft, items: Int, limits: CompositionLimits) -> PageSnapshot {
    if let snapshot = draft.fitted(limits) { return snapshot }
    let fallback = draft.budgetFallback(omitting: items)
    return fallback.fitted(limits) ?? fallback.snapshot(fallback.candidate(cut: fallback.prunable))
  }
}

private let readTotalUnits = 8_000
private let budgetReason = "budget"
private let dialogReason = "dialog_open"

private struct Line {
  let text: String
  let units: Int

  init(_ text: String) {
    self.text = text
    units = text.utf16.count
  }
}

private struct ReadBlock {
  let index: Int
  let kind: String
  let lines: [Line]
  let units: [Int]
  let truncated: Int

  init(_ indexed: IndexedRead) {
    index = indexed.index
    kind = indexed.read.kind
    lines = indexed.read.lines.map { Line("  text \(PageString.quote($0))") }
    units = indexed.read.lines.map(\.utf16.count)
    truncated = indexed.read.truncated
  }
}

private enum Content {
  case items([[Line]], ranks: [Int], truncated: Int)
  case unavailable(String)
}

private struct Candidate {
  let pageLines: [Line]
  let lines: [Line]
  let omitted: Int
  let truncated: Bool

  var pageUnits: Int { Self.units(pageLines) }
  var units: Int { Self.units(lines) }

  private static func units(_ lines: [Line]) -> Int {
    lines.reduce(lines.count - 1) { $0 + $1.units }
  }
}

private struct Draft {
  let page: PageLine
  let signals: Signals
  let dialog: Line?
  var sections: [Line]
  var content: Content
  var offscreen: ObserveParts.Offscreen?
  var frames: [Line]
  let reads: [ReadBlock]
  let readFloor: Int
  var omitted: Int

  init(facts: PageFacts, parts: ObserveParts, reads: [IndexedRead], dialog: DialogFacts?) {
    page = PageLine(facts, stage: parts.stage)
    var signals = parts.signals
    signals.dialogOpen = dialog.map { _ in true }
    self.signals = signals
    self.dialog = dialog.map(dialogLine)
    let view = parts.view.map { [Line("[view] screen=\($0.screen) screens=\($0.screens) size=\($0.width)x\($0.height) scrolled=\($0.scrolled)%")] } ?? []
    sections = view + parts.blocking.flatMap { layer in
      [Line("[blocking] kind=\(layer.kind) label=\(PageString.quote(layer.label)) covers=\(layer.covers)%")] + layer.items.flatMap(itemLines)
    }
    switch parts.content {
    case .items(let items, let truncated):
      content = .items(items.map(itemLines), ranks: pruneRanks(items), truncated: truncated)
      omitted = truncated
    case .unavailable(let reason):
      content = .unavailable(reason)
      omitted = 0
    }
    offscreen = parts.offscreen
    frames = parts.frames.map { frames in
      [Line("[frames]")] + frames.map { Line("  frame origin=\(PageString.quote($0.origin)) class=\($0.frameClass) covers=\($0.covers)%") }
    } ?? []
    let blocks = reads.sorted { $0.index < $1.index }.map(ReadBlock.init)
    self.reads = blocks
    readFloor = Self.readFloor(blocks)
  }

  var fallback: String? {
    guard case .unavailable(let reason) = content, reason != dialogReason else { return nil }
    return reason
  }

  var contentPrunable: Int {
    guard case .items(let items, _, _) = content else { return 0 }
    return items.count
  }

  var landmarkPrunable: Int { offscreen?.landmarksBelow?.count ?? 0 }
  var readLineCount: Int { reads.reduce(0) { $0 + $1.lines.count } }
  var prunable: Int { contentPrunable + landmarkPrunable + readLineCount - readFloor }

  func budgetFallback(omitting items: Int) -> Draft {
    var fallback = self
    fallback.sections = []
    fallback.content = dialog == nil ? .unavailable(budgetReason) : content
    fallback.offscreen = nil
    fallback.frames = []
    fallback.omitted = items
    return fallback
  }

  func fitted(_ limits: CompositionLimits) -> PageSnapshot? {
    var start = 0
    while start < contentPrunable + landmarkPrunable, candidate(cut: start).pageUnits > limits.targetUnits { start += 1 }
    for cut in start...prunable {
      let candidate = candidate(cut: cut)
      guard candidate.units <= limits.maxUnits else { continue }
      let snapshot = snapshot(candidate)
      if ContractCoding.encode(snapshot).utf8.count <= limits.replyBytes { return snapshot }
    }
    return nil
  }

  func candidate(cut: Int) -> Candidate {
    let contentCut = min(cut, contentPrunable)
    let landmarkCut = min(cut - contentCut, landmarkPrunable)
    var readLinesLeft = readLineCount - readFloor - (cut - contentCut - landmarkCut)
    var pageLines = [Line("<<PAGE>>"), Line(page.text)] + (dialog.map { [$0] } ?? []) + sections
    switch content {
    case .items(let items, let ranks, let truncated):
      let cutItems = truncated + contentCut
      pageLines.append(Line("[content] items=\(items.count - contentCut)" + (cutItems > 0 ? " truncated=\(cutItems)" : "")))
      for (item, rank) in zip(items, ranks) where rank >= contentCut { pageLines += item }
    case .unavailable(let reason):
      pageLines.append(Line("[content] unavailable reason=\(reason)"))
    }
    if let offscreen { pageLines.append(Line(offscreenLine(offscreen, cut: landmarkCut))) }
    pageLines += frames
    var readLines: [Line] = []
    var readTruncated = false
    for read in reads {
      let kept = min(max(readLinesLeft, 0), read.lines.count)
      readLinesLeft -= read.lines.count
      let truncated = read.truncated + read.units[kept...].reduce(0, +)
      readLines.append(Line("[read] index=\(read.index) kind=\(read.kind) chars=\(read.units[..<kept].reduce(0, +))" + (truncated > 0 ? " truncated=\(truncated)" : "")))
      readLines += read.lines[..<kept]
      readTruncated = readTruncated || truncated > 0
    }
    let tail = [Line(signalsLine(signals)), Line("<</PAGE>>")]
    let omitted = self.omitted + contentCut
    return Candidate(
      pageLines: pageLines + tail,
      lines: pageLines + readLines + tail,
      omitted: omitted,
      truncated: omitted > 0 || landmarkCut > 0 || readTruncated || fallback == budgetReason
    )
  }

  func snapshot(_ candidate: Candidate) -> PageSnapshot {
    var meta = ObservationMeta()
    meta.truncated = candidate.truncated
    meta.omittedItems = candidate.omitted
    meta.fallback = fallback
    return PageSnapshot(
      observation: candidate.lines.map(\.text).joined(separator: "\n"),
      stage: page.stage,
      url: page.url,
      tab: page.tab,
      signals: signals,
      observationMeta: meta,
      withheld: nil
    )
  }

  private static func readFloor(_ reads: [ReadBlock]) -> Int {
    let units = reads.flatMap(\.units)
    var used = 0
    var kept = 0
    for unit in units {
      guard used + unit <= readTotalUnits else { break }
      used += unit
      kept += 1
    }
    return units.count - kept
  }
}

private extension ObservationItemPart {
  var isElement: Bool {
    guard case .element = self else { return false }
    return true
  }
}

private extension ObserveParts {
  var itemCount: Int {
    let layerItems = blocking.reduce(0) { $0 + $1.items.count }
    guard case .items(let items, let truncated) = content else { return layerItems }
    return layerItems + items.count + truncated
  }
}

private func pruneRanks(_ items: [ObservationItemPart]) -> [Int] {
  let statics = items.indices.filter { !items[$0].isElement }
  let elements = items.indices.filter { items[$0].isElement }
  var ranks = Array(repeating: 0, count: items.count)
  for (rank, index) in (Array(statics.reversed()) + elements.reversed()).enumerated() {
    ranks[index] = rank
  }
  return ranks
}

private func itemLines(_ item: ObservationItemPart) -> [Line] {
  switch item {
  case .element(let element):
    let attrs = element.attrs
    let flags: [(String, Bool?)] = [
      ("checked", attrs.checked), ("selected", attrs.selected), ("disabled", attrs.disabled),
      ("required", attrs.required), ("expanded", attrs.expanded), ("collapsed", attrs.collapsed),
    ]
    let values = [
      attrs.value.map { "value=\(PageString.quote($0))" },
      attrs.field.map { "field=\($0)" },
      attrs.pos.map { "pos=\($0)" },
      attrs.options.map { "options=\($0)" },
    ]
    let head = ["  \(element.fresh ? "*" : "")\(element.ref) \(element.role) \(PageString.quote(element.name))"]
      + flags.compactMap { name, on in on == true ? name : nil }
      + values.compactMap { $0 }
    return [Line(head.joined(separator: " "))] + element.options.map { Line("    option \(PageString.quote($0.text))\($0.selected ? " selected" : "")") }
  case .heading(let level, let text):
    return [Line("  heading \(level) \(PageString.quote(text))")]
  case .text(let text):
    return [Line("  text \(PageString.quote(text))")]
  case .img(let text):
    return [Line("  img \(PageString.quote(text))")]
  case .list(let text, let items, let loaded):
    return [Line("  list \(PageString.quote(text)) items=\(items) loaded=\(loaded)")]
  }
}

private func dialogLine(_ dialog: DialogFacts) -> Line {
  let text = "[dialog] kind=\(dialog.kind.rawValue) text=\(PageString.render(dialog.text, units: DialogRule.textUnits))"
  return Line(text + (dialog.defaultText.map { " default=\(PageString.render($0, units: DialogRule.textUnits))" } ?? ""))
}

private func offscreenLine(_ offscreen: ObserveParts.Offscreen, cut: Int) -> String {
  let counts = "[offscreen] above=\(offscreen.above) below=\(offscreen.below)"
  guard let landmarks = offscreen.landmarksBelow, cut == 0 || cut < landmarks.count else { return counts }
  return counts + " landmarks_below=[\(landmarks.dropLast(cut).map(PageString.quote).joined(separator: ","))]"
}

private func signalsLine(_ signals: Signals) -> String {
  let values: [(String, String?)] = [
    ("cart_count", signals.cartCount.map { String($0) }),
    ("price_inr", signals.priceInr.map { price in Int(exactly: price).map { String($0) } ?? String(price) }),
    ("out_of_stock", signals.outOfStock.map { String($0) }),
    ("challenge", signals.challenge.map { String($0) }),
    ("login_wall", signals.loginWall.map { String($0) }),
    ("otp_prompt", signals.otpPrompt.map { String($0) }),
    ("location_prompt", signals.locationPrompt.map { String($0) }),
    ("app_wall", signals.appWall.map { String($0) }),
    ("dialog_open", signals.dialogOpen.map { String($0) }),
  ]
  return (["[signals]"] + values.compactMap { key, value in value.map { "\(key)=\($0)" } }).joined(separator: " ")
}
