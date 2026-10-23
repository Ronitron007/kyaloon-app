import Foundation
import AgentBrowserLogic

let composerFacts = PageFacts(url: URL(string: "https://blinkit.com/s/?q=whey"), title: "Whey | Blinkit")
let productFacts = PageFacts(
  url: URL(string: "https://blinkit.com/prn/fastup-reload-electrolyte-drink-lemon-flavour-20-effervescent-tablets/prid/391455"),
  title: "Fast&Up Reload Electrolyte Drink - Lemon Flavour | Blinkit"
)
let allSignalsJSON = #"{"cart_count":2,"price_inr":194.5,"cart_total_inr":388,"commit_method_selected":"cod","out_of_stock":false,"challenge":false,"agent_block":false,"identity_check":false,"login_wall":false,"otp_prompt":false,"location_prompt":true,"app_wall":true,"dialog_open":false}"#

func filler(_ prefix: String, units: Int) -> String {
  prefix + String(repeating: "x", count: units - prefix.utf16.count)
}

func textItems(_ count: Int, units: Int = 50) -> [ObservationItemPart] {
  (0..<count).map { .text(filler("Item \($0) ", units: units)) }
}

func fillerLines(_ count: Int) -> [String] {
  (0..<count).map { filler("Line \($0) ", units: 300) }
}

func button(_ ref: Int, _ name: String) -> ObservationItemPart {
  .element(ObservationItemPart.Element(ref: ref, role: "button", name: name))
}

func productParts() -> ObserveParts {
  try! ContractCoding.decode(ObserveParts.self, from: runtimeGoldenText("observe.product.json"))
}

func budgetParts() -> ObserveParts {
  ObserveParts(stage: "listing", content: .items(textItems(400), truncated: 2))
}

func fallbackParts() -> ObserveParts {
  let offers = ObserveParts.Layer(kind: "modal", label: "Offers", covers: 60, items: textItems(30, units: 300))
  return ObserveParts(
    stage: "product",
    view: ObserveParts.View(screen: 1, screens: 3, width: 390, height: 844, scrolled: 0),
    blocking: Array(repeating: offers, count: 8),
    content: .items(textItems(5), truncated: 2),
    offscreen: ObserveParts.Offscreen(above: 0, below: 3, landmarksBelow: ["Reviews"]),
    frames: [ObserveParts.Frame(origin: "https://td.doubleclick.net", frameClass: "other", covers: 0)],
    signals: try! ContractCoding.decode(Signals.self, from: allSignalsJSON)
  )
}

func observationLines(_ snapshot: PageSnapshot) -> [String] {
  snapshot.observation.components(separatedBy: "\n")
}

func observationLine(_ snapshot: PageSnapshot, _ prefix: String) -> String? {
  observationLines(snapshot).first { $0.hasPrefix(prefix) }
}

func observationComposerChecks(_ c: Checker) {
  let product = ObservationComposer.compose(facts: productFacts, parts: productParts(), reads: [])
  c.equal("composer: the product page has stage product", product.stage, "product")
  c.equal("composer: the product content keeps its 14 items", observationLine(product, "[content] "), "[content] items=14")
  c.equal("composer: the product snapshot is not truncated", product.observationMeta.truncated, false)

  let budget = ObservationComposer.compose(facts: composerFacts, parts: budgetParts(), reads: [IndexedRead(index: 0, read: ActRead(kind: "text", lines: fillerLines(10)))])
  let kept = observationLines(budget).filter { $0.hasPrefix(#"  text "Item "#) }
  c.check("composer budget: content is cut from the end",
          (1..<400).contains(kept.count) && kept.indices.allSatisfy { kept[$0].hasPrefix(#"  text "Item \#($0) "#) }, "\(kept.count) items kept")
  c.equal("composer budget: the content line counts the cut items", observationLine(budget, "[content] "), "[content] items=\(kept.count) truncated=\(402 - kept.count)")
  c.equal("composer budget: the snapshot is truncated", budget.observationMeta.truncated, true)
  c.equal("composer budget: omitted_items counts the cut items", budget.observationMeta.omittedItems, 402 - kept.count)
  c.equal("composer budget: a 3,000-unit read stays whole", observationLine(budget, "[read] "), "[read] index=0 kind=text chars=3000")
  c.equal("composer budget: the read keeps its 10 lines", observationLines(budget).filter { $0.hasPrefix(#"  text "Line "#) }.count, 10)
  c.check("composer budget: the observation is at most 16,000 units", budget.observation.utf16.count <= 16_000, "\(budget.observation.utf16.count) units")
  let page = observationLines(budget).filter { !$0.hasPrefix("[read] ") && !$0.hasPrefix(#"  text "Line "#) }.joined(separator: "\n").utf16.count
  c.check("composer budget: the page without the read is cut to the 8,000-unit target and no further", (7_900...8_000).contains(page), "\(page) units")

  let fallback = ObservationComposer.compose(facts: composerFacts, parts: fallbackParts(), reads: [IndexedRead(index: 0, read: ActRead(kind: "text", lines: ["24 months"]))])
  c.equal("composer fallback: content that cannot fit even when empty is unavailable reason=budget", Array(observationLines(fallback).dropFirst(2)), [
    "[content] unavailable reason=budget",
    "[read] index=0 kind=text chars=9",
    #"  text "24 months""#,
    "[signals] cart_count=2 price_inr=194.5 out_of_stock=false challenge=false login_wall=false otp_prompt=false location_prompt=true app_wall=true",
    "<</PAGE>>",
  ])
  c.equal("composer fallback: the meta names the budget fallback", fallback.observationMeta.fallback, "budget")
  c.equal("composer fallback: the meta is truncated", fallback.observationMeta.truncated, true)
  c.equal("composer fallback: omitted_items counts every item of the page", fallback.observationMeta.omittedItems, 247)
  var runtimeSignals = fallbackParts().signals
  runtimeSignals.dialogOpen = nil
  c.equal("composer fallback: the runtime signals stay, except dialog_open", fallback.signals, runtimeSignals)

  let small = ObserveParts(stage: "product", content: .items(textItems(2), truncated: 0))
  let twoReads = ObservationComposer.compose(facts: composerFacts, parts: small, reads: [
    IndexedRead(index: 3, read: ActRead(kind: "elements", lines: [#"button "ADD" ref=300019"#])),
    IndexedRead(index: 1, read: ActRead(kind: "text", lines: ["Product Details", "24 months"])),
  ])
  c.equal("composer reads: two reads render in index order, before [signals]", Array(observationLines(twoReads).suffix(7)), [
    "[read] index=1 kind=text chars=24",
    #"  text "Product Details""#,
    #"  text "24 months""#,
    "[read] index=3 kind=elements chars=23",
    #"  text "button \"ADD\" ref=300019""#,
    "[signals]",
    "<</PAGE>>",
  ])

  let capped = ObservationComposer.compose(facts: composerFacts, parts: small, reads: [
    IndexedRead(index: 0, read: ActRead(kind: "text", lines: fillerLines(20))),
    IndexedRead(index: 1, read: ActRead(kind: "readable", lines: fillerLines(20))),
  ])
  c.equal("composer reads: all reads stay within 8,000 units, cut from the end", observationLines(capped).filter { $0.hasPrefix("[read] ") }, [
    "[read] index=0 kind=text chars=6000",
    "[read] index=1 kind=readable chars=1800 truncated=4200",
  ])
  c.equal("composer reads: the read cap cuts no page item", observationLine(capped, "[content] "), "[content] items=2")
  c.equal("composer reads: a cut read makes the snapshot truncated", capped.observationMeta.truncated, true)
  c.equal("composer reads: a cut read omits no item", capped.observationMeta.omittedItems, 0)

  pruneOrderChecks(c)

  let wholeBytes = ContractCoding.encode(product).utf8.count
  let tight = ObservationComposer.compose(facts: productFacts, parts: productParts(), reads: [], limits: CompositionLimits(targetUnits: 8_000, maxUnits: 16_000, replyBytes: wholeBytes - 1))
  c.check("composer bytes: the encoded snapshot stays within the reply bytes", ContractCoding.encode(tight).utf8.count < wholeBytes, "\(ContractCoding.encode(tight).utf8.count) bytes")
  c.equal("composer bytes: one byte too many cuts one item", tight.observationMeta.omittedItems, 1)
  c.equal("composer bytes: a snapshot at the reply bytes stays whole",
          ObservationComposer.compose(facts: productFacts, parts: productParts(), reads: [], limits: CompositionLimits(targetUnits: 8_000, maxUnits: 16_000, replyBytes: wholeBytes)), product)

  let noPage = ObservationComposer.compose(facts: PageFacts(url: nil, title: ""), parts: productParts(), reads: [])
  c.equal("composer page: a page with no contract URL has stage unknown", noPage.stage, "unknown")
  c.check("composer page: its page line says stage unknown", observationLine(noPage, "[page] ")?.contains(" stage=unknown ") == true, observationLine(noPage, "[page] ") ?? "no page line")
  c.equal("composer page: a page with no contract URL uses the sentinel URL", noPage.url, ObservationBuilder.unavailableURL)

  let loading = ObservationComposer.compose(facts: composerFacts, parts: ObserveParts(stage: "unknown", content: .unavailable("loading")), reads: [])
  c.equal("composer page: loading content is unavailable reason=loading", observationLine(loading, "[content] "), "[content] unavailable reason=loading")
  c.equal("composer page: the meta names the loading fallback", loading.observationMeta.fallback, "loading")

  var cutByRuntime = productParts()
  if case .items(let items, _) = cutByRuntime.content { cutByRuntime.content = .items(items, truncated: 3) }
  let runtimeCut = ObservationComposer.compose(facts: productFacts, parts: cutByRuntime, reads: [])
  c.equal("composer page: a runtime cut shows in the content line", observationLine(runtimeCut, "[content] "), "[content] items=14 truncated=3")
  c.equal("composer page: a runtime cut makes the snapshot truncated", runtimeCut.observationMeta.truncated, true)
  c.equal("composer page: a runtime cut counts in omitted_items", runtimeCut.observationMeta.omittedItems, 3)

  var priced = productParts()
  priced.signals.priceInr = 194.5
  c.equal("composer signals: a price with paise keeps its decimals", observationLine(ObservationComposer.compose(facts: productFacts, parts: priced, reads: []), "[signals]"),
          "[signals] cart_count=0 price_inr=194.5 out_of_stock=false app_wall=true")
  var signalled = productParts()
  signalled.signals = try! ContractCoding.decode(Signals.self, from: allSignalsJSON)
  let composed = ObservationComposer.compose(facts: productFacts, parts: signalled, reads: [])
  let renderedKeys = (observationLine(composed, "[signals]") ?? "")
    .split(separator: " ").dropFirst().map { pair in String(pair.prefix { $0 != "=" }) }
  let snapshotKeys = (try? JSONSerialization.jsonObject(with: Data(ContractCoding.encode(composed.signals).utf8)) as? [String: Any]).map { Array($0.keys) } ?? []
  c.equal("composer signals: every signal of the snapshot renders", renderedKeys.sorted(), snapshotKeys.sorted())
  let decodedKeys = (try? JSONSerialization.jsonObject(with: Data(ContractCoding.encode(signalled.signals).utf8)) as? [String: Any]).map { Array($0.keys) } ?? []
  c.equal("composer signals: every runtime signal that Swift decodes reaches the snapshot, except dialog_open, which only Swift sets",
          snapshotKeys.sorted(), decodedKeys.filter { $0 != "dialog_open" }.sorted())
  c.equal("composer signals: the runtime decode keeps dialog_open, so the check above sees it", decodedKeys.contains("dialog_open"), true)
}

func pruneOrderChecks(_ c: Checker) {
  let statics = ["Static text 1", "Static text 2", "Static text 3"]
  let buttons = ["Button A", "Button B", "Button C"]
  let landmarks = ["Landmark 1", "Landmark 2", "Landmark 3"]
  let readLines = ["Read line 1", "Read line 2", "Read line 3"]
  let parts = ObserveParts(
    stage: "product",
    content: .items([
      button(1, buttons[0]), .text(statics[0]), button(2, buttons[1]),
      .heading(level: 2, text: statics[1]), button(3, buttons[2]), .img(statics[2]),
    ], truncated: 0),
    offscreen: ObserveParts.Offscreen(above: 0, below: 9, landmarksBelow: landmarks)
  )
  let reads = [IndexedRead(index: 0, read: ActRead(kind: "text", lines: readLines))]
  func kept(_ text: String, _ names: [String]) -> String {
    names.filter { text.contains("\"\($0)\"") }.map { String($0.suffix(1)) }.joined()
  }
  let whole = ObservationComposer.compose(facts: composerFacts, parts: parts, reads: reads).observation.utf16.count
  var states: [String] = []
  var overBudget: [Int] = []
  for budget in stride(from: whole, through: 60, by: -1) {
    let limits = CompositionLimits(targetUnits: budget, maxUnits: budget, replyBytes: 61_440)
    let text = ObservationComposer.compose(facts: composerFacts, parts: parts, reads: reads, limits: limits).observation
    let read = "r" + kept(text, readLines)
    let state = text.contains("[content] unavailable reason=budget")
      ? "budget \(read)"
      : "s\(kept(text, statics)) e\(kept(text, buttons)) l\(kept(text, landmarks)) \(read)"
    if states.last != state { states.append(state) }
    if text.utf16.count > budget && state != "budget r" { overBudget.append(budget) }
  }
  c.equal("composer R5: static text, then elements, then landmarks, then read text, each from the end", states, [
    "s123 eABC l123 r123", "s12 eABC l123 r123", "s1 eABC l123 r123",
    "s eABC l123 r123", "s eAB l123 r123", "s eA l123 r123",
    "s e l123 r123", "s e l12 r123", "s e l1 r123",
    "s e l r123", "s e l r12", "s e l r1", "s e l r",
    "budget r",
  ])
  c.equal("composer R5: each observation fits its budget, except the smallest fallback", overBudget, [])
}
