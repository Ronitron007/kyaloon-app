#if canImport(UIKit) && canImport(WebKit)
import UIKit
import WebKit
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

public final class WebKitPageDriver: NSObject, PageDriver, WKNavigationDelegate, WKUIDelegate {
  private let configuration: WKWebViewConfiguration
  private let mode: ModeState
  private let opener: ExternalAppOpener
  private let onExternalApp: (ExternalAppEvent) -> Void
  let dialogs: DialogRouter
  private var tabs: [WKWebView] = []
  private var active = 0
  private var pending: [ObjectIdentifier: (webView: ObjectIdentifier, finish: (LoadOutcome) -> Void)] = [:]
  private var mainFrameMethod: [ObjectIdentifier: String] = [:]
  private var lastCommittedGet: [ObjectIdentifier: URL] = [:]
  private var terminated: Set<ObjectIdentifier> = []
  private let documentLock = NSLock()
  private var commits = 0
  private var commitWatchers: [UUID: () -> Void] = [:]

  public var onActiveTabChange: ((WKWebView) -> Void)?
  public var onProcessTerminated: ((Bool) -> Void)?

  var pendingNavigationCount: Int { pending.count }

  public init(
    dataStoreId: UUID,
    mode: ModeState = ModeState(),
    opener: ExternalAppOpener = SystemAppOpener(),
    dialogLifetimeMs: Int = DialogRule.lifetimeMs,
    onExternalApp: @escaping (ExternalAppEvent) -> Void = { _ in }
  ) {
    self.mode = mode
    self.opener = opener
    self.onExternalApp = onExternalApp
    dialogs = DialogRouter(mode: mode, lifetimeMs: dialogLifetimeMs)
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = WKWebsiteDataStore(forIdentifier: dataStoreId)
    configuration.applicationNameForUserAgent = UserAgent.applicationName(osVersion: ProcessInfo.processInfo.operatingSystemVersion)
    configuration.preferences.inactiveSchedulingPolicy = .none
    self.configuration = configuration
    super.init()
    tabs = [makeWebView()]
    dialogs.activate(tabs[0])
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
      self.dialogs.activate(self.tabs[index])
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
      self.dialogs.end(old, .tabClosed)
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
      self.dialogs.activate(fresh)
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

  public func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    let id = ObjectIdentifier(webView)
    dialogs.end(webView, .processTerminated)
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
    if handOffPaymentApp(navigationAction.request.url) { return .cancel }
    guard NavigationRule.allows(scheme: navigationAction.request.url?.scheme,
                                isFormResubmission: navigationAction.navigationType == .formResubmitted) else { return .cancel }
    if navigationAction.targetFrame?.isMainFrame == true {
      mainFrameMethod[ObjectIdentifier(webView)] = navigationAction.request.httpMethod ?? "GET"
      dialogs.end(webView, .navigation)
    }
    return .allow
  }

  public func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    handOffPaymentApp(navigationAction.request.url)
    return nil
  }

  public func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor () -> Void) {
    dialogs.alert(message, in: webView, completion: completionHandler)
  }

  public func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor (Bool) -> Void) {
    dialogs.confirm(message, in: webView, completion: completionHandler)
  }

  public func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor (String?) -> Void) {
    dialogs.prompt(prompt, defaultText: defaultText, in: webView, completion: completionHandler)
  }

  @discardableResult
  private func handOffPaymentApp(_ url: URL?) -> Bool {
    guard let url, let scheme = url.scheme, NavigationRule.classify(scheme: scheme) == .paymentApp else { return false }
    ExternalAppHandoff.run(url: url, scheme: scheme, mode: mode.mode, opener: opener, send: onExternalApp)
    return true
  }

  private func makeWebView() -> WKWebView {
    let webView = WKWebView(frame: .zero, configuration: configuration)
    webView.navigationDelegate = self
    webView.uiDelegate = self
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
        self.dialogs.end(webView, .navigation)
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
