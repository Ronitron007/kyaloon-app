#if canImport(UIKit) && canImport(WebKit)
import UIKit
import WebKit
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

public final class AgentBrowserController {
  public static var current: AgentBrowserController? {
    guard let attached, attached.container?.window != nil else { return nil }
    return attached
  }
  public static var modeListener: ((ModeStamp) -> Void)?
  public static var processListener: ((Bool) -> Void)?
  public static var externalAppListener: ((ExternalAppEvent) -> Void)?
  public static var navBlockedListener: ((NavBlockReason) -> Void)?

  private static var controllers: [UUID: AgentBrowserController] = [:]
  private static var attached: AgentBrowserController?

  public let dataStoreId: UUID
  public let mode = ModeState()
  public let driver: WebKitPageDriver
  public let bridge: BrowserBridge
  public let presence: Presence
  let sceneObserver = SceneObserver(activity: AppActivity())
  private let clock: MonotonicClock
  private let recognizer = TouchPauseRecognizer()
  private let windowProbe = WindowProbe()
  private weak var container: UIView?
  private var keyboardTokens: [NSObjectProtocol] = []

  public static func controller(for dataStoreId: UUID) -> AgentBrowserController {
    if let existing = controllers[dataStoreId] { return existing }
    let created = AgentBrowserController(dataStoreId: dataStoreId)
    controllers[dataStoreId] = created
    return created
  }

  init(dataStoreId: UUID, clock: MonotonicClock = SystemClock()) {
    self.dataStoreId = dataStoreId
    self.clock = clock
    presence = Presence(nowMs: clock.nowMs())
    let driver = WebKitPageDriver(dataStoreId: dataStoreId, mode: mode, opener: SystemAppOpener()) { event in
      DispatchQueue.main.async { AgentBrowserController.externalAppListener?(event) }
    }
    let settings = RuntimeSettings.standard
    self.driver = driver
    let runtime = WebKitRuntime(driver: driver)
    let runner = StepRunner(
      driver: driver,
      runtime: runtime,
      mode: mode,
      clock: clock,
      settings: settings,
      activity: sceneObserver.activity,
      location: CoreLocationProvider(),
      dialogs: driver.dialogs,
      tabs: driver,
      scripts: runtime,
      onHighlight: { rect in
        DispatchQueue.main.async {
          HighlightOverlay.show(rect: CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height), in: driver.activeWebView, durationMs: settings.highlightMs)
        }
      }
    )
    bridge = BrowserBridge(runner: runner)
    driver.decidePopup = { [weak runner] url in runner?.popupDecision(for: url) ?? .block(.hostOutsideScope) }
    driver.onNavBlocked = { reason in
      DispatchQueue.main.async { AgentBrowserController.navBlockedListener?(reason) }
    }
    driver.dialogs.present = { [weak self] alert in self?.present(alert) ?? false }
    windowProbe.onWindow = { [weak self] in self?.driver.dialogs.syncAlerts() }
    recognizer.onTouch = { [weak self] in
      guard let self else { return }
      self.stampPresence()
      guard self.mode.mode == .agent else { return }
      self.mode.set(.user)
    }
    sceneObserver.onActivate = { [weak self] in self?.stampPresence() }
    mode.observe { [weak self] stamp in
      self?.stampPresence()
      DispatchQueue.main.async { AgentBrowserController.modeListener?(stamp) }
    }
    keyboardTokens = [(UIResponder.keyboardWillShowNotification, true), (UIResponder.keyboardWillHideNotification, false)].map { name, up in
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { [weak self] _ in
        self?.presence.set(keyboard: up)
      }
    }
    driver.onActiveTabChange = { [weak self] webView in self?.show(webView) }
    driver.onProcessTerminated = { reloaded in AgentBrowserController.processListener?(reloaded) }
  }

  deinit {
    keyboardTokens.forEach { NotificationCenter.default.removeObserver($0) }
  }

  public func attach(to container: UIView) {
    if let old = self.container, old !== container { old.removeGestureRecognizer(recognizer) }
    self.container = container
    container.addGestureRecognizer(recognizer)
    container.addSubview(windowProbe)
    sceneObserver.watch(container)
    show(driver.activeWebView)
    AgentBrowserController.attached = self
    driver.dialogs.syncAlerts()
  }

  public static func modeReply(_ command: (AgentBrowserController) -> ModeStamp) -> String {
    guard let current else { return BrowserBridge.error(.noView) }
    return BrowserBridge.modeReply(command(current))
  }

  public static func resumeReply(_ json: String?) -> String {
    guard let json else { return modeReply { $0.resume() } }
    guard let request = try? ContractCoding.decode(ResumeRequest.self, from: json) else { return BrowserBridge.error(.invalidCall) }
    return modeReply { $0.resume(quietMs: request.quietMs) }
  }

  public func takeOver() -> ModeStamp {
    mode.set(.user)
  }

  public func resume(quietMs: Int? = nil) -> ModeStamp {
    if let quietMs, !presence.quiet(minIdleMs: quietMs, nowMs: clock.nowMs(), active: sceneObserver.activity.isActive) {
      return mode.stamp
    }
    container?.endEditing(true)
    return mode.set(.agent)
  }

  public func readChore() -> String {
    let now = onMain(presenceNow)
    return bridge.readChore(now)
  }

  private func presenceNow() -> ChorePresence {
    ChorePresence(
      idleMs: presence.idleMs(nowMs: clock.nowMs()),
      active: sceneObserver.activity.isActive,
      keyboard: presence.keyboard,
      loading: driver.activeWebView.isLoading
    )
  }

  private func stampPresence() {
    presence.stamp(nowMs: clock.nowMs())
  }

  private func present(_ alert: UIAlertController) -> Bool {
    guard var top = container?.window?.rootViewController else { return false }
    while let next = top.presentedViewController { top = next }
    guard !top.isBeingDismissed, top.viewIfLoaded?.window != nil else {
      top.transitionCoordinator?.animate(alongsideTransition: nil) { [weak self] _ in self?.driver.dialogs.syncAlerts() }
      return false
    }
    top.present(alert, animated: true)
    return true
  }

  private func show(_ webView: WKWebView) {
    guard let container else { return }
    webView.removeFromSuperview()
    webView.frame = container.bounds
    webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    container.addSubview(webView)
  }
}

private struct ResumeRequest: Decodable {
  let quietMs: Int
}

private final class WindowProbe: UIView {
  var onWindow: (() -> Void)?

  init() {
    super.init(frame: .zero)
    isHidden = true
    isUserInteractionEnabled = false
  }

  required init?(coder: NSCoder) {
    nil
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil { onWindow?() }
  }
}
#endif
