import ExpoModulesCore

public final class AgentBrowserView: ExpoView {
  private var attachedId: UUID?

  func setDataStoreId(_ id: String) {
    guard let uuid = UUID(uuidString: id), uuid != attachedId else { return }
    attachedId = uuid
    AgentBrowserController.controller(for: uuid).attach(to: self)
  }
}
