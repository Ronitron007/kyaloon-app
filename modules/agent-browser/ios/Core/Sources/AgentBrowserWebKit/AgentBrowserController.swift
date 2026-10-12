#if canImport(UIKit) && canImport(WebKit)
import UIKit
import WebKit
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

public final class AgentBrowserController {
  public static var current: AgentBrowserController?
  public static var modeListener: ((BrowserMode) -> Void)?
  public static var processListener: ((Bool) -> Void)?

  private static var controllers: [UUID: AgentBrowserController] = [:]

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
    AgentBrowserController.current = self
  }

  public func resume() {
    mode.set(.agent)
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
