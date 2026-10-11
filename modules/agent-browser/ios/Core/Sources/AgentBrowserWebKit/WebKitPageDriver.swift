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
  private let documentLock = NSLock()
  private var commits = 0
  private var commitWatchers: [UUID: () -> Void] = [:]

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

  public var documentCounter: Int {
    documentLock.withLock { commits }
  }

  public func backURL() -> URL? {
    onMain { self.tabs[self.active].backForwardList.backItem?.url }
  }

  public func goBack(deadlineMs: Int) -> LoadOutcome {
    guard let target = backURL() else { return .noHistory }
    return navigate(deadlineMs: deadlineMs, settlesAt: target) { webView in webView.goBack() }
  }

  public func forwardURL() -> URL? {
    onMain { self.tabs[self.active].backForwardList.forwardItem?.url }
  }

  public func goForward(deadlineMs: Int) -> LoadOutcome {
    guard let target = forwardURL() else { return .noHistory }
    return navigate(deadlineMs: deadlineMs, settlesAt: target) { webView in webView.goForward() }
  }

  public func reload(deadlineMs: Int) -> LoadOutcome {
    navigate(deadlineMs: deadlineMs) { webView in webView.reload() }
  }

  public func switchTab(to index: Int) -> Bool {
    onMain {
      guard self.tabs.indices.contains(index) else { return false }
      self.active = index
      self.onActiveTabChange?(self.tabs[index])
      return true
    }
  }

  public func lastCommittedGetURL() -> URL? {
    onMain { self.lastCommittedGet[ObjectIdentifier(self.tabs[self.active])] }
  }

  public func rebuildActiveTab(at url: URL) -> Bool {
    onMain {
      let old = self.tabs[self.active]
      let oldId = ObjectIdentifier(old)
      old.navigationDelegate = nil
      old.stopLoading()
      old.removeFromSuperview()
      for (key, entry) in self.pending where entry.webView == oldId {
        self.pending.removeValue(forKey: key)
        entry.finish(.failed)
      }
      self.mainFrameMethod[oldId] = nil
      self.lastCommittedGet[oldId] = nil
      self.terminated.remove(oldId)
      let fresh = self.makeWebView()
      self.tabs[self.active] = fresh
      self.onActiveTabChange?(fresh)
      return fresh.load(URLRequest(url: url)) != nil
    }
  }

  func addUserScript(_ script: WKUserScript) {
    configuration.userContentController.addUserScript(script)
  }

  func watchCommits(_ onCommit: @escaping () -> Void) -> UUID {
    let token = UUID()
    documentLock.withLock { commitWatchers[token] = onCommit }
    return token
  }

  func unwatchCommits(_ token: UUID) {
    documentLock.withLock { commitWatchers[token] = nil }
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
    let watchers = documentLock.withLock { () -> [() -> Void] in
      commits += 1
      return Array(commitWatchers.values)
    }
    watchers.forEach { $0() }
  }

  /// Spec section 11 and owner decision of 2026-10-05: the web content process died.
  /// End every pending navigation of this web view, and reload the last committed GET page
  /// only when `TabRecovery.mayReload` allows it for that page and for the page on screen.
  /// Never reload a checkout, payment or cart-add page.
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

  /// Phase A: `NavigationRule` decides. Phase C adds the full navigation policy.
  /// The method of each main-frame navigation is kept, so a POST page is never reloaded.
  public func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
    guard NavigationRule.allows(scheme: navigationAction.request.url?.scheme,
                                isFormResubmission: navigationAction.navigationType == .formResubmitted) else { return .cancel }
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
  ///
  /// `settlesAt`: WebKit sends no `didFinish` for a back navigation to an entry that
  /// `history.pushState` made (a single-page site). So the wait also ends when the web view
  /// shows that URL and does not load. Both properties are public and observable.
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

/// The observations of one wait. Main thread only.
private final class SettleWatch {
  var observations: [NSKeyValueObservation] = []
}
#endif
