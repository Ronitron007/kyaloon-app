import ExpoModulesCore

/// The Expo adapter of the agent browser (spec section 3). Every method takes one JSON
/// string and returns one JSON envelope. The work runs on a background queue, because the
/// step runner blocks while it waits for WebKit on the main thread.
public final class AgentBrowserModule: Module {
  private static let work = DispatchQueue(label: "app.kyaloon.agent-browser", qos: .userInitiated, attributes: .concurrent)

  public func definition() -> ModuleDefinition {
    Name("AgentBrowser")

    Events("onModeChange", "onProcessTerminated")

    OnCreate {
      AgentBrowserController.modeListener = { [weak self] mode in
        self?.sendEvent("onModeChange", ["mode": mode.rawValue])
      }
      // Node 21 and node 22 use this event: after `reloaded: false` the tab stays as it is,
      // and the user or the agent decides the next action (owner decision, 2026-10-05).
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
