import Foundation
import AgentBrowserLogic

let runtimeGoldenDirectory = goldenDirectory.appendingPathComponent("runtime")

func runtimeBridgeChecks(_ c: Checker) {
  let files = ((try? FileManager.default.contentsOfDirectory(atPath: runtimeGoldenDirectory.path)) ?? []).filter { $0.hasSuffix(".json") }.sorted()
  c.equal("runtime golden: the nine bridge replies", files, [
    "act.click-ok.json", "act.covered.json", "act.late-start.json", "act.read-text.json", "locate.ok.json",
    "observe.product.json", "probe.cart.json", "settle.challenge.json", "settle.ok.json",
  ])
  let reencoders: [String: (String) -> String?] = [
    "observe": { reencode(ObserveParts.self, $0) },
    "act": { reencode(ActOutcome.self, $0) },
    "settle": { reencode(SettleOutcome.self, $0) },
    "locate": { reencode(LocateOutcome.self, $0) },
    "probe": { reencode(ProbeReply.self, $0) },
  ]
  for file in files {
    let json = runtimeGoldenText(file)
    let encoded = reencoders[String(file.prefix { $0 != "." })]?(json)
    c.check("runtime golden: \(file) decodes and encodes back to the same JSON", encoded.map { sameJSON($0, json) } == true, encoded ?? "no decode")
  }

  let parts = runtimeGolden(ObserveParts.self, "observe.product.json")
  c.equal("runtime golden: observe.product has stage product", parts?.stage, "product")
  c.equal("runtime golden: observe.product view", parts?.view, ObserveParts.View(screen: 1, screens: 7, width: 390, height: 844, scrolled: 0))
  c.equal("runtime golden: observe.product has one app_wall layer", parts?.blocking.map(\.kind), ["app_wall"])
  c.equal("runtime golden: observe.product gives Continue on web a fresh ref",
          parts?.blocking.first.flatMap { elementRefs($0.items)["Continue on web"] }, ElementRef(ref: 300213, fresh: true))
  if case .items(let items, let truncated)? = parts?.content {
    c.equal("runtime golden: observe.product has 14 content items", items.count, 14)
    c.equal("runtime golden: observe.product gives ADD its ref", elementRefs(items)["ADD"], ElementRef(ref: 300019, fresh: false))
    c.equal("runtime golden: observe.product has a level 1 heading", items.compactMap(headingLevel).first, 1)
    c.equal("runtime golden: observe.product cut no content", truncated, 0)
  } else {
    c.check("runtime golden: observe.product has content items", false, "\(String(describing: parts?.content))")
  }
  c.equal("runtime golden: observe.product offscreen", parts?.offscreen,
          ObserveParts.Offscreen(above: 0, below: 64, landmarksBelow: ["Product Details", "Highlights", "Info", "Similar products", "People also bought"]))
  c.equal("runtime golden: observe.product frames", parts?.frames, [ObserveParts.Frame(origin: "https://td.doubleclick.net", frameClass: "other", covers: 0)])
  var productSignals = Signals()
  productSignals.cartCount = 0
  productSignals.priceInr = 194
  productSignals.outOfStock = false
  productSignals.appWall = true
  c.equal("runtime golden: observe.product signals", parts?.signals, productSignals)

  let href = "https://blinkit.com/prn/fastup-reload-electrolyte-drink-lemon-flavour-20-effervescent-tablets/prid/391455"
  let click = runtimeGolden(ActOutcome.self, "act.click-ok.json")
  c.equal("runtime golden: act.click-ok is ok", click?.status, .ok)
  c.equal("runtime golden: act.click-ok has the pointer detail", click?.detail, "method:pointer")
  c.equal("runtime golden: act.click-ok has the state before the click", click?.before, ActBefore(href: href, cartCount: 0, stage: "product"))
  let covered = runtimeGolden(ActOutcome.self, "act.covered.json")
  c.equal("runtime golden: act.covered is not_run", covered?.status, .notRun)
  c.equal("runtime golden: act.covered has reason covered", covered?.reason, "covered")
  c.equal("runtime golden: act.covered has the ref of the cover", covered?.refHint, 300213)
  c.equal("runtime golden: act.late-start is the late-start refusal of Swift", runtimeGolden(ActOutcome.self, "act.late-start.json"), ActStart.late)
  c.equal("runtime golden: Swift maps act.late-start to not sent, detail late_start",
          runtimeGolden(ActOutcome.self, "act.late-start.json").map(ActStart.reply), .notSent(detail: ActStart.lateDetail))
  let read = runtimeGolden(ActOutcome.self, "act.read-text.json")?.read
  c.equal("runtime golden: act.read-text has a text read", read?.kind, "text")
  c.equal("runtime golden: act.read-text has 12 lines", read?.lines.count, 12)
  c.equal("runtime golden: act.read-text cut nothing", read?.truncated, 0)
  c.equal("runtime golden: settle.ok", runtimeGolden(SettleOutcome.self, "settle.ok.json"), SettleOutcome(result: .ok, ms: 412, stage: "product"))
  c.equal("runtime golden: settle.challenge", runtimeGolden(SettleOutcome.self, "settle.challenge.json"), SettleOutcome(result: .challenge, ms: 1830, stage: "challenge"))
  c.equal("runtime golden: probe.cart is a cart with no focused secret", runtimeGolden(ProbeReply.self, "probe.cart.json"), ProbeReply(stage: "cart", secretFocused: false, href: "https://shop.test/cart"))
  c.equal("runtime bridge: a probe call carries the payment hosts", ProbeCall(paymentHosts: ["razorpay.com"]).bridgeObject()["payment_hosts"] as? [String], ["razorpay.com"])
  c.equal("runtime golden: locate.ok", runtimeGolden(LocateOutcome.self, "locate.ok.json"), .rect(PageRect(x: 270, y: 471.5, width: 96, height: 36)))
  c.equal("runtime bridge: a locate reason decodes", try? ContractCoding.decode(LocateOutcome.self, from: #"{"reason":"hidden"}"#), .reason("hidden"))
  c.equal("runtime bridge: loading content decodes",
          (try? ContractCoding.decode(ObserveParts.self, from: #"{"stage":"unknown","blocking":[],"content":{"unavailable":"loading"},"signals":{}}"#))?.content,
          .unavailable("loading"))

  let step = try? ContractCoding.decodeStep(#"{"task_id":"t","tool_use_id":"u","deadline_ms":5000,"actions":[{"type":"click","selector":".add","match":"ADD","settle":"skip"}]}"#)
  let rawClick = step?.rawActions.first.flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] }
  c.equal("decodeStep: the raw action keeps selector", rawClick?["selector"] as? String, ".add")
  c.equal("decodeStep: the raw action keeps match", rawClick?["match"] as? String, "ADD")
  c.equal("decodeStep: the decoded action has settle skip", step?.actions.first?.settle, "skip")
  let waitJSON = #"{"type":"wait_for","text_visible":"Added","timeout_ms":3000}"#
  let selectJSON = #"{"type":"select_option","ref":300016,"option_text":"2 x 20 tablets"}"#
  let pair = try? ContractCoding.decodeStep(#"{"task_id":"t","tool_use_id":"u","deadline_ms":5000,"actions":[\#(waitJSON),\#(selectJSON)]}"#)
  c.check("decodeStep: each raw action is the JSON of its action, with snake_case keys",
          pair.map { $0.rawActions.count == 2 && zip($0.rawActions, [waitJSON, selectJSON]).allSatisfy(sameJSON) } == true,
          "\(pair?.rawActions ?? [])")
  c.equal("decodeStep: bad JSON is invalid_call", rejection { try ContractCoding.decodeStep("{nope") }, .invalidCall)

  let signalsJSON = #"{"cart_count":2,"app_wall":true}"#
  let decodedSignals = try? ContractCoding.decode(Signals.self, from: signalsJSON)
  c.equal("signals: cart_count decodes", decodedSignals?.cartCount, 2)
  c.equal("signals: app_wall decodes", decodedSignals?.appWall, true)
  c.check("signals: encode back to the same JSON", decodedSignals.map { sameJSON(ContractCoding.encode($0), signalsJSON) } == true,
          decodedSignals.map { ContractCoding.encode($0) } ?? "no decode")
}

struct ElementRef: Equatable {
  let ref: Int
  let fresh: Bool
}

func elementRefs(_ items: [ObservationItemPart]) -> [String: ElementRef] {
  var refs: [String: ElementRef] = [:]
  for case .element(let element) in items {
    refs[element.name] = ElementRef(ref: element.ref, fresh: element.fresh)
  }
  return refs
}

func headingLevel(_ item: ObservationItemPart) -> Int? {
  guard case .heading(let level, _) = item else { return nil }
  return level
}

func runtimeGoldenText(_ file: String) -> String {
  (try? String(contentsOf: runtimeGoldenDirectory.appendingPathComponent(file), encoding: .utf8)) ?? ""
}

func runtimeGolden<T: Decodable>(_ type: T.Type, _ file: String) -> T? {
  try? ContractCoding.decode(type, from: runtimeGoldenText(file))
}

func reencode<T: Codable>(_ type: T.Type, _ json: String) -> String? {
  (try? ContractCoding.decode(type, from: json)).map { ContractCoding.encode($0) }
}

func sameJSON(_ a: String, _ b: String) -> Bool {
  guard let left = try? JSONSerialization.jsonObject(with: Data(a.utf8)),
        let right = try? JSONSerialization.jsonObject(with: Data(b.utf8)) else { return false }
  return (left as AnyObject).isEqual(right)
}
