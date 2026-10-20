import UIKit
import WebKit
import XCTest
import AgentBrowserLogic
@testable import AgentBrowserWebKit

final class AgentBrowserWebKitTests: XCTestCase {
  func testPageFactsComeFromTheActiveTab() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTMLWithHistory(driver, "<title>Whey | Blinkit</title><p>hi</p>", base: "https://blinkit.com/prn/whey")
    let facts = offMainThread { driver.currentPage() }
    XCTAssertEqual(facts.url?.host, "blinkit.com")
    XCTAssertEqual(facts.title, "Whey | Blinkit")
    XCTAssertEqual(facts.tabIndex, 0)
    XCTAssertEqual(facts.tabCount, 1)
  }

  func testTheUserAgentIsTheMobileSafariUserAgentOfTheDevicePlusTheAgentToken() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTMLWithHistory(driver, "<title>ua</title>", base: "https://blinkit.com/ua")
    let agent = evaluate("navigator.userAgent", in: .page, on: driver.activeWebView)
    let os = ProcessInfo.processInfo.operatingSystemVersion
    let shape = #"^Mozilla/5\.0 \(iPhone; CPU iPhone OS \d+(_\d+)* like Mac OS X\) AppleWebKit/605\.1\.15 \(KHTML, like Gecko\) Version/\#(os.majorVersion)\.\#(os.minorVersion) Mobile/15E148 Safari/604\.1 Agent/Kyaloon$"#
    XCTAssertNotNil(agent.range(of: shape, options: .regularExpression), agent)
  }

  func testGoBackWithNoHistoryIsNoHistory() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    XCTAssertNil(offMainThread { driver.backURL() })
    XCTAssertEqual(offMainThread { driver.goBack(deadlineMs: 2_000) }, .noHistory)
  }

  func testGoBackAfterTwoPagesFinishes() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTMLWithHistory(driver, "<title>one</title>", base: "https://blinkit.com/one")
    loadHTMLWithHistory(driver, "<title>two</title>", base: "https://blinkit.com/two")
    XCTAssertEqual(offMainThread { driver.backURL() }?.path, "/one")
    XCTAssertEqual(offMainThread { driver.goBack(deadlineMs: 10_000) }, .finished)
    XCTAssertEqual(offMainThread { driver.currentPage() }.title, "one")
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
    let outcome = offMainThread { driver.load(URL(string: "https://10.255.255.1/")!, deadlineMs: 1_500) }
    XCTAssertTrue([LoadOutcome.timedOut, .failed].contains(outcome))
    XCTAssertLessThan(Date().timeIntervalSince(started), 5)
  }

  func testSwitchToAMissingTabIsRefused() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    XCTAssertFalse(offMainThread { driver.switchTab(to: 1) })
    XCTAssertTrue(offMainThread { driver.switchTab(to: 0) })
  }

  func testTheFirstTouchSwitchesToUserModeAndNeverBlocks() {
    let controller = AgentBrowserController.controller(for: UUID())
    let container = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 600))
    controller.attach(to: container)
    let recognizer = container.gestureRecognizers?.compactMap { $0 as? TouchPauseRecognizer }.first
    XCTAssertNotNil(recognizer)
    XCTAssertEqual(recognizer?.cancelsTouchesInView, false)
    XCTAssertEqual(recognizer?.delaysTouchesBegan, false)
    XCTAssertEqual(recognizer?.delaysTouchesEnded, false)
    if let recognizer {
      XCTAssertEqual(recognizer.delegate?.gestureRecognizer?(recognizer, shouldRecognizeSimultaneouslyWith: UIPanGestureRecognizer()), true)
    }
    recognizer?.touchesBegan([], with: UIEvent())
    XCTAssertEqual(controller.mode.mode, .user)
    XCTAssertNotEqual(recognizer?.state, .began)
    XCTAssertNotEqual(recognizer?.state, .ended)
    XCTAssertEqual(controller.resume(), ModeStamp(mode: .agent, gen: 2))
    XCTAssertEqual(controller.mode.mode, .agent)
  }

  func testTakeOverSetsUserModeAndNotifiesOnceWithTheGenerationOfTheChange() {
    let controller = AgentBrowserController.controller(for: UUID())
    let container = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 600))
    controller.attach(to: container)
    var seen: [ModeStamp] = []
    controller.mode.observe { seen.append($0) }
    XCTAssertEqual(controller.mode.stamp, ModeStamp(mode: .agent, gen: 0))
    XCTAssertEqual(controller.takeOver(), ModeStamp(mode: .user, gen: 1))
    XCTAssertEqual(controller.takeOver(), ModeStamp(mode: .user, gen: 1))
    XCTAssertEqual(controller.mode.mode, .user)
    XCTAssertEqual(seen, [ModeStamp(mode: .user, gen: 1)])
    XCTAssertEqual(controller.resume(), ModeStamp(mode: .agent, gen: 2))
    XCTAssertEqual(controller.mode.mode, .agent)
    XCTAssertEqual(seen, [ModeStamp(mode: .user, gen: 1), ModeStamp(mode: .agent, gen: 2)])
  }

  func testAModeCommandRepliesWithTheModeItLeavesInTheGetModeFormat() {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
    let view = UIView(frame: window.bounds)
    window.addSubview(view)
    let controller = AgentBrowserController.controller(for: UUID())
    controller.attach(to: view)
    XCTAssertEqual(AgentBrowserController.modeReply { $0.takeOver() }, #"{"ok":true,"value":{"gen":1,"mode":"user"}}"#)
    XCTAssertEqual(AgentBrowserController.modeReply { $0.takeOver() }, #"{"ok":true,"value":{"gen":1,"mode":"user"}}"#)
    XCTAssertEqual(AgentBrowserController.modeReply { $0.resume() }, #"{"ok":true,"value":{"gen":2,"mode":"agent"}}"#)
    XCTAssertEqual(AgentBrowserController.modeReply { $0.resume() }, offMainThread { controller.bridge.getMode() })
    view.gestureRecognizers?.compactMap { $0 as? TouchPauseRecognizer }.first?.touchesBegan([], with: UIEvent())
    XCTAssertEqual(AgentBrowserController.modeReply { $0.takeOver() }, #"{"ok":true,"value":{"gen":3,"mode":"user"}}"#)
    XCTAssertEqual(controller.mode.mode, .user)
  }

  func testAModeCommandWithNoCurrentViewRepliesNoViewAndKeepsTheMode() {
    let controller = AgentBrowserController.controller(for: UUID())
    controller.attach(to: UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 600)))
    XCTAssertNil(AgentBrowserController.current)
    XCTAssertEqual(AgentBrowserController.modeReply { $0.takeOver() }, #"{"error":"no_view","ok":false}"#)
    XCTAssertEqual(controller.mode.mode, .agent)
  }

  func testResumeEndsEditingInTheContainerBeforeAgentModeStarts() {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
    let container = UIView(frame: window.bounds)
    window.addSubview(container)
    let controller = AgentBrowserController.controller(for: UUID())
    controller.attach(to: container)
    let field = EditingView(frame: CGRect(x: 0, y: 0, width: 200, height: 40))
    container.addSubview(field)
    XCTAssertEqual(controller.takeOver(), ModeStamp(mode: .user, gen: 1))
    XCTAssertTrue(field.becomeFirstResponder())
    XCTAssertTrue(field.isFirstResponder)
    var editingWhenAgentStarted: Bool?
    controller.mode.observe { stamp in
      if stamp.mode == .agent { editingWhenAgentStarted = field.isFirstResponder }
    }
    XCTAssertEqual(controller.resume(), ModeStamp(mode: .agent, gen: 2))
    XCTAssertFalse(field.isFirstResponder)
    XCTAssertEqual(editingWhenAgentStarted, false)
  }

  func testOneControllerForEachDataStoreAndAttachMovesTheBrowser() {
    let id = UUID()
    let controller = AgentBrowserController.controller(for: id)
    XCTAssertTrue(controller === AgentBrowserController.controller(for: id))
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
    let first = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 600))
    let second = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 600))
    window.addSubview(second)
    controller.attach(to: first)
    controller.attach(to: second)
    XCTAssertTrue(controller.driver.activeWebView.superview === second)
    XCTAssertTrue(AgentBrowserController.current === controller)
  }

  func testAControllerWhoseViewLeavesTheWindowIsNotCurrentSoAnotherAccountCannotDriveItsStore() {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
    let view = UIView(frame: window.bounds)
    window.addSubview(view)
    let controller = AgentBrowserController.controller(for: UUID())
    controller.attach(to: view)
    XCTAssertTrue(AgentBrowserController.current === controller)
    view.removeFromSuperview()
    _ = AgentBrowserController.controller(for: UUID())
    XCTAssertNil(AgentBrowserController.current)
    window.addSubview(view)
    XCTAssertTrue(AgentBrowserController.current === controller)
  }

  func testAnOlderViewThatLeavesTheWindowKeepsTheNewerControllerCurrent() {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
    let older = UIView(frame: window.bounds)
    let newer = UIView(frame: window.bounds)
    window.addSubview(older)
    window.addSubview(newer)
    AgentBrowserController.controller(for: UUID()).attach(to: older)
    let controller = AgentBrowserController.controller(for: UUID())
    controller.attach(to: newer)
    older.removeFromSuperview()
    XCTAssertTrue(AgentBrowserController.current === controller)
    newer.removeFromSuperview()
    XCTAssertNil(AgentBrowserController.current)
  }

  func testTheBridgeAnswersThroughTheRealDriver() {
    let controller = AgentBrowserController.controller(for: UUID())
    let reply = offMainThread { controller.bridge.getMode() }
    XCTAssertEqual(reply, #"{"ok":true,"value":{"gen":0,"mode":"agent"}}"#)
  }

  func testATerminatedProductPageIsReloaded() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTMLWithHistory(driver, "<title>Whey</title>", base: "https://shop.example/p/whey")
    var reloaded: Bool?
    driver.onProcessTerminated = { reloaded = $0 }
    driver.webViewWebContentProcessDidTerminate(driver.activeWebView)
    XCTAssertEqual(reloaded, true)
  }

  func testATerminatedCheckoutPageIsNotReloaded() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTMLWithHistory(driver, "<title>Checkout</title>", base: "https://shop.example/checkout")
    var reloaded: Bool?
    driver.onProcessTerminated = { reloaded = $0 }
    driver.webViewWebContentProcessDidTerminate(driver.activeWebView)
    XCTAssertEqual(reloaded, false)
    XCTAssertTrue(offMainThread { driver.currentPage() }.terminated)
  }

  func testATerminationEndsAPendingNavigation() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    func terminateWhenPending() {
      if driver.pendingNavigationCount > 0 {
        driver.webViewWebContentProcessDidTerminate(driver.activeWebView)
      } else {
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(5)) { terminateWhenPending() }
      }
    }
    DispatchQueue.main.async { terminateWhenPending() }
    let started = Date()
    let outcome = offMainThread { driver.load(URL(string: "https://10.255.255.1/")!, deadlineMs: 8_000) }
    XCTAssertEqual(outcome, .processTerminated)
    XCTAssertLessThan(Date().timeIntervalSince(started), 5)
  }

  func testATerminatedTabThatMovedToCheckoutIsNotReloaded() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTMLWithHistory(driver, "<title>Whey</title>", base: "https://shop.example/p/whey")
    pushState(driver, "/checkout")
    var reloaded: Bool?
    driver.onProcessTerminated = { reloaded = $0 }
    driver.webViewWebContentProcessDidTerminate(driver.activeWebView)
    XCTAssertEqual(reloaded, false)
  }

  func testGoBackToAPushStateEntryFinishes() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    loadHTMLWithHistory(driver, "<title>one</title>", base: "https://blinkit.com/one")
    pushState(driver, "/two")
    XCTAssertEqual(offMainThread { driver.backURL() }?.path, "/one")
    let started = Date()
    XCTAssertEqual(offMainThread { driver.goBack(deadlineMs: 5_000) }, .finished)
    XCTAssertLessThan(Date().timeIntervalSince(started), 2.5)
    XCTAssertEqual(offMainThread { driver.currentPage() }.url?.path, "/one")
  }
}

private final class EditingView: UIView {
  override var canBecomeFirstResponder: Bool { true }
}
