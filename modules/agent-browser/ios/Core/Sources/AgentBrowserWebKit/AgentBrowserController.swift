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
  public static var modeListener: ((BrowserMode) -> Void)?
  public static var processListener: ((Bool) -> Void)?

  private static var controllers: [UUID: AgentBrowserController] = [:]
  private static var attached: AgentBrowserController?

  public let dataStoreId: UUID
  public let mode = ModeState()
  public let driver: WebKitPageDriver
  public let bridge: BrowserBridge
  private let sceneObserver = SceneObserver(activity: AppActivity())
  private let recognizer = TouchPauseRecognizer()
  private weak var container: UIView?

  public static func controller(for dataStoreId: UUID) -> AgentBrowserController {
    if let existing = controllers[dataStoreId] { return existing }
    let created = AgentBrowserController(dataStoreId: dataStoreId)
    controllers[dataStoreId] = created
    return created
  }

  private init(dataStoreId: UUID) {
    self.dataStoreId = dataStoreId
    let driver = WebKitPageDriver(dataStoreId: dataStoreId)
    let settings = RuntimeSettings.standard
    self.driver = driver
    let runner = StepRunner(
      driver: driver,
      runtime: WebKitRuntime(driver: driver),
      mode: mode,
      clock: SystemClock(),
      settings: settings,
      activity: sceneObserver.activity,
      onHighlight: { rect in
        DispatchQueue.main.async {
          HighlightOverlay.show(rect: CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height), in: driver.activeWebView, durationMs: settings.highlightMs)
        }
      }
    )
    bridge = BrowserBridge(runner: runner)
    recognizer.onTouch = { [weak self] in
      guard let self, self.mode.mode == .agent else { return }
      self.mode.set(.user)
    }
    mode.observe { mode in
      DispatchQueue.main.async { AgentBrowserController.modeListener?(mode) }
    }
    driver.onActiveTabChange = { [weak self] webView in self?.show(webView) }
    driver.onProcessTerminated = { reloaded in AgentBrowserController.processListener?(reloaded) }
  }

  public func attach(to container: UIView) {
    if let old = self.container, old !== container { old.removeGestureRecognizer(recognizer) }
    self.container = container
    container.addGestureRecognizer(recognizer)
    sceneObserver.watch(container)
    show(driver.activeWebView)
    AgentBrowserController.attached = self
  }

  public static func modeReply(_ command: (AgentBrowserController) -> BrowserMode) -> String {
    guard let current else { return BrowserBridge.error(.noView) }
    return BrowserBridge.modeReply(command(current))
  }

  public func takeOver() -> BrowserMode {
    mode.set(.user)
    return mode.mode
  }

  public func resume() -> BrowserMode {
    container?.endEditing(true)
    mode.set(.agent)
    return mode.mode
  }

  private func show(_ webView: WKWebView) {
    guard let container else { return }
    webView.removeFromSuperview()
    webView.frame = container.bounds
    webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    container.addSubview(webView)
  }
}
#endif
