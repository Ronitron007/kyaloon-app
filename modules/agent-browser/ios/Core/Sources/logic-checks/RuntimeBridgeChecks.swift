import Foundation
import AgentBrowserLogic

private let runtimeGoldenDirectory = goldenDirectory.appendingPathComponent("runtime")

private func jsonObject(_ json: String) -> NSObject? {
  guard let object = try? JSONSerialization.jsonObject(with: Data(json.utf8), options: [.fragmentsAllowed]) else { return nil }
  return object as? NSObject
}

private func sameJSON(_ left: String, _ right: String) -> Bool {
  guard let left = jsonObject(left), let right = jsonObject(right) else { return false }
  return left.isEqual(right)
}

private func codec<T: Codable>(_ type: T.Type) -> (String) throws -> String {
  { json in ContractCoding.encode(try ContractCoding.decoder().decode(type, from: Data(json.utf8))) }
}

private func roundTrips<T: Codable>(_ type: T.Type, _ json: String) -> Bool {
  guard let encoded = try? codec(type)(json) else { return false }
  return sameJSON(encoded, json)
}

private func decodes<T: Decodable>(_ type: T.Type, _ json: String) -> Bool {
  (try? ContractCoding.decode(type, from: json)) != nil
}

private func loadGolden<T: Decodable>(_ type: T.Type, _ file: String) -> T? {
  guard let text = try? String(contentsOf: runtimeGoldenDirectory.appendingPathComponent(file), encoding: .utf8) else { return nil }
  return try? ContractCoding.decode(type, from: text)
}

private let runtimeGoldens: [(file: String, roundTrip: (String) throws -> String)] = [
  ("observe.product.json", codec(ObserveParts.self)),
  ("act.click-ok.json", codec(ActOutcome.self)),
  ("act.covered.json", codec(ActOutcome.self)),
  ("act.read-text.json", codec(ActOutcome.self)),
  ("settle.ok.json", codec(SettleOutcome.self)),
  ("settle.challenge.json", codec(SettleOutcome.self)),
  ("locate.ok.json", codec(LocateOutcome.self)),
]

func runtimeBridgeChecks(_ c: Checker) {
  goldenRoundTripChecks(c)
  goldenContentChecks(c)
  replyShapeChecks(c)
  signalsChecks(c)
  decodeStepChecks(c)
  actionFixtureChecks(c)
  callChecks(c)
}

private func goldenRoundTripChecks(_ c: Checker) {
  let onDisk = ((try? FileManager.default.contentsOfDirectory(atPath: runtimeGoldenDirectory.path)) ?? []).filter { $0.hasSuffix(".json") }.sorted()
  c.equal("runtime bridge: every golden file has a Swift check", onDisk, runtimeGoldens.map(\.file).sorted())
  for (file, roundTrip) in runtimeGoldens {
    let url = runtimeGoldenDirectory.appendingPathComponent(file)
    guard let text = try? String(contentsOf: url, encoding: .utf8) else {
      c.check("runtime bridge: \(file) is readable", false, url.path)
      continue
    }
    do {
      let encoded = try roundTrip(text)
      c.check("runtime bridge: \(file) decodes and encodes back to the same JSON", sameJSON(encoded, text), "encoded: \(encoded)")
    } catch {
      c.check("runtime bridge: \(file) decodes", false, "\(error)")
    }
  }
}

private func goldenContentChecks(_ c: Checker) {
  let product = loadGolden(ObserveParts.self, "observe.product.json")
  c.equal("runtime bridge: observe.product has the product stage", product?.stage, "product")
  c.equal("runtime bridge: observe.product has the view", product?.view, ViewPart(screen: 1, screens: 5, width: 390, height: 664, scrolled: 0))
  c.equal("runtime bridge: observe.product has one app_wall layer", product?.blocking.map { [$0.kind, String($0.covers), String($0.items.count)] }, [["app_wall", "31", "2"]])
  c.equal("runtime bridge: the layer item is an element with a ref", product?.blocking.first?.items.first,
          .element(ElementPart(fresh: true, ref: 300_014, role: "button", name: "Continue on web")))
  if case .items(let items, let truncated)? = product?.content {
    c.equal("runtime bridge: observe.product has 15 content items", items.count, 15)
    c.equal("runtime bridge: observe.product cut no content item", truncated, 0)
    c.equal("runtime bridge: the first content item is a heading", items.first, .heading(level: 1, text: "Amul Taaza Toned Milk"))
    c.equal("runtime bridge: the last content item is a list", items.last, .list(text: "Similar products", items: 12, loaded: 6))
    c.equal("runtime bridge: a combobox keeps its options", items[5], .element(ElementPart(
      fresh: false, ref: 300_032, role: "combobox", name: "Pack size", attrs: ElementAttributes(options: 3),
      options: [OptionPart(text: "500 ml", selected: true), OptionPart(text: "1 L", selected: false), OptionPart(text: "2 L", selected: false)])))
    c.equal("runtime bridge: a field keeps its value, class and flag", items[7], .element(ElementPart(
      fresh: false, ref: 300_034, role: "textbox", name: "Delivery pincode", attrs: ElementAttributes(required: true, value: "560034", field: "pincode"))))
  } else {
    c.check("runtime bridge: observe.product has content items", false)
  }
  c.equal("runtime bridge: observe.product has the offscreen landmarks", product?.offscreen,
          OffscreenPart(above: 0, below: 9, landmarksBelow: ["Product details", "Similar products", "Reviews"]))
  c.equal("runtime bridge: observe.product has the frames", product?.frames?.map { [$0.origin, $0.frameClass, String($0.covers)] },
          [["https://accounts.google.com", "login", "12"], ["https://widget.example", "other", "3"]])
  c.equal("runtime bridge: observe.product has the signals", product?.signals, Signals(cartCount: 1, priceInr: 29, outOfStock: false, appWall: true))

  let clicked = loadGolden(ActOutcome.self, "act.click-ok.json")
  c.equal("runtime bridge: act.click-ok is ok with a method detail", clicked.map { [$0.status.rawValue, $0.detail ?? ""] }, ["ok", "method:pointer"])
  c.equal("runtime bridge: act.click-ok keeps the state before", clicked?.before,
          ActBefore(href: "https://blinkit.com/prn/amul-taaza-toned-milk/prid/11", cartCount: 0, stage: "product"))
  let covered = loadGolden(ActOutcome.self, "act.covered.json")
  c.equal("runtime bridge: act.covered is not_run, covered, with a ref_hint", covered.map { [$0.status.rawValue, $0.reason ?? "", String($0.refHint ?? 0)] }, ["not_run", "covered", "300014"])
  let text = loadGolden(ActOutcome.self, "act.read-text.json")
  c.equal("runtime bridge: act.read-text carries a text read", text?.read?.kind, "text")
  c.equal("runtime bridge: act.read-text keeps its lines", text?.read?.lines.last, "Delivery in \u{2039} 10 minutes")
  c.equal("runtime bridge: act.read-text cut nothing", text?.read?.truncated, 0)
  c.equal("runtime bridge: act.read-text has no state before (a read cannot change the page)", text?.before, nil)
  c.equal("runtime bridge: act.covered keeps a state before without a cart count", covered?.before,
          ActBefore(href: "https://blinkit.com/prn/amul-taaza-toned-milk/prid/11", cartCount: nil, stage: "product"))
  c.equal("runtime bridge: a before without a cart count has none", covered?.before.map { $0.cartCount == nil }, true)
  c.equal("runtime bridge: settle.ok", loadGolden(SettleOutcome.self, "settle.ok.json"), SettleOutcome(result: .ok, ms: 412, stage: "cart"))
  c.equal("runtime bridge: settle.challenge", loadGolden(SettleOutcome.self, "settle.challenge.json"), SettleOutcome(result: .challenge, ms: 1180, stage: "challenge"))
  c.equal("runtime bridge: locate.ok", loadGolden(LocateOutcome.self, "locate.ok.json"), .rect(x: 24, y: 312.5, width: 72, height: 36))
}

private func replyShapeChecks(_ c: Checker) {
  c.check("runtime bridge: a minimal observe reply round trips", roundTrips(ObserveParts.self, #"{"stage":"unknown","blocking":[],"content":{"unavailable":"loading"},"signals":{}}"#))
  c.check("runtime bridge: content with a runtime cut round trips", roundTrips(ObserveParts.self, #"{"stage":"cart","blocking":[],"content":{"items":[{"kind":"text","text":"Total"}],"truncated":7},"signals":{"cart_count":2}}"#))
  c.check("runtime bridge: a secret mask passes through unchanged", roundTrips(ObservationItemPart.self, #"{"kind":"element","fresh":false,"ref":5,"role":"textbox","name":"Code","attrs":{"field":"otp","value":"{{secret}}"},"options":[]}"#))
  c.check("runtime bridge: every element flag round trips", roundTrips(ObservationItemPart.self, #"{"kind":"element","fresh":true,"ref":9,"role":"switch","name":"Gift","attrs":{"checked":true,"selected":true,"disabled":true,"required":true,"expanded":true,"collapsed":true,"pos":"fixed"},"options":[]}"#))
  c.check("runtime bridge: an img item round trips", roundTrips(ObservationItemPart.self, #"{"kind":"img","text":"Pouch"}"#))
  c.check("runtime bridge: a locate reason round trips", roundTrips(LocateOutcome.self, #"{"reason":"hidden"}"#))
  c.check("runtime bridge: a re_resolved outcome round trips", roundTrips(ActOutcome.self, #"{"status":"ok","reason":"re_resolved","ref_hint":300014}"#))
  c.check("runtime bridge: a settle result expect_failed round trips", roundTrips(SettleOutcome.self, #"{"result":"expect_failed","ms":2003,"stage":"product"}"#))

  c.check("runtime bridge: an item of an unknown kind fails to decode", !decodes(ObservationItemPart.self, #"{"kind":"video","text":"x"}"#))
  c.check("runtime bridge: an element with no ref fails to decode", !decodes(ObservationItemPart.self, #"{"kind":"element","fresh":false,"role":"button","name":"ADD","attrs":{},"options":[]}"#))
  c.check("runtime bridge: content with neither items nor unavailable fails to decode", !decodes(ContentPart.self, "{}"))
  c.check("runtime bridge: content with both items and unavailable fails to decode", !decodes(ContentPart.self, #"{"items":[],"truncated":0,"unavailable":"loading"}"#))
  c.check("runtime bridge: a settle result outside the three fails to decode", !decodes(SettleOutcome.self, #"{"result":"timeout","ms":1,"stage":"cart"}"#))
  c.check("runtime bridge: a locate outcome with no rect and no reason fails to decode", !decodes(LocateOutcome.self, "{}"))
  c.check("runtime bridge: a locate outcome with both fails to decode", !decodes(LocateOutcome.self, #"{"rect":{"x":0,"y":0,"width":1,"height":1},"reason":"hidden"}"#))
  c.check("runtime bridge: an act status outside the contract fails to decode", !decodes(ActOutcome.self, #"{"status":"done"}"#))
  c.check("runtime bridge: a fractional millisecond count fails to decode", !decodes(SettleOutcome.self, #"{"result":"ok","ms":412.5,"stage":"cart"}"#))
}

private func signalsChecks(_ c: Checker) {
  let json = #"{"cart_count":2,"app_wall":true}"#
  let signals = try? ContractCoding.decode(Signals.self, from: json)
  c.equal("signals: cart_count and app_wall decode", signals, Signals(cartCount: 2, appWall: true))
  c.check("signals: they encode back to the same JSON", signals.map { sameJSON(ContractCoding.encode($0), json) } ?? false)
  c.equal("signals: no signal encodes to an empty object", ContractCoding.encode(Signals()), "{}")
  let all = #"{"cart_count":1,"price_inr":2499.5,"out_of_stock":false,"challenge":true,"login_wall":false,"otp_prompt":true,"location_prompt":false,"app_wall":true}"#
  c.check("signals: all eight phase B signals round trip", roundTrips(Signals.self, all))
  c.equal("signals: price_inr is a number with decimals", (try? ContractCoding.decode(Signals.self, from: all))?.priceInr, 2499.5)
}

private func decodeStepChecks(_ c: Checker) {
  let json = #"{"task_id":"t","tool_use_id":"u","deadline_ms":5000,"actions":[{"type":"click","selector":".add","match":"ADD","settle":"skip"}]}"#
  let request = try? ContractCoding.decodeStep(json)
  c.equal("decodeStep: the typed action keeps settle", request?.actions.first?.settle, "skip")
  c.equal("decodeStep: one raw action for one action", request?.rawActions.count, 1)
  let raw = request?.rawActions.first.flatMap(jsonObject) as? NSDictionary
  c.equal("decodeStep: the raw action keeps selector", raw?["selector"] as? String, ".add")
  c.equal("decodeStep: the raw action keeps match", raw?["match"] as? String, "ADD")
  c.equal("decodeStep: the raw action keeps type and settle", [raw?["type"] as? String, raw?["settle"] as? String], ["click", "skip"])
  c.equal("decodeStep: the other request fields still decode", [request?.taskId, request?.toolUseId], ["t", "u"])

  let two = #"{"task_id":"t","tool_use_id":"u","deadline_ms":5000,"actions":[{"type":"scroll","direction":"down","screens":1.5},{"type":"press_key","key":"Space","x":3}]}"#
  let pair = try? ContractCoding.decodeStep(two)
  c.equal("decodeStep: raw actions keep the order of the actions", pair?.rawActions.map { (jsonObject($0) as? NSDictionary)?["type"] as? String }, ["scroll", "press_key"])
  c.equal("decodeStep: a raw action keeps a field that ActionPayload drops", (pair?.rawActions.last.flatMap(jsonObject) as? NSDictionary)?["x"] as? Int, 3)

  let fetch = #"{"task_id":"t","tool_use_id":"u","deadline_ms":5000,"actions":[{"type":"fetch","url":"https://blinkit.com/v1/x","method":"POST","headers":{"Content-Type":"application/json"},"body":"{\"qty\":1}"}]}"#
  let headers = (try? ContractCoding.decodeStep(fetch))?.rawActions.first.flatMap(jsonObject) as? NSDictionary
  c.equal("decodeStep: a header name keeps its case", (headers?["headers"] as? NSDictionary)?.allKeys as? [String], ["Content-Type"])

  if let request {
    c.check("decodeStep: rawActions stays out of the encoded request", !ContractCoding.encode(request).lowercased().contains("raw"))
    c.equal("decodeStep: a request built in Swift has no raw actions", StepRequest(taskId: "t", toolUseId: "u", actions: request.actions, deadlineMs: 5000).rawActions, [])
  } else {
    c.check("decodeStep: the request decodes", false)
  }
  c.equal("decodeStep: bad JSON is invalid_call", rejection { try ContractCoding.decodeStep("{nope") }, .invalidCall)
  c.equal("decodeStep: a missing field is invalid_call", rejection { try ContractCoding.decodeStep(#"{"task_id":"x"}"#) }, .invalidCall)
  c.equal("decodeStep: an action that is not an object is invalid_call",
          rejection { try ContractCoding.decodeStep(#"{"task_id":"t","tool_use_id":"u","deadline_ms":5000,"actions":["click"]}"#) }, .invalidCall)

  let bridge = BrowserBridge(runner: Fixture.runner())
  let step = bridge.step(#"{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F","tool_use_id":"tu_9","deadline_ms":30000,"actions":[{"type":"click","selector":".add","match":"ADD","settle":"skip"}]}"#)
  c.check("decodeStep: the bridge accepts a step with release 4 action fields", step.hasPrefix(#"{"ok":true,"value":{"page":"#), step)
}

private func actionFixtureChecks(_ c: Checker) {
  let url = repoRoot.appendingPathComponent("src/agent/contracts/examples/browser-actions.json")
  guard let data = try? Data(contentsOf: url), let fixtures = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
    c.check("decodeStep: browser-actions.json is readable", false, url.path)
    return
  }
  var kept = 0
  for fixture in fixtures {
    guard fixture["schema"] as? String == "Action", fixture["valid"] as? Bool == true, let id = fixture["fixture_id"] as? String,
          let action = fixture["input"] as? [String: Any] else { continue }
    let request: [String: Any] = ["task_id": "task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F", "tool_use_id": "tu_1", "deadline_ms": 5000, "actions": [action]]
    guard let body = try? JSONSerialization.data(withJSONObject: request), let json = String(data: body, encoding: .utf8) else { continue }
    let raw = (try? ContractCoding.decodeStep(json))?.rawActions.first.flatMap(jsonObject)
    c.check("decodeStep: \(id) keeps its JSON as sent", raw?.isEqual(action as NSDictionary) ?? false)
    kept += 1
  }
  c.check("decodeStep: every valid action fixture was found", kept >= 53, "kept \(kept)")
}

private func callChecks(_ c: Checker) {
  c.equal("runtime bridge: the bridge version is 1", RuntimeBridge.version, 1)
  let source = try? String(contentsOf: repoRoot.appendingPathComponent("src/agent/runtime/bridge.ts"), encoding: .utf8)
  c.check("runtime bridge: bridge.ts declares the same version", source?.contains("export const BRIDGE_VERSION = \(RuntimeBridge.version)\n") ?? false)

  let action = ActionPayload(type: "click", ref: 3)
  let raw = #"{"ref":3,"type":"click"}"#
  let observe = ObserveCall(refBase: 30_000_000, paymentHosts: ["razorpay.com"])
  c.equal("runtime bridge: an observe call holds the base and the payment hosts", [String(observe.refBase)] + observe.paymentHosts, ["30000000", "razorpay.com"])
  let act = ActCall(index: 1, action: action, rawAction: raw, refBase: 30_000_000, paymentHosts: ["razorpay.com"])
  c.equal(
    "runtime bridge: an act call holds the typed action, its raw JSON and the payment hosts",
    [String(act.index), act.action.type, act.rawAction, String(act.refBase)] + act.paymentHosts,
    ["1", "click", raw, "30000000", "razorpay.com"]
  )
  let before = ActBefore(href: "https://blinkit.com/", cartCount: nil, stage: "product")
  let settle = SettleCall(action: action, rawAction: raw, before: before, paymentHosts: ["razorpay.com"], pollMs: 100, quietMs: 300, capMs: 2_000)
  c.equal(
    "runtime bridge: a settle call holds the state before, the payment hosts and the settings",
    [String(settle.pollMs), String(settle.quietMs), String(settle.capMs), settle.before?.stage ?? ""] + settle.paymentHosts,
    ["100", "300", "2000", "product", "razorpay.com"]
  )
  c.equal("runtime bridge: a settle call may have no state before", SettleCall(action: action, rawAction: raw, paymentHosts: [], pollMs: 100, quietMs: 300, capMs: 2_000).before, nil)
  let locate = LocateCall(rawAction: raw, refBase: 30_000_000)
  c.equal("runtime bridge: a locate call holds the raw JSON and the base", [locate.rawAction, String(locate.refBase)], [raw, "30000000"])
}
