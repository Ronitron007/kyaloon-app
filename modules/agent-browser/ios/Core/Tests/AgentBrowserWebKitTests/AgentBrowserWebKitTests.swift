import UIKit
import WebKit
import XCTest
import AgentBrowserLogic
@testable import AgentBrowserWebKit

/// Runs on an iOS simulator through xcodebuild. The driver blocks its caller, so each test
/// calls it from a background queue and waits with an expectation. The wait keeps the
/// main run loop free for WebKit.
final class AgentBrowserWebKitTests: XCTestCase {
  private func background<T>(_ body: @escaping () -> T) -> T {
    let done = expectation(description: "background call")
    var value: T?
    DispatchQueue.global(qos: .userInitiated).async {
      value = body()
      done.fulfill()
    }
    wait(for: [done], timeout: 20)
    return value!
  }

  /// Loads `html` as the response of a GET request for `base`. `loadHTMLString` adds no
  /// back-forward item, so the helper uses `loadSimulatedRequest`, which acts as a real page load.
  private func loadHTML(_ driver: WebKitPageDriver, _ html: String, base: String) {
    let loaded = expectation(description: "html loaded")
    let webView = driver.activeWebView
    webView.loadSimulatedRequest(URLRequest(url: URL(string: base)!), responseHTML: html)
    let started = Date()
    func poll() {
      if !webView.isLoading, webView.url?.absoluteString == base { loaded.fulfill(); return }
      if Date().timeIntervalSince(started) > 10 { return }
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(50)) { poll() }
    }
    poll()
    wait(for: [loaded], timeout: 15)
  }

  /// Moves the page to `path` with `history.pushState`, as a single-page site does, and waits for the URL.
  private func pushState(_ driver: WebKitPageDriver, _ path: String) {
    let moved = expectation(description: "pushState \(path)")
    let webView = driver.activeWebView
    webView.evaluateJavaScript("history.pushState({}, '', '\(path)'); location.pathname") { _, _ in }
    let started = Date()
    func poll() {
      if webView.url?.path == path { moved.fulfill(); return }
      if Date().timeIntervalSince(started) > 5 { return }
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(50)) { poll() }
    }
    poll()
    wait(for: [moved], timeout: 8)
  }

  func testPageFactsComeFromTheActiveTab() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTML(driver, "<title>Whey | Blinkit</title><p>hi</p>", base: "https://blinkit.com/prn/whey")
    let facts = background { driver.currentPage() }
    XCTAssertEqual(facts.url?.host, "blinkit.com")
    XCTAssertEqual(facts.title, "Whey | Blinkit")
    XCTAssertEqual(facts.tabIndex, 0)
    XCTAssertEqual(facts.tabCount, 1)
  }

  func testGoBackWithNoHistoryIsNoHistory() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    XCTAssertNil(background { driver.backURL() })
    XCTAssertEqual(background { driver.goBack(deadlineMs: 2_000) }, .noHistory)
  }

  func testGoBackAfterTwoPagesFinishes() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTML(driver, "<title>one</title>", base: "https://blinkit.com/one")
    loadHTML(driver, "<title>two</title>", base: "https://blinkit.com/two")
    XCTAssertEqual(background { driver.backURL() }?.path, "/one")
    XCTAssertEqual(background { driver.goBack(deadlineMs: 10_000) }, .finished)
    XCTAssertEqual(background { driver.currentPage() }.title, "one")
  }

  func testACallOnTheMainThreadFailsAtOnce() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let started = Date()
    XCTAssertEqual(driver.load(URL(string: "https://blinkit.com/")!, deadlineMs: 10_000), .failed)
    XCTAssertLessThan(Date().timeIntervalSince(started), 1)
  }

  func testALoadThatCannotFinishReturnsByTheDeadline() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let started = Date()
    let outcome = background { driver.load(URL(string: "https://10.255.255.1/")!, deadlineMs: 1_500) }
    XCTAssertTrue([LoadOutcome.timedOut, .failed].contains(outcome))
    XCTAssertLessThan(Date().timeIntervalSince(started), 5)
  }

  func testSwitchToAMissingTabIsRefused() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    XCTAssertFalse(background { driver.switchTab(to: 1) })
    XCTAssertTrue(background { driver.switchTab(to: 0) })
  }

  func testTheFirstTouchSwitchesToUserModeAndNeverBlocks() {
    let controller = AgentBrowserController.controller(for: UUID())
    let container = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 600))
    controller.attach(to: container)
    let recognizer = container.gestureRecognizers?.compactMap { $0 as? TouchPauseRecognizer }.first
    XCTAssertNotNil(recognizer)
    XCTAssertEqual(recognizer?.cancelsTouchesInView, false)
    // UIKit ignores a state change outside a real touch event, so the state stays `.possible`
    // here. The test checks the settings that let every touch through to the page instead.
    XCTAssertEqual(recognizer?.delaysTouchesBegan, false)
    XCTAssertEqual(recognizer?.delaysTouchesEnded, false)
    if let recognizer {
      XCTAssertEqual(recognizer.delegate?.gestureRecognizer?(recognizer, shouldRecognizeSimultaneouslyWith: UIPanGestureRecognizer()), true)
    }
    recognizer?.touchesBegan([], with: UIEvent())
    XCTAssertEqual(controller.mode.mode, .user)
    XCTAssertNotEqual(recognizer?.state, .began)
    XCTAssertNotEqual(recognizer?.state, .ended)
    controller.resume()
    XCTAssertEqual(controller.mode.mode, .agent)
  }

  func testOneControllerForEachDataStoreAndAttachMovesTheBrowser() {
    let id = UUID()
    let controller = AgentBrowserController.controller(for: id)
    XCTAssertTrue(controller === AgentBrowserController.controller(for: id))
    let first = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 600))
    let second = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 600))
    controller.attach(to: first)
    controller.attach(to: second)
    XCTAssertTrue(controller.driver.activeWebView.superview === second)
    XCTAssertTrue(AgentBrowserController.current === controller)
  }

  func testTheBridgeAnswersThroughTheRealDriver() {
    let controller = AgentBrowserController.controller(for: UUID())
    let reply = background { controller.bridge.getMode() }
    XCTAssertEqual(reply, #"{"ok":true,"value":"agent"}"#)
  }

  // Process death. The tests call the public delegate method directly, the same call that
  // WebKit makes. `shop.example` never resolves, so a reload sends no request to a real merchant.

  func testATerminatedProductPageIsReloaded() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTML(driver, "<title>Whey</title>", base: "https://shop.example/p/whey")
    var reloaded: Bool?
    driver.onProcessTerminated = { reloaded = $0 }
    driver.webViewWebContentProcessDidTerminate(driver.activeWebView)
    XCTAssertEqual(reloaded, true)
  }

  func testATerminatedCheckoutPageIsNotReloaded() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTML(driver, "<title>Checkout</title>", base: "https://shop.example/checkout")
    var reloaded: Bool?
    driver.onProcessTerminated = { reloaded = $0 }
    driver.webViewWebContentProcessDidTerminate(driver.activeWebView)
    XCTAssertEqual(reloaded, false)
    XCTAssertTrue(background { driver.currentPage() }.terminated)
  }

  func testATerminationEndsAPendingNavigation() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    // Terminate as soon as the navigation is pending, before the network can fail it.
    func terminateWhenPending() {
      if driver.pendingNavigationCount > 0 {
        driver.webViewWebContentProcessDidTerminate(driver.activeWebView)
      } else {
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(5)) { terminateWhenPending() }
      }
    }
    DispatchQueue.main.async { terminateWhenPending() }
    let started = Date()
    let outcome = background { driver.load(URL(string: "https://10.255.255.1/")!, deadlineMs: 8_000) }
    XCTAssertEqual(outcome, .processTerminated)
    XCTAssertLessThan(Date().timeIntervalSince(started), 5)
  }

  // Final review fixes.

  func testATerminatedTabThatMovedToCheckoutIsNotReloaded() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTML(driver, "<title>Whey</title>", base: "https://shop.example/p/whey")
    pushState(driver, "/checkout")
    var reloaded: Bool?
    driver.onProcessTerminated = { reloaded = $0 }
    driver.webViewWebContentProcessDidTerminate(driver.activeWebView)
    XCTAssertEqual(reloaded, false)
  }

  func testGoBackToAPushStateEntryFinishes() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTML(driver, "<title>one</title>", base: "https://blinkit.com/one")
    pushState(driver, "/two")
    XCTAssertEqual(background { driver.backURL() }?.path, "/one")
    let started = Date()
    XCTAssertEqual(background { driver.goBack(deadlineMs: 5_000) }, .finished)
    XCTAssertLessThan(Date().timeIntervalSince(started), 2.5)
    XCTAssertEqual(background { driver.currentPage() }.url?.path, "/one")
  }
}
