import UIKit
import WebKit
import XCTest
import AgentBrowserLogic
@testable import AgentBrowserWebKit

private final class StubOpener: ExternalAppOpener {
  let found: Bool
  private(set) var opened: [URL] = []

  init(found: Bool) {
    self.found = found
  }

  func open(_ url: URL, completion: @escaping (Bool) -> Void) {
    opened.append(url)
    completion(found)
  }
}

private final class EventLog {
  var events: [ExternalAppEvent] = []
}

final class ExternalAppTests: XCTestCase {
  private let base = "https://blinkit.com/pay"
  private let upiLink = URL(string: "upi://pay?pa=x@y&am=194")!
  private let page = """
  <title>pay</title>
  <a id="upi" href="upi://pay?pa=x@y&am=194">Pay by UPI</a>
  <a id="tel" href="tel:+911234567890">Call</a>
  <iframe srcdoc="<p>frame</p>"></iframe>
  """

  private func makeDriver(_ mode: BrowserMode, found: Bool = true) -> (WebKitPageDriver, StubOpener, EventLog) {
    let state = ModeState()
    state.set(mode)
    let opener = StubOpener(found: found)
    let log = EventLog()
    let driver = WebKitPageDriver(dataStoreId: UUID(), mode: state, opener: opener) { log.events.append($0) }
    loadHTMLWithHistory(driver, page, base: base)
    return (driver, opener, log)
  }

  private func click(_ id: String, on driver: WebKitPageDriver) {
    _ = evaluate("document.getElementById('\(id)').click(); true", in: .page, on: driver.activeWebView)
  }

  private func pause(seconds: TimeInterval) {
    let done = expectation(description: "pause \(seconds) s")
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { done.fulfill() }
    wait(for: [done], timeout: seconds + 5)
  }

  func testAPaymentAppLinkInAgentModeNeverCallsTheOpener() {
    let (driver, opener, log) = makeDriver(.agent)
    click("upi", on: driver)
    waitUntil("the blocked event") { !log.events.isEmpty }
    XCTAssertEqual(log.events, [ExternalAppEvent(scheme: "upi", mode: .agent, outcome: .blocked)])
    XCTAssertEqual(opener.opened, [])
    XCTAssertEqual(driver.activeWebView.url?.absoluteString, base)
  }

  func testAPaymentAppLinkInUserModeCallsTheOpenerOnce() {
    let (driver, opener, log) = makeDriver(.user)
    click("upi", on: driver)
    waitUntil("the opened event") { log.events.count == 2 }
    XCTAssertEqual(opener.opened, [upiLink])
    XCTAssertEqual(log.events, [
      ExternalAppEvent(scheme: "upi", mode: .user, outcome: .opening),
      ExternalAppEvent(scheme: "upi", mode: .user, outcome: .opened),
    ])
    XCTAssertEqual(driver.activeWebView.url?.absoluteString, base)
  }

  func testAMissingAppSendsNoApp() {
    let (driver, opener, log) = makeDriver(.user, found: false)
    click("upi", on: driver)
    waitUntil("the no_app event") { log.events.count == 2 }
    XCTAssertEqual(opener.opened, [upiLink])
    XCTAssertEqual(log.events.map(\.outcome), [.opening, .noApp])
    XCTAssertEqual(log.events.last, ExternalAppEvent(scheme: "upi", mode: .user, outcome: .noApp))
  }

  func testAPaymentAppLinkInASubframeIsHandedOff() {
    let (driver, opener, log) = makeDriver(.user)
    _ = evaluate("document.querySelector('iframe').contentWindow.location.href = 'phonepe://pay?pa=x@y'; true", in: .page, on: driver.activeWebView)
    waitUntil("the subframe hand-off") { log.events.count == 2 }
    XCTAssertEqual(opener.opened.map(\.scheme), ["phonepe"])
    XCTAssertEqual(log.events.map(\.scheme), ["phonepe", "phonepe"])
    XCTAssertEqual(log.events.map(\.outcome), [.opening, .opened])
    XCTAssertEqual(driver.activeWebView.url?.absoluteString, base)
  }

  func testAWindowOpenOfAPaymentAppLinkIsHandedOffAndMakesNoTab() {
    let (driver, opener, log) = makeDriver(.user)
    _ = evaluate("window.open('upi://pay?pa=x@y&am=194'); true", in: .page, on: driver.activeWebView)
    waitUntil("the popup hand-off") { log.events.count == 2 }
    XCTAssertEqual(opener.opened, [upiLink])
    XCTAssertEqual(log.events.map(\.outcome), [.opening, .opened])
    XCTAssertEqual(offMainThread { driver.currentPage() }.tabCount, 1)
  }

  func testATelLinkIsCancelledAndOpensNothing() {
    for mode in [BrowserMode.agent, .user] {
      let (driver, opener, log) = makeDriver(mode)
      click("tel", on: driver)
      pause(seconds: 1)
      XCTAssertEqual(opener.opened, [], "\(mode)")
      XCTAssertEqual(log.events, [], "\(mode)")
      XCTAssertEqual(driver.activeWebView.url?.absoluteString, base, "\(mode)")
      click("upi", on: driver)
      waitUntil("the upi link after the tel link in \(mode) mode") { !log.events.isEmpty }
      XCTAssertEqual(log.events.first?.scheme, "upi", "\(mode)")
      XCTAssertTrue(opener.opened.allSatisfy { $0.scheme == "upi" }, "\(mode)")
    }
  }
}
