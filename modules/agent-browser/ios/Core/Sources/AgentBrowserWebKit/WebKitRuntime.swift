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
    if let failure: RuntimeReply<Reply> = checkVersion(deadlineMs: deadlineMs) { return failure }
    let outcome = evaluate(deadlineMs: deadlineMs - Self.elapsedMs(since: started)) { webView, finish in
      webView.callAsyncJavaScript("return JSON.stringify(await globalThis.__ky.\(name)(call))", arguments: ["call": call], in: nil, in: self.world, completionHandler: finish)
    }
    switch outcome {
    case .timedOut:
      return .timedOut
    case .value(.failed), .value(.navigated):
      return .invalid
    case .value(.replied(let text)):
      return (try? ContractCoding.decode(Reply.self, from: text)).map { .value($0) } ?? .invalid
    }
  }

  private func checkVersion<Reply>(deadlineMs: Int) -> RuntimeReply<Reply>? {
    let started = DispatchTime.now()
    while true {
      let document = driver.documentCounter
      if lock.withLock({ verifiedDocument == document }) { return nil }
      let remaining = deadlineMs - Self.elapsedMs(since: started)
      guard remaining > 0 else { return .timedOut }
      let outcome = evaluate(deadlineMs: remaining) { webView, finish in
        webView.evaluateJavaScript(Self.versionProbe, in: nil, in: self.world, completionHandler: finish)
      }
      switch outcome {
      case .value(.replied("1")):
        lock.withLock { verifiedDocument = document }
        return nil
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

  private func evaluate(deadlineMs: Int, _ start: @escaping (WKWebView, @escaping (Result<Any, Error>) -> Void) -> Void) -> DeadlineOutcome<Settled> {
    var watch: UUID?
    let outcome: DeadlineOutcome<Settled> = Deadline.wait(milliseconds: deadlineMs) { finish in
      watch = driver.watchCommits { finish(.navigated) }
      DispatchQueue.main.async {
        start(self.driver.activeWebView) { result in
          switch result {
          case .success(let value): finish((value as? String).map(Settled.replied) ?? .failed)
          case .failure: finish(.failed)
          }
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
