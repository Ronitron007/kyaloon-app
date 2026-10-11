import UIKit
import WebKit
import XCTest
import AgentBrowserLogic
@testable import AgentBrowserWebKit

final class SceneAndHighlightTests: XCTestCase {
  private static let mobilePage = "<meta name=viewport content='width=device-width,initial-scale=1'><body style='margin:0'><button>Add to cart</button>"
  private static let desktopPage = "<body style='margin:0'><div style='width:980px;height:2000px'></div>"

  @MainActor
  func testHighlightBoxCoversTheRectAndAddsTheContentInset() {
    let webView = loadedWebView(width: 390, inset: UIEdgeInsets(top: 40, left: 10, bottom: 0, right: 0), html: Self.mobilePage)
    XCTAssertEqual(webView.scrollView.zoomScale, 1)
    let boxes = show(CGRect(x: 30, y: 50, width: 100, height: 40), in: webView, durationMs: 5_000)
    XCTAssertEqual(boxes.map { rounded($0.frame) }, [CGRect(x: 40, y: 90, width: 100, height: 40)])
    guard let box = boxes.first else { return }
    XCTAssertTrue(webView.subviews.last === box, "the box is not above the page")
    let hit = webView.hitTest(CGPoint(x: box.frame.midX, y: box.frame.midY), with: nil)
    XCTAssertTrue(hit?.isDescendant(of: webView.scrollView) == true, "a touch on the box does not reach the page, it hits \(String(describing: hit))")
  }

  @MainActor
  func testHighlightBoxWritesNothingIntoThePage() {
    let webView = loadedWebView(width: 390, html: Self.mobilePage)
    let watch = "window.domWrites = 0; new MutationObserver(records => { window.domWrites += records.length }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true }); 'watching'"
    XCTAssertEqual(evaluate(watch, in: .page, on: webView), "watching")
    let boxes = show(CGRect(x: 30, y: 50, width: 100, height: 40), in: webView, durationMs: 200)
    XCTAssertEqual(boxes.count, 1)
    waitUntil("the box goes away") { boxes.allSatisfy { $0.superview == nil } }
    XCTAssertEqual(evaluate("String(window.domWrites)", in: .page, on: webView), "0")
  }

  @MainActor
  func testHighlightBoxScalesWithThePageZoom() {
    let webView = loadedWebView(width: 392, html: Self.desktopPage)
    waitUntil("the desktop page zooms out to fit the width") { webView.scrollView.zoomScale < 1 }
    XCTAssertEqual(webView.scrollView.zoomScale, 0.4, accuracy: 0.001)
    let boxes = show(CGRect(x: 300, y: 200, width: 200, height: 100), in: webView, durationMs: 5_000)
    XCTAssertEqual(boxes.map { rounded($0.frame) }, [CGRect(x: 120, y: 80, width: 80, height: 40)])
  }

  @MainActor
  func testHighlightBoxGoesAwayAfterTheDuration() {
    let webView = loadedWebView(width: 390, html: Self.mobilePage)
    let started = DispatchTime.now()
    let boxes = show(CGRect(x: 30, y: 50, width: 100, height: 40), in: webView, durationMs: 500)
    XCTAssertEqual(boxes.count, 1)
    guard let box = boxes.first else { return }
    var goneAfterMs = 0
    waitUntil("the box goes away", timeout: 3) {
      goneAfterMs = Int((DispatchTime.now().uptimeNanoseconds - started.uptimeNanoseconds) / 1_000_000)
      return box.superview == nil
    }
    XCTAssertGreaterThanOrEqual(goneAfterMs, 500)
    XCTAssertLessThan(goneAfterMs, 2_500)
  }

  @MainActor
  func testHighlightBoxStaysInsideTheWebView() {
    let webView = loadedWebView(width: 390, html: Self.mobilePage)
    let clipped = show(CGRect(x: 30, y: 580, width: 100, height: 40), in: webView, durationMs: 5_000)
    XCTAssertEqual(clipped.map { rounded($0.frame) }, [CGRect(x: 30, y: 580, width: 100, height: 20)])
    let outside = show(CGRect(x: 30, y: 700, width: 100, height: 40), in: webView, durationMs: 5_000)
    XCTAssertEqual(outside.map(\.frame), [])
  }

  private func loadedWebView(width: CGFloat, inset: UIEdgeInsets = .zero, html: String) -> WKWebView {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let webView = driver.activeWebView
    webView.frame = CGRect(x: 0, y: 0, width: width, height: 600)
    webView.scrollView.contentInset = inset
    loadHTMLWithHistory(driver, html, base: "https://shop.example/p/whey")
    return webView
  }

  @MainActor
  private func show(_ rect: CGRect, in webView: WKWebView, durationMs: Int) -> [UIView] {
    let before = webView.subviews
    HighlightOverlay.show(rect: rect, in: webView, durationMs: durationMs)
    return webView.subviews.filter { view in !before.contains { $0 === view } }
  }

  private func rounded(_ rect: CGRect) -> CGRect {
    CGRect(x: rect.minX.rounded(), y: rect.minY.rounded(), width: rect.width.rounded(), height: rect.height.rounded())
  }
}
