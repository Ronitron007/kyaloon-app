#if canImport(UIKit)
import UIKit
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

public final class SystemAppOpener: ExternalAppOpener {
  public init() {}

  public func open(_ url: URL, completion: @escaping (Bool) -> Void) {
    let start = { UIApplication.shared.open(url, options: [:], completionHandler: completion) }
    if Thread.isMainThread {
      start()
    } else {
      DispatchQueue.main.async(execute: start)
    }
  }
}
#endif
