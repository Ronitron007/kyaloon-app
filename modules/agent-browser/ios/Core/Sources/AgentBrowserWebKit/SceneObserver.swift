#if canImport(UIKit)
import UIKit
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

public final class SceneObserver {
  public let activity: AppActivity
  public var onActivate: (() -> Void)?
  private var ownScene: () -> AnyObject? = { nil }
  private var tokens: [NSObjectProtocol] = []

  public init(activity: AppActivity) {
    self.activity = activity
    let transitions: [(Notification.Name, Bool)] = [
      (UIScene.willDeactivateNotification, false),
      (UIScene.didEnterBackgroundNotification, false),
      (UIScene.didActivateNotification, true),
    ]
    tokens = transitions.map { name, active in
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { [weak self] notification in
        self?.apply(notification, active: active)
      }
    }
  }

  deinit {
    tokens.forEach { NotificationCenter.default.removeObserver($0) }
  }

  public func watch(_ view: UIView) {
    watch { [weak view] in view?.window?.windowScene }
  }

  func watch(scene: @escaping () -> AnyObject?) {
    ownScene = scene
  }

  private func apply(_ notification: Notification, active: Bool) {
    guard let scene = ownScene(), let object = notification.object as AnyObject?, object === scene else { return }
    activity.set(active: active)
    if active { onActivate?() }
  }
}
#endif
