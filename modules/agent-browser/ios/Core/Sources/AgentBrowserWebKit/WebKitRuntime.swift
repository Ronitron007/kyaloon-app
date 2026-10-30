#if canImport(UIKit) && canImport(WebKit)
import UIKit
import WebKit
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

public final class WebKitRuntime: PageRuntime, ScriptPort {
  public static let worldName = "kyaloon-agent"

  private static let versionProbe = "typeof __ky === 'object' && __ky !== null ? String(__ky.version) : 'missing'"
  private static let exceptionMessageKey = "WKJavaScriptExceptionMessage"

  private let driver: WebKitPageDriver
  private let world = WKContentWorld.world(name: WebKitRuntime.worldName)
  private let scratch = WKContentWorld.world(name: ScriptWorld.scratchName)
  private let starts = ActStarts()
  private let lock = NSLock()
  private var verifiedDocument: Int?

  public init(driver: WebKitPageDriver, source: String = RuntimeSource.script) {
    self.driver = driver
    driver.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: world))
    driver.addMessageHandler(starts, name: ActStart.messageName, in: world)
  }

  public func observe(_ call: ObserveCall, deadlineMs: Int) -> RuntimeReply<ObserveParts> {
    run("observe", deadlineMs: deadlineMs) { call.bridgeObject() }
  }

  public func act(_ call: ActCall, deadlineMs: Int) -> RuntimeReply<ActOutcome> {
    let reply: RuntimeReply<ActOutcome> = run("act", deadlineMs: deadlineMs, acknowledged: true, call.bridgeObject)
    guard case .value(let outcome) = reply else { return reply }
    return ActStart.reply(outcome)
  }

  public func settle(_ call: SettleCall, deadlineMs: Int) -> RuntimeReply<SettleOutcome> {
    run("settle", deadlineMs: deadlineMs, call.bridgeObject)
  }

  public func locate(_ call: LocateCall, deadlineMs: Int) -> RuntimeReply<LocateOutcome> {
    run("locate", deadlineMs: deadlineMs, call.bridgeObject)
  }

  public func signals(deadlineMs: Int) -> RuntimeReply<Signals> {
    run("signals", deadlineMs: deadlineMs) { [:] }
  }

  public func chore(_ call: ChoreCall, deadlineMs: Int) -> RuntimeReply<[String: Bool]> {
    run("chore", deadlineMs: deadlineMs) { call.bridgeObject() }
  }

  public func probe(_ call: ProbeCall, deadlineMs: Int) -> RuntimeReply<ProbeReply> {
    run("probe", deadlineMs: deadlineMs) { call.bridgeObject() }
  }

  public func run(_ script: String, world: ScriptWorld, document: Int, href: String, deadlineMs: Int) -> RuntimeReply<ScriptRun> {
    guard !Thread.isMainThread else { return .notSent(detail: "main_thread") }
    let target = world == .page ? WKContentWorld.page : scratch
    let body = ScriptSource.body(script: script)
    let outcome = evaluate(document: document, deadlineMs: deadlineMs) { webView, finish in
      webView.__callAsyncJavaScript(body, arguments: [ScriptSource.hrefArgument: href], inFrame: nil, in: target, completionHandler: finish)
    }
    switch outcome {
    case .timedOut:
      return .timedOut
    case .value(.dialog(let reach)):
      return reach.cutByDialog()
    case .value(.navigated(sent: false)):
      return .notSent(detail: "document_changed")
    case .value(.navigated(sent: true)):
      return .value(.navigated)
    case .value(.failed(let message)):
      return .value(message?.hasPrefix("SyntaxError") == true ? .syntaxError : .threw)
    case .value(.replied(let text)):
      return ScriptSource.run(fromReply: text).map { .value($0) } ?? .invalid
    }
  }

  private enum Settled {
    case replied(String)
    case failed(message: String?)
    case navigated(sent: Bool)
    case dialog(CallReach)
  }

  private func run<Reply: Decodable>(_ name: String, deadlineMs: Int, acknowledged: Bool = false, _ object: () throws -> [String: Any]) -> RuntimeReply<Reply> {
    guard !Thread.isMainThread else { return .notSent(detail: "main_thread") }
    guard let call = try? object() else { return .notSent(detail: "action_json") }
    let started = DispatchTime.now()
    let document: Int
    switch checkVersion(deadlineMs: deadlineMs) {
    case .value(let verified): document = verified
    case .timedOut: return .timedOut
    case .invalid: return .invalid
    case .notSent(let detail): return .notSent(detail: detail)
    }
    if let base = call["ref_base"] as? Int, base != RefBase.of(document: document) { return .notSent(detail: "document_changed") }
    let startId = acknowledged ? UUID().uuidString : nil
    let outcome = evaluate(document: document, deadlineMs: deadlineMs - Self.elapsedMs(since: started), startId: startId) { webView, finish in
      var sent = call
      if let startId {
        sent["start_id"] = startId
        sent["not_after"] = ActStart.notAfter(sentAtMs: Int(Date().timeIntervalSince1970 * 1_000))
      }
      webView.__callAsyncJavaScript("return JSON.stringify(await globalThis.__ky.\(name)(call))", arguments: ["call": sent], inFrame: nil, in: self.world, completionHandler: finish)
    }
    guard driver.documentCounter == document else { return .invalid }
    switch outcome {
    case .timedOut:
      return .timedOut
    case .value(.dialog(let reach)):
      return reach.cutByDialog()
    case .value(.failed), .value(.navigated):
      return .invalid
    case .value(.replied(let text)):
      return (try? ContractCoding.decode(Reply.self, from: text)).map { .value($0) } ?? .invalid
    }
  }

  private func checkVersion(deadlineMs: Int) -> RuntimeReply<Int> {
    let started = DispatchTime.now()
    while true {
      let document = driver.documentCounter
      if lock.withLock({ verifiedDocument == document }) { return .value(document) }
      let remaining = deadlineMs - Self.elapsedMs(since: started)
      guard remaining > 0 else { return .timedOut }
      let outcome = evaluate(document: document, deadlineMs: remaining) { webView, finish in
        webView.__evaluateJavaScript(Self.versionProbe, inFrame: nil, in: self.world, completionHandler: finish)
      }
      switch outcome {
      case .value(.replied("1")):
        lock.withLock { verifiedDocument = document }
        return .value(document)
      case .value(.replied("missing")), .value(.failed):
        return .notSent(detail: "runtime_unavailable")
      case .value(.replied):
        return .notSent(detail: "runtime_version")
      case .value(.navigated):
        continue
      case .value(.dialog):
        return .notSent(detail: "dialog_open")
      case .timedOut:
        return .timedOut
      }
    }
  }

  private func evaluate(document: Int, deadlineMs: Int, startId: String? = nil, _ start: @escaping (WKWebView, @escaping (Any?, Error?) -> Void) -> Void) -> DeadlineOutcome<Settled> {
    var commitWatch: UUID?
    var dialogWatch: UUID?
    let call = CallBox(track: CallTrack(acknowledges: startId != nil))
    let outcome: DeadlineOutcome<Settled> = Deadline.wait(milliseconds: deadlineMs) { finish in
      commitWatch = driver.watchCommits { finish(.navigated(sent: call.track.reach != .notSent)) }
      dialogWatch = driver.dialogs.watch { finish(.dialog(call.track.reach)) }
      DispatchQueue.main.async {
        guard self.driver.documentCounter == document else { return finish(.navigated(sent: false)) }
        let webView = self.driver.activeWebView
        guard !self.driver.dialogs.holds(webView) else { return finish(.dialog(.notSent)) }
        if let startId { self.starts.calls[startId] = call }
        call.track.sent()
        start(webView) { value, error in
          guard let error else { return finish((value as? String).map(Settled.replied) ?? .failed(message: nil)) }
          finish(.failed(message: (error as NSError).userInfo[Self.exceptionMessageKey] as? String))
        }
      }
    }
    if let commitWatch { driver.unwatchCommits(commitWatch) }
    if let dialogWatch { driver.dialogs.unwatch(dialogWatch) }
    if let startId { DispatchQueue.main.async { self.starts.calls[startId] = nil } }
    return outcome
  }

  private static func elapsedMs(since start: DispatchTime) -> Int {
    Int((DispatchTime.now().uptimeNanoseconds - start.uptimeNanoseconds) / 1_000_000)
  }
}

private final class CallBox {
  var track: CallTrack

  init(track: CallTrack) {
    self.track = track
  }
}

private final class ActStarts: NSObject, WKScriptMessageHandler {
  var calls: [String: CallBox] = [:]

  func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let id = message.body as? String else { return }
    calls[id]?.track.acknowledged()
  }
}
#endif
