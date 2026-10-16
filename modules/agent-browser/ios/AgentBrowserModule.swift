import ExpoModulesCore

public final class AgentBrowserModule: Module {
  private static let work = DispatchQueue(label: "app.kyaloon.agent-browser", qos: .userInitiated, attributes: .concurrent)

  public func definition() -> ModuleDefinition {
    Name("AgentBrowser")

    Events("onModeChange", "onProcessTerminated")

    OnCreate {
      AgentBrowserController.modeListener = { [weak self] mode in
        self?.sendEvent("onModeChange", ["mode": mode.rawValue])
      }
      AgentBrowserController.processListener = { [weak self] reloaded in
        self?.sendEvent("onProcessTerminated", ["reloaded": reloaded])
      }
    }

    AsyncFunction("configureTask") { (json: String) -> String in Self.withBridge { $0.configureTask(json) } }
      .runOnQueue(Self.work)
    AsyncFunction("loadUrl") { (json: String) -> String in Self.withBridge { $0.loadUrl(json) } }
      .runOnQueue(Self.work)
    AsyncFunction("observe") { (json: String) -> String in Self.withBridge { $0.observe(json) } }
      .runOnQueue(Self.work)
    AsyncFunction("step") { (json: String) -> String in Self.withBridge { $0.step(json) } }
      .runOnQueue(Self.work)
    AsyncFunction("cancel") { (json: String) -> String in Self.withBridge { $0.cancel(json) } }
      .runOnQueue(Self.work)
    AsyncFunction("clearTask") { (json: String) -> String in Self.withBridge { $0.clearTask(json) } }
      .runOnQueue(Self.work)
    AsyncFunction("getMode") { () -> String in Self.withBridge { $0.getMode() } }
      .runOnQueue(Self.work)
    AsyncFunction("timeSignals") { (json: String) -> String in Self.withBridge { $0.timeSignals(json) } }
      .runOnQueue(Self.work)
    AsyncFunction("takeOver") { () -> String in
      DispatchQueue.main.sync { AgentBrowserController.current?.takeOver() }
      return Self.withBridge { $0.getMode() }
    }
    .runOnQueue(Self.work)
    AsyncFunction("resume") { () -> String in
      DispatchQueue.main.sync { AgentBrowserController.current?.resume() }
      return Self.withBridge { $0.getMode() }
    }
    .runOnQueue(Self.work)

    View(AgentBrowserView.self) {
      Prop("dataStoreId") { (view: AgentBrowserView, id: String) in
        view.setDataStoreId(id)
      }
    }
  }

  private static func withBridge(_ body: (BrowserBridge) -> String) -> String {
    let bridge = DispatchQueue.main.sync { AgentBrowserController.current?.bridge }
    guard let bridge else { return BrowserBridge.error(.noView) }
    return body(bridge)
  }
}
