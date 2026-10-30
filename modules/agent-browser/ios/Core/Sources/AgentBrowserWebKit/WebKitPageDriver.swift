#if canImport(UIKit) && canImport(WebKit)
import UIKit
import WebKit
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

public final class WebKitPageDriver: NSObject, PageDriver, TabPort, WKNavigationDelegate, WKUIDelegate {
  private struct Tab {
    let webView: WKWebView
    let popup: Popup?
  }

  private struct Popup {
    weak var opener: WKWebView?
  }

  private let configuration: WKWebViewConfiguration
  private let mode: ModeState
  private let opener: ExternalAppOpener
  private let onExternalApp: (ExternalAppEvent) -> Void
  let dialogs: DialogRouter
  private var tabs: [Tab] = []
  private var active = 0
  private var pending: [ObjectIdentifier: (webView: ObjectIdentifier, finish: (LoadOutcome) -> Void)] = [:]
  private var mainFrameMethod: [ObjectIdentifier: String] = [:]
  private var lastCommittedGet: [ObjectIdentifier: URL] = [:]
  private var terminated: Set<ObjectIdentifier> = []
  private let documentLock = NSLock()
  private var activeDocument = 0
  private var commitWatchers: [UUID: () -> Void] = [:]
  private var checkoutGuard = CheckoutGuard()

  public var onActiveTabChange: ((WKWebView) -> Void)?
  public var onProcessTerminated: ((Bool) -> Void)?
  public var onNavBlocked: ((NavBlockReason) -> Void)?
  public var decidePopup: (URL?) -> PopupDecision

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
    configuration.preferences.javaScriptCanOpenWindowsAutomatically = true
    self.configuration = configuration
    decidePopup = { url in PopupGate.check(url: url, scope: nil, mode: mode.mode) }
    super.init()
    tabs = [Tab(webView: makeWebView(configuration), popup: nil)]
    dialogs.activate(tabs[0].webView)
  }

  public var activeWebView: WKWebView { tabs[active].webView }

  public func currentPage() -> PageFacts {
    onMain {
      let webView = self.tabs[self.active].webView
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
    documentLock.withLock { activeDocument }
  }

  public func backURL() -> URL? {
    onMain { self.tabs[self.active].webView.backForwardList.backItem?.url }
  }

  public func goBack(deadlineMs: Int) -> LoadOutcome {
    guard let target = backURL() else { return .noHistory }
    return navigate(deadlineMs: deadlineMs, settlesAt: target) { webView in webView.goBack() }
  }

  public func forwardURL() -> URL? {
    onMain { self.tabs[self.active].webView.backForwardList.forwardItem?.url }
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
      self.setActive(index)
      return true
    }
  }

  public func lastCommittedGetURL() -> URL? {
    onMain { self.lastCommittedGet[ObjectIdentifier(self.tabs[self.active].webView)] }
  }

  public func recoverActiveTab(at url: URL?) -> RebuildOutcome {
    onMain {
      if self.tabs[self.active].popup != nil, self.tabs.count > 1 {
        self.close(at: self.active)
        return .closed
      }
      guard let url else { return .refused }
      self.discard(self.tabs[self.active].webView)
      let fresh = self.makeWebView(self.configuration)
      self.tabs[self.active] = Tab(webView: fresh, popup: nil)
      self.setActive(self.active)
      return fresh.load(URLRequest(url: url)) == nil ? .refused : .rebuilt
    }
  }

  public func beginCheckoutGuard() {
    onMain { self.checkoutGuard.begin() }
  }

  public func endCheckoutGuard() -> Bool {
    onMain { self.checkoutGuard.end() }
  }

  public func openTab(_ url: URL, deadlineMs: Int) -> TabOpen {
    let opened = onMain { () -> Bool in
      guard self.tabs.count < TabRule.maxTabs else { return false }
      self.tabs.append(Tab(webView: self.makeWebView(self.configuration), popup: nil))
      self.setActive(self.tabs.count - 1)
      return true
    }
    return opened ? .opened(load(url, deadlineMs: deadlineMs)) : .atLimit
  }

  public func closeTab(at index: Int) -> TabClose {
    onMain {
      guard self.tabs.indices.contains(index) else { return .missing }
      guard self.tabs.count > 1 else { return .lastTab }
      self.close(at: index)
      return .closed
    }
  }

  public func listTabs() -> [TabFacts] {
    onMain {
      self.tabs.enumerated().map { index, tab in
        TabFacts(index: index, url: tab.webView.url, title: tab.webView.title ?? "", active: index == self.active)
      }
    }
  }

  func addUserScript(_ script: WKUserScript) {
    configuration.userContentController.addUserScript(script)
  }

  func addMessageHandler(_ handler: WKScriptMessageHandler, name: String, in world: WKContentWorld) {
    configuration.userContentController.removeScriptMessageHandler(forName: name, contentWorld: world)
    configuration.userContentController.add(handler, contentWorld: world, name: name)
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
    guard webView === tabs[active].webView else { return }
    let watchers = documentLock.withLock { () -> [() -> Void] in
      activeDocument += 1
      return Array(commitWatchers.values)
    }
    watchers.forEach { $0() }
  }

  public func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    let id = ObjectIdentifier(webView)
    dialogs.end(webView)
    terminated.insert(id)
    for (key, entry) in pending where entry.webView == id {
      pending.removeValue(forKey: key)
      entry.finish(.processTerminated)
    }
    if let index = position(of: webView), tabs[index].popup != nil, tabs.count > 1 {
      close(at: index)
      onProcessTerminated?(false)
      return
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
      if webView === tabs[active].webView, !checkoutGuard.admits(navigationAction.request.url, mode: mode.mode) {
        onNavBlocked?(.checkoutRoute)
        return .cancel
      }
      mainFrameMethod[ObjectIdentifier(webView)] = navigationAction.request.httpMethod ?? "GET"
      dialogs.end(webView)
    }
    return .allow
  }

  public func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    let url = navigationAction.request.url
    switch TabRule.admit(decidePopup(url), tabCount: tabs.count) {
    case .paymentApp:
      handOffPaymentApp(url)
      return nil
    case .block(let reason):
      onNavBlocked?(reason)
      return nil
    case .open:
      guard checkoutGuard.admits(url, mode: mode.mode) else {
        onNavBlocked?(.checkoutRoute)
        return nil
      }
    }
    let popup = makeWebView(configuration)
    tabs.append(Tab(webView: popup, popup: Popup(opener: webView)))
    setActive(tabs.count - 1)
    return popup
  }

  public func webViewDidClose(_ webView: WKWebView) {
    guard tabs.count > 1, let index = position(of: webView) else { return }
    close(at: index)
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

  private func makeWebView(_ configuration: WKWebViewConfiguration) -> WKWebView {
    let webView = WKWebView(frame: .zero, configuration: configuration)
    webView.navigationDelegate = self
    webView.uiDelegate = self
    #if DEBUG
    webView.isInspectable = true
    #endif
    return webView
  }

  private func position(of webView: WKWebView) -> Int? {
    tabs.firstIndex { $0.webView === webView }
  }

  private func setActive(_ index: Int) {
    active = index
    raiseDocument()
    let webView = tabs[index].webView
    dialogs.activate(webView)
    onActiveTabChange?(webView)
  }

  private func close(at index: Int) {
    let closing = tabs[index]
    let opener = closing.popup?.opener.flatMap { position(of: $0) }
    let next = TabRule.activeAfterClose(closing: index, active: active, opener: opener)
    let wasActive = index == active
    discard(closing.webView)
    tabs.remove(at: index)
    if wasActive {
      setActive(next)
    } else {
      active = next
      raiseDocument()
    }
  }

  private func discard(_ webView: WKWebView) {
    let id = ObjectIdentifier(webView)
    dialogs.end(webView)
    webView.navigationDelegate = nil
    webView.uiDelegate = nil
    webView.stopLoading()
    webView.removeFromSuperview()
    for (key, entry) in pending where entry.webView == id {
      pending.removeValue(forKey: key)
      entry.finish(.failed)
    }
    mainFrameMethod[id] = nil
    lastCommittedGet[id] = nil
    terminated.remove(id)
  }

  private func raiseDocument() {
    documentLock.withLock { activeDocument += 1 }
  }

  private func navigate(deadlineMs: Int, settlesAt target: URL? = nil, start: @escaping (WKWebView) -> WKNavigation?) -> LoadOutcome {
    guard !Thread.isMainThread else { return .failed }
    let watch = SettleWatch()
    let outcome: DeadlineOutcome<LoadOutcome> = Deadline.wait(milliseconds: deadlineMs) { finish in
      DispatchQueue.main.async {
        let webView = self.tabs[self.active].webView
        self.dialogs.end(webView)
        watch.dialog = self.dialogs.watch { finish(.timedOut) }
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
    DispatchQueue.main.async {
      watch.observations.forEach { $0.invalidate() }
      watch.dialog.map(self.dialogs.unwatch)
    }
    if case .value(let value) = outcome { return value }
    return .timedOut
  }

  private func resolve(_ navigation: WKNavigation?, _ outcome: LoadOutcome) {
    guard let navigation else { return }
    pending.removeValue(forKey: ObjectIdentifier(navigation))?.finish(outcome)
  }
}

private final class SettleWatch {
  var observations: [NSKeyValueObservation] = []
  var dialog: UUID?
}
#endif
