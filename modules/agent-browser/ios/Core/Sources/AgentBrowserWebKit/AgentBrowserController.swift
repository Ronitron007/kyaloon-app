#if canImport(UIKit) && canImport(WebKit)
import UIKit
import WebKit
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

/// One browser for one data store ID: the driver, the step runner, the bridge and the mode.
/// Create and attach it on the main thread. The bridge methods run on a background queue.
public final class AgentBrowserController {
  /// The controller of the mounted browser view. The Expo module reads it.
  public static var current: AgentBrowserController?
  /// Called with each mode change of any controller. The Expo module sends it as an event.
  public static var modeListener: ((BrowserMode) -> Void)?
  /// Called on the main thread after a web content process dies. The Bool says if the page was reloaded.
  public static var processListener: ((Bool) -> Void)?

  private static var controllers: [UUID: AgentBrowserController] = [:]

  public let dataStoreId: UUID
  public let mode = ModeState()
  public let driver: WebKitPageDriver
  public let bridge: BrowserBridge
  private let sceneObserver = SceneObserver(activity: AppActivity())
  private let recognizer = TouchPauseRecognizer()
  private weak var container: UIView?

  /// One controller for each data store ID, so a remount reuses the same browser and logins.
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
        DispatchQueue.main.async { Self.showHighlight(rect, on: driver.activeWebView, durationMs: settings.highlightMs) }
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

  /// Shows the active tab in `container` and starts to watch for the first user touch.
  /// A second attach moves the browser to the new container.
  public func attach(to container: UIView) {
    if let old = self.container, old !== container { old.removeGestureRecognizer(recognizer) }
    self.container = container
    container.addGestureRecognizer(recognizer)
    sceneObserver.watch(container)
    show(driver.activeWebView)
    AgentBrowserController.current = self
  }

  /// Resume: the user gives control back to the agent (node 22 draws the button).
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

  @MainActor
  private static func showHighlight(_ rect: PageRect, on webView: WKWebView, durationMs: Int) {
    HighlightOverlay.show(rect: CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height), in: webView, durationMs: durationMs)
  }
}
#endif
