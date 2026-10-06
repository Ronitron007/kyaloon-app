#if canImport(UIKit)
import UIKit
import UIKit.UIGestureRecognizerSubclass

public final class TouchPauseRecognizer: UIGestureRecognizer, UIGestureRecognizerDelegate {
  public var onTouch: (() -> Void)?

  public init() {
    super.init(target: nil, action: nil)
    cancelsTouchesInView = false
    delaysTouchesBegan = false
    delaysTouchesEnded = false
    delegate = self
  }

  public override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    onTouch?()
    state = .failed
  }

  public func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
    true
  }
}
#endif
