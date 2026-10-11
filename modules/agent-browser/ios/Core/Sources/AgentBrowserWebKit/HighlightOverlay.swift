#if canImport(UIKit) && canImport(WebKit)
import UIKit
import WebKit

@MainActor
public enum HighlightOverlay {
  private static let accent = UIColor(red: 0x1B / 255, green: 0x43 / 255, blue: 0x32 / 255, alpha: 1)

  public static func show(rect: CGRect, in webView: WKWebView, durationMs: Int) {
    let scroll = webView.scrollView
    let frame = rect
      .applying(CGAffineTransform(scaleX: scroll.zoomScale, y: scroll.zoomScale))
      .offsetBy(dx: scroll.adjustedContentInset.left, dy: scroll.adjustedContentInset.top)
      .intersection(webView.bounds)
    guard !frame.isEmpty else { return }
    let box = UIView(frame: frame)
    box.isUserInteractionEnabled = false
    box.backgroundColor = accent.withAlphaComponent(0.12)
    box.layer.borderColor = accent.cgColor
    box.layer.borderWidth = 2
    box.layer.cornerRadius = 4
    webView.addSubview(box)
    DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(durationMs)) { [weak box] in
      box?.removeFromSuperview()
    }
  }
}
#endif
