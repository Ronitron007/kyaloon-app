#if canImport(UIKit) && canImport(WebKit)
import UIKit
import WebKit
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

/// The WKWebView side of `PageDriver` (spec sections 2, 6.1 and 7, phase A part).
///
/// Every WebKit call runs on the main thread. The step runner calls this class on its own
/// queue and waits with `Deadline`. A call on the main thread returns `.failed` at once,
/// because a wait on the main thread would block WebKit itself.
public final class WebKitPageDriver: NSObject, PageDriver, WKNavigationDelegate {
  private let configuration: WKWebViewConfiguration
  private var tabs: [WKWebView] = []
  private var active = 0
  /// Pending navigations, keyed by the navigation, with the web view that started each one.
  private var pending: [ObjectIdentifier: (webView: ObjectIdentifier, finish: (LoadOutcome) -> Void)] = [:]
  /// The HTTP method of the latest main-frame navigation of each web view.
  private var mainFrameMethod: [ObjectIdentifier: String] = [:]
  /// The last committed page of each web view that a GET request made. A POST page is never kept.
  private var lastCommittedGet: [ObjectIdentifier: URL] = [:]
  /// Web views whose content process died. A commit clears the mark.
  private var terminated: Set<ObjectIdentifier> = []

  /// Called on the main thread when the active tab changes.
  public var onActiveTabChange: ((WKWebView) -> Void)?
  /// Called on the main thread after a web content process dies. The Bool says if the driver reloaded the page.
  public var onProcessTerminated: ((Bool) -> Void)?

  /// The number of pending navigations. Main thread only. The tests use it.
  var pendingNavigationCount: Int { pending.count }

  /// Call on the main thread.
  public init(dataStoreId: UUID) {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = WKWebsiteDataStore(forIdentifier: dataStoreId)
    configuration.applicationNameForUserAgent = "Agent/Kyaloon"
    configuration.preferences.inactiveSchedulingPolicy = .none
    self.configuration = configuration
    super.init()
    tabs = [makeWebView()]
  }

  /// The web view of the active tab. Main thread only.
  public var activeWebView: WKWebView { tabs[active] }

  // MARK: PageDriver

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
    guard backURL() != nil else { return .noHistory }
    return navigate(deadlineMs: deadlineMs) { webView in webView.goBack() }
  }

  public func switchTab(to index: Int) -> Bool {
    onMain {
      guard self.tabs.indices.contains(index) else { return false }
      self.active = index
      self.onActiveTabChange?(self.tabs[index])
      return true
    }
  }

  // MARK: WKNavigationDelegate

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

  /// Spec section 11 and owner decision of 2026-10-05: the web content process died.
  /// End every pending navigation of this web view, and reload the last committed GET page
  /// only when `TabRecovery.mayReload` allows it. Never reload a checkout or payment page.
  public func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    let id = ObjectIdentifier(webView)
    terminated.insert(id)
    for (key, entry) in pending where entry.webView == id {
      pending.removeValue(forKey: key)
      entry.finish(.processTerminated)
    }
    var reloaded = false
    if let target = lastCommittedGet[id], TabRecovery.mayReload(target) {
      webView.load(URLRequest(url: target))
      reloaded = true
    }
    onProcessTerminated?(reloaded)
  }

  /// Phase A: only `https`, `about` and `blob` load. Phase C adds the full navigation policy.
  /// The method of each main-frame navigation is kept, so a POST page is never reloaded.
  public func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
    let scheme = navigationAction.request.url?.scheme?.lowercased() ?? ""
    guard ["https", "about", "blob"].contains(scheme) else { return .cancel }
    if navigationAction.targetFrame?.isMainFrame == true {
      mainFrameMethod[ObjectIdentifier(webView)] = navigationAction.request.httpMethod ?? "GET"
    }
    return .allow
  }

  // MARK: Private

  private func makeWebView() -> WKWebView {
    let webView = WKWebView(frame: .zero, configuration: configuration)
    webView.navigationDelegate = self
    #if DEBUG
    webView.isInspectable = true
    #endif
    return webView
  }

  /// Starts a navigation on the main thread and waits for its finish or failure.
  private func navigate(deadlineMs: Int, start: @escaping (WKWebView) -> WKNavigation?) -> LoadOutcome {
    guard !Thread.isMainThread else { return .failed }
    let outcome: DeadlineOutcome<LoadOutcome> = Deadline.wait(milliseconds: deadlineMs) { finish in
      DispatchQueue.main.async {
        let webView = self.tabs[self.active]
        guard let navigation = start(webView) else {
          finish(.failed)
          return
        }
        self.pending[ObjectIdentifier(navigation)] = (ObjectIdentifier(webView), finish)
      }
    }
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
#endif
