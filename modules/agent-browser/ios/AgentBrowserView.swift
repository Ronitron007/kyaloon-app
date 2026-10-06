import ExpoModulesCore

/// The React Native view that hosts the browser. The `dataStoreId` prop picks the
/// per-user data store (spec section 6.1). The first valid ID attaches the browser.
public final class AgentBrowserView: ExpoView {
  private var attachedId: UUID?

  func setDataStoreId(_ id: String) {
    guard let uuid = UUID(uuidString: id), uuid != attachedId else { return }
    attachedId = uuid
    AgentBrowserController.controller(for: uuid).attach(to: self)
  }
}
