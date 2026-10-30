import ExpoModulesCore

public final class AgentBrowserModule: Module {
  private static let work = DispatchQueue(label: "app.kyaloon.agent-browser", qos: .userInitiated, attributes: .concurrent)

  public func definition() -> ModuleDefinition {
    Name("AgentBrowser")

    Events("onModeChange", "onProcessTerminated", "onExternalApp", "onNavBlocked")

    OnCreate {
      AgentBrowserController.modeListener = { [weak self] stamp in
        self?.sendEvent("onModeChange", ["mode": stamp.mode.rawValue, "gen": stamp.gen])
      }
      AgentBrowserController.processListener = { [weak self] reloaded in
        self?.sendEvent("onProcessTerminated", ["reloaded": reloaded])
      }
      AgentBrowserController.externalAppListener = { [weak self] event in
        self?.sendEvent("onExternalApp", ["scheme": event.scheme, "mode": event.mode.rawValue, "outcome": event.outcome.rawValue])
      }
      AgentBrowserController.navBlockedListener = { [weak self] reason in
        self?.sendEvent("onNavBlocked", ["reason": reason.rawValue])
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
    AsyncFunction("takeOver") { () -> String in DispatchQueue.main.sync { AgentBrowserController.modeReply { $0.takeOver() } } }
      .runOnQueue(Self.work)
    AsyncFunction("resume") { (json: String?) -> String in DispatchQueue.main.sync { AgentBrowserController.resumeReply(json) } }
      .runOnQueue(Self.work)
    AsyncFunction("readChore") { () -> String in
      guard let controller = DispatchQueue.main.sync(execute: { AgentBrowserController.current }) else { return BrowserBridge.error(.noView) }
      return controller.readChore()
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
