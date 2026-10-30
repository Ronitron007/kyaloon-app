import UIKit
import WebKit
import XCTest
import AgentBrowserLogic
@testable import AgentBrowserWebKit

final class RuntimeInjectionTests: XCTestCase {
  private static let agentWorld = WKContentWorld.world(name: WebKitRuntime.worldName)
  private static let rawClick = #"{"ref":300001,"type":"click"}"#

  private static let observeStub = """
  globalThis.__ky = {
    version: 1,
    observe(call) {
      const button = document.querySelector('button');
      return {
        stage: 'unknown',
        blocking: [],
        content: {
          items: [{ kind: 'element', fresh: false, ref: call.ref_base + 1, role: 'button', name: button.textContent, attrs: {}, options: [] }],
          truncated: 0,
        },
        signals: { cart_count: call.payment_hosts.length },
      };
    },
  };
  """

  private static let versionTwoStub = "globalThis.__ky = { version: 2, act() { return { status: 'ok' }; } };"

  private static let navigatingActStub = """
  globalThis.__ky = {
    version: 1,
    act(call) {
      location.href = call.action.url;
      return new Promise(() => {});
    },
  };
  """

  private static let countingActStub = """
  globalThis.__ky = {
    version: 1,
    act() {
      globalThis.acts = (globalThis.acts || 0) + 1;
      return { status: 'ok' };
    },
  };
  """

  private func productPage() -> String {
    "<title>Whey</title><h1>Whey</h1><button>ADD</button>"
  }

  func testRuntimeOnlyInAgentWorld() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    _ = WebKitRuntime(driver: driver)
    loadHTMLWithHistory(driver, productPage(), base: "https://shop.example/p/whey")
    XCTAssertEqual(evaluate("typeof __ky", in: Self.agentWorld, on: driver.activeWebView), "object")
    XCTAssertEqual(evaluate("typeof __ky", in: .page, on: driver.activeWebView), "undefined")
  }

  func testObserveRoundTrip() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let runtime = WebKitRuntime(driver: driver, source: Self.observeStub)
    loadHTMLWithHistory(driver, productPage(), base: "https://shop.example/p/whey")
    let refBase = driver.documentCounter * 100_000
    let reply = offMainThread { runtime.observe(ObserveCall(refBase: refBase, paymentHosts: ["razorpay.com", "payu.in"]), deadlineMs: 5_000) }
    guard case .value(let parts) = reply else { return XCTFail("expected a value, got \(reply)") }
    guard case .items(let items, let truncated) = parts.content else { return XCTFail("expected items, got \(parts.content)") }
    XCTAssertEqual(items, [.element(ObservationItemPart.Element(ref: refBase + 1, role: "button", name: "ADD"))])
    XCTAssertEqual(truncated, 0)
    XCTAssertEqual(parts.stage, "unknown")
    XCTAssertEqual(parts.signals.cartCount, 2)
  }

  func testRealRuntimeObserveRoundTrip() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let runtime = WebKitRuntime(driver: driver)
    driver.activeWebView.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
    loadHTMLWithHistory(driver, "<title>Whey</title><button>Add to cart</button>", base: "https://shop.example/p/whey")
    let refBase = driver.documentCounter * 100_000
    let reply = offMainThread { runtime.observe(ObserveCall(refBase: refBase, paymentHosts: []), deadlineMs: 10_000) }
    guard case .value(let parts) = reply else { return XCTFail("expected a value, got \(reply)") }
    guard case .items(let items, _) = parts.content else { return XCTFail("expected items, got \(parts.content)") }
    guard items.count == 1, case .element(let button) = items[0] else { return XCTFail("expected one element item, got \(items)") }
    XCTAssertEqual(button.role, "button")
    XCTAssertEqual(button.name, "Add to cart")
    XCTAssertGreaterThan(button.ref, refBase)
    XCTAssertLessThan(button.ref, refBase + 100_000)
  }

  func testVersionMismatch() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let runtime = WebKitRuntime(driver: driver, source: Self.versionTwoStub)
    loadHTMLWithHistory(driver, productPage(), base: "https://shop.example/p/whey")
    let reply = offMainThread { runtime.act(ActCall(index: 0, rawAction: Self.rawClick, refBase: 300_000), deadlineMs: 5_000) }
    XCTAssertEqual(reply, .notSent(detail: "runtime_version"))
  }

  func testCallEndsOnNavigation() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let runtime = WebKitRuntime(driver: driver, source: Self.navigatingActStub)
    loadHTMLWithHistory(driver, productPage(), base: "https://shop.example/p/whey")
    let before = driver.documentCounter
    let deadlineMs = 15_000
    let started = Date()
    let reply = offMainThread {
      runtime.act(ActCall(index: 0, rawAction: #"{"type":"navigate","url":"about:blank"}"#, refBase: before * 100_000), deadlineMs: deadlineMs)
    }
    XCTAssertEqual(reply, .invalid)
    XCTAssertLessThan(Date().timeIntervalSince(started) * 1_000, Double(deadlineMs / 3))
    waitUntil("the second document commits") { driver.documentCounter == before + 1 }
  }

  func testACallWithTheBaseOfAnOlderDocumentIsNotSent() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let runtime = WebKitRuntime(driver: driver, source: Self.countingActStub)
    loadHTMLWithHistory(driver, productPage(), base: "https://shop.example/p/whey")
    let document = driver.documentCounter
    let stale = offMainThread { runtime.act(ActCall(index: 0, rawAction: Self.rawClick, refBase: (document - 1) * 100_000), deadlineMs: 5_000) }
    XCTAssertEqual(stale, .notSent(detail: "document_changed"))
    XCTAssertEqual(evaluate("String(globalThis.acts)", in: Self.agentWorld, on: driver.activeWebView), "undefined")
    let current = offMainThread { runtime.act(ActCall(index: 0, rawAction: Self.rawClick, refBase: document * 100_000), deadlineMs: 5_000) }
    XCTAssertEqual(current, .value(ActOutcome(status: .ok)))
  }

  func testDocumentCounterRises() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let before = driver.documentCounter
    loadHTMLWithHistory(driver, "<title>one</title>", base: "https://shop.example/one")
    loadHTMLWithHistory(driver, "<title>two</title>", base: "https://shop.example/two")
    XCTAssertEqual(offMainThread { driver.documentCounter }, before + 2)
  }

  func testRebuildActiveTab() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    _ = WebKitRuntime(driver: driver)
    loadHTMLWithHistory(driver, productPage(), base: "https://shop.example/p/whey")
    let old = driver.activeWebView
    var shown: WKWebView?
    driver.onActiveTabChange = { shown = $0 }
    let target = URL(string: "about:blank")!
    XCTAssertEqual(offMainThread { driver.recoverActiveTab(at: target) }, .rebuilt)
    let fresh = driver.activeWebView
    XCTAssertFalse(fresh === old)
    XCTAssertTrue(shown === fresh)
    waitUntil("the new tab shows \(target)") { fresh.url == target && !fresh.isLoading }
    XCTAssertEqual(offMainThread { driver.currentPage() }.url, target)
    XCTAssertEqual(evaluate("typeof __ky", in: Self.agentWorld, on: fresh), "object")
  }

  func testARuntimeCallOnTheMainThreadIsNotSent() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let runtime = WebKitRuntime(driver: driver, source: signalsStub)
    let started = Date()
    XCTAssertEqual(runtime.signals(deadlineMs: 5_000), .notSent(detail: "main_thread"))
    XCTAssertLessThan(Date().timeIntervalSince(started), 1)
  }

  func testAnActionThatIsNotJSONIsNotSent() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let runtime = WebKitRuntime(driver: driver, source: signalsStub)
    let reply = offMainThread { runtime.act(ActCall(index: 0, rawAction: "{nope", refBase: 0), deadlineMs: 1_000) }
    XCTAssertEqual(reply, .notSent(detail: "action_json"))
  }
}
