#if canImport(UIKit) && canImport(WebKit)
import UIKit
import WebKit
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

public final class WebKitPageDriver: NSObject, PageDriver, WKNavigationDelegate {
  private let configuration: WKWebViewConfiguration
  private var tabs: [WKWebView] = []
  private var active = 0
  private var pending: [ObjectIdentifier: (webView: ObjectIdentifier, finish: (LoadOutcome) -> Void)] = [:]
  private var mainFrameMethod: [ObjectIdentifier: String] = [:]
  private var lastCommittedGet: [ObjectIdentifier: URL] = [:]
  private var terminated: Set<ObjectIdentifier> = []

  public var onActiveTabChange: ((WKWebView) -> Void)?
  public var onProcessTerminated: ((Bool) -> Void)?

  var pendingNavigationCount: Int { pending.count }

  public init(dataStoreId: UUID) {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = WKWebsiteDataStore(forIdentifier: dataStoreId)
    configuration.applicationNameForUserAgent = "Agent/Kyaloon"
    configuration.preferences.inactiveSchedulingPolicy = .none
    self.configuration = configuration
    super.init()
    tabs = [makeWebView()]
  }

  public var activeWebView: WKWebView { tabs[active] }

  public func currentPage() -> PageFacts {
    onMain {
      let webView = self.tabs[self.active]
      return PageFacts(
        url: webView.url,
        title: webView.title ?? "",
        tabIndex: self.active,
        tabCount: self.tabs.count,
        terminated: self.terminated.contains(ObjectIdentifier(webView))
      )
    }
  }

  public func load(_ url: URL, deadlineMs: Int) -> LoadOutcome {
    navigate(deadlineMs: deadlineMs) { webView in webView.load(URLRequest(url: url)) }
  }

  public func backURL() -> URL? {
    onMain { self.tabs[self.active].backForwardList.backItem?.url }
  }

  public func goBack(deadlineMs: Int) -> LoadOutcome {
    guard let target = backURL() else { return .noHistory }
    return navigate(deadlineMs: deadlineMs, settlesAt: target) { webView in webView.goBack() }
  }

  public func switchTab(to index: Int) -> Bool {
    onMain {
      guard self.tabs.indices.contains(index) else { return false }
      self.active = index
      self.onActiveTabChange?(self.tabs[index])
      return true
    }
  }

  public func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    resolve(navigation, .finished)
  }

  public func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    resolve(navigation, .failed)
  }

  public func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    resolve(navigation, .failed)
  }

  public func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
    let id = ObjectIdentifier(webView)
    terminated.remove(id)
    if (mainFrameMethod[id] ?? "GET") == "GET", let url = webView.url {
      lastCommittedGet[id] = url
    } else {
      lastCommittedGet[id] = nil
    }
  }

  public func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    let id = ObjectIdentifier(webView)
    terminated.insert(id)
    for (key, entry) in pending where entry.webView == id {
      pending.removeValue(forKey: key)
      entry.finish(.processTerminated)
    }
    var reloaded = false
    if let target = lastCommittedGet[id], TabRecovery.mayReload(current: webView.url, target: target) {
      webView.load(URLRequest(url: target))
      reloaded = true
    }
    onProcessTerminated?(reloaded)
  }

  public func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
    guard NavigationRule.allows(scheme: navigationAction.request.url?.scheme,
                                isFormResubmission: navigationAction.navigationType == .formResubmitted) else { return .cancel }
    if navigationAction.targetFrame?.isMainFrame == true {
      mainFrameMethod[ObjectIdentifier(webView)] = navigationAction.request.httpMethod ?? "GET"
    }
    return .allow
  }

  private func makeWebView() -> WKWebView {
    let webView = WKWebView(frame: .zero, configuration: configuration)
    webView.navigationDelegate = self
    #if DEBUG
    webView.isInspectable = true
    #endif
    return webView
  }

  private func navigate(deadlineMs: Int, settlesAt target: URL? = nil, start: @escaping (WKWebView) -> WKNavigation?) -> LoadOutcome {
    guard !Thread.isMainThread else { return .failed }
    let watch = SettleWatch()
    let outcome: DeadlineOutcome<LoadOutcome> = Deadline.wait(milliseconds: deadlineMs) { finish in
      DispatchQueue.main.async {
        let webView = self.tabs[self.active]
        let navigation = start(webView)
        if let navigation {
          self.pending[ObjectIdentifier(navigation)] = (ObjectIdentifier(webView), finish)
        }
        guard let target else {
          if navigation == nil { finish(.failed) }
          return
        }
        let key = navigation.map { ObjectIdentifier($0) }
        let settle: (WKWebView) -> Void = { webView in
          guard webView.url == target, !webView.isLoading else { return }
          if let key { self.pending.removeValue(forKey: key) }
          finish(.finished)
        }
        watch.observations = [
          webView.observe(\.url, options: [.new]) { webView, _ in settle(webView) },
          webView.observe(\.isLoading, options: [.new]) { webView, _ in settle(webView) },
        ]
      }
    }
    DispatchQueue.main.async { watch.observations.forEach { $0.invalidate() } }
    if case .value(let value) = outcome { return value }
    return .timedOut
  }

  private func resolve(_ navigation: WKNavigation?, _ outcome: LoadOutcome) {
    guard let navigation else { return }
    pending.removeValue(forKey: ObjectIdentifier(navigation))?.finish(outcome)
  }

  private func onMain<T>(_ body: @escaping () -> T) -> T {
    Thread.isMainThread ? body() : DispatchQueue.main.sync(execute: body)
  }
}

private final class SettleWatch {
  var observations: [NSKeyValueObservation] = []
}
#endif
