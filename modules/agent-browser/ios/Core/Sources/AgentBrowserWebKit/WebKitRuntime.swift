#if canImport(UIKit) && canImport(WebKit)
import UIKit
import WebKit
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

public final class WebKitRuntime: PageRuntime {
  public static let worldName = "kyaloon-agent"

  private static let versionProbe = "typeof __ky === 'object' && __ky !== null ? String(__ky.version) : 'missing'"

  private let driver: WebKitPageDriver
  private let world = WKContentWorld.world(name: WebKitRuntime.worldName)
  private let lock = NSLock()
  private var verifiedDocument: Int?

  public init(driver: WebKitPageDriver, source: String = RuntimeSource.script) {
    self.driver = driver
    driver.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: world))
  }

  public func observe(_ call: ObserveCall, deadlineMs: Int) -> RuntimeReply<ObserveParts> {
    run("observe", deadlineMs: deadlineMs) { call.bridgeObject() }
  }

  public func act(_ call: ActCall, deadlineMs: Int) -> RuntimeReply<ActOutcome> {
    run("act", deadlineMs: deadlineMs, call.bridgeObject)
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

  private enum Settled {
    case replied(String)
    case failed
    case navigated
  }

  private func run<Reply: Decodable>(_ name: String, deadlineMs: Int, _ object: () throws -> [String: Any]) -> RuntimeReply<Reply> {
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
    let outcome = evaluate(deadlineMs: deadlineMs - Self.elapsedMs(since: started)) { webView, finish in
      webView.__callAsyncJavaScript("return JSON.stringify(await globalThis.__ky.\(name)(call))", arguments: ["call": call], inFrame: nil, in: self.world, completionHandler: finish)
    }
    guard driver.documentCounter == document else { return .invalid }
    switch outcome {
    case .timedOut:
      return .timedOut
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
      let outcome = evaluate(deadlineMs: remaining) { webView, finish in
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
      case .timedOut:
        return .timedOut
      }
    }
  }

  // The Objective-C forms (`__evaluateJavaScript`, `__callAsyncJavaScript`) do not link libswiftWebKit.dylib.
  // A build for iOS 17 links the Swift forms to that library, and the iOS 18.5 simulator does not have it.
  private func evaluate(deadlineMs: Int, _ start: @escaping (WKWebView, @escaping (Any?, Error?) -> Void) -> Void) -> DeadlineOutcome<Settled> {
    var watch: UUID?
    let outcome: DeadlineOutcome<Settled> = Deadline.wait(milliseconds: deadlineMs) { finish in
      watch = driver.watchCommits { finish(.navigated) }
      DispatchQueue.main.async {
        start(self.driver.activeWebView) { value, error in
          finish(error == nil ? (value as? String).map(Settled.replied) ?? .failed : .failed)
        }
      }
    }
    if let watch { driver.unwatchCommits(watch) }
    return outcome
  }

  private static func elapsedMs(since start: DispatchTime) -> Int {
    Int((DispatchTime.now().uptimeNanoseconds - start.uptimeNanoseconds) / 1_000_000)
  }
}
#endif
