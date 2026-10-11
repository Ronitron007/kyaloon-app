import UIKit
import WebKit
import XCTest
import AgentBrowserLogic
@testable import AgentBrowserWebKit

final class RuntimeInjectionTests: XCTestCase {
  private static let agentWorld = WKContentWorld.world(name: WebKitRuntime.worldName)
  private static let click = ActionPayload(type: "click", ref: 300_001)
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

  private static let signalsStub = "globalThis.__ky = { version: 1, signals() { return {}; } };"

  private func productPage() -> String {
    "<title>Whey</title><h1>Whey</h1><button>ADD</button>"
  }

  func testRuntimeOnlyInAgentWorld() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    _ = WebKitRuntime(driver: driver)
    loadHTML(driver, productPage(), base: "https://shop.example/p/whey")
    XCTAssertEqual(evaluate("typeof __ky", in: Self.agentWorld, on: driver.activeWebView), "object")
    XCTAssertEqual(evaluate("typeof __ky", in: .page, on: driver.activeWebView), "undefined")
  }

  func testObserveRoundTrip() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let runtime = WebKitRuntime(driver: driver, source: Self.observeStub)
    loadHTML(driver, productPage(), base: "https://shop.example/p/whey")
    let reply = background { runtime.observe(ObserveCall(refBase: 300_000, paymentHosts: ["razorpay.com", "payu.in"]), deadlineMs: 5_000) }
    guard case .value(let parts) = reply else { return XCTFail("expected a value, got \(reply)") }
    guard case .items(let items, let truncated) = parts.content else { return XCTFail("expected items, got \(parts.content)") }
    XCTAssertEqual(items, [.element(ObservationItemPart.Element(ref: 300_001, role: "button", name: "ADD"))])
    XCTAssertEqual(truncated, 0)
    XCTAssertEqual(parts.stage, "unknown")
    XCTAssertEqual(parts.signals.cartCount, 2)
  }

  func testRealRuntimeObserveRoundTrip() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let runtime = WebKitRuntime(driver: driver)
    driver.activeWebView.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
    loadHTML(driver, "<title>Whey</title><button>Add to cart</button>", base: "https://shop.example/p/whey")
    let refBase = driver.documentCounter * 100_000
    let reply = background { runtime.observe(ObserveCall(refBase: refBase, paymentHosts: []), deadlineMs: 10_000) }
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
    loadHTML(driver, productPage(), base: "https://shop.example/p/whey")
    let reply = background { runtime.act(ActCall(index: 0, action: Self.click, rawAction: Self.rawClick, refBase: 300_000), deadlineMs: 5_000) }
    XCTAssertEqual(reply, .notSent(detail: "runtime_version"))
  }

  func testCallEndsOnNavigation() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let runtime = WebKitRuntime(driver: driver, source: Self.navigatingActStub)
    loadHTML(driver, productPage(), base: "https://shop.example/p/whey")
    let before = driver.documentCounter
    let navigate = ActionPayload(type: "navigate", url: "about:blank")
    let started = Date()
    let reply = background {
      runtime.act(ActCall(index: 0, action: navigate, rawAction: #"{"type":"navigate","url":"about:blank"}"#, refBase: 300_000), deadlineMs: 5_000)
    }
    XCTAssertEqual(reply, .invalid)
    XCTAssertLessThan(Date().timeIntervalSince(started), 1)
    waitUntil("the second document commits") { driver.documentCounter == before + 1 }
    XCTAssertEqual(driver.documentCounter, before + 1)
  }

  func testDocumentCounterRises() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let before = driver.documentCounter
    loadHTML(driver, "<title>one</title>", base: "https://shop.example/one")
    loadHTML(driver, "<title>two</title>", base: "https://shop.example/two")
    XCTAssertEqual(background { driver.documentCounter }, before + 2)
  }

  func testRebuildActiveTab() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    _ = WebKitRuntime(driver: driver)
    loadHTML(driver, productPage(), base: "https://shop.example/p/whey")
    let old = driver.activeWebView
    var shown: WKWebView?
    driver.onActiveTabChange = { shown = $0 }
    let target = URL(string: "about:blank")!
    XCTAssertTrue(background { driver.rebuildActiveTab(at: target) })
    let fresh = driver.activeWebView
    XCTAssertFalse(fresh === old)
    XCTAssertTrue(shown === fresh)
    waitUntil("the new tab shows \(target)") { fresh.url == target && !fresh.isLoading }
    XCTAssertEqual(fresh.url, target)
    XCTAssertEqual(background { driver.currentPage() }.url, target)
    XCTAssertEqual(evaluate("typeof __ky", in: Self.agentWorld, on: fresh), "object")
  }

  func testARuntimeCallOnTheMainThreadIsNotSent() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let runtime = WebKitRuntime(driver: driver, source: Self.signalsStub)
    let started = Date()
    XCTAssertEqual(runtime.signals(deadlineMs: 5_000), .notSent(detail: "main_thread"))
    XCTAssertLessThan(Date().timeIntervalSince(started), 1)
  }

  func testAnActionThatIsNotJSONIsNotSent() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let runtime = WebKitRuntime(driver: driver, source: Self.signalsStub)
    let reply = background { runtime.act(ActCall(index: 0, action: Self.click, rawAction: "{nope", refBase: 0), deadlineMs: 1_000) }
    XCTAssertEqual(reply, .notSent(detail: "action_json"))
  }

  func testSignalsCallTime() {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let runtime = WebKitRuntime(driver: driver, source: Self.signalsStub)
    loadHTML(driver, productPage(), base: "https://shop.example/p/whey")
    let warmUp = 5
    let samples: [(reply: RuntimeReply<Signals>, micros: Int)] = background {
      (0..<(warmUp + 50)).map { _ in
        let started = DispatchTime.now().uptimeNanoseconds
        let reply = runtime.signals(deadlineMs: 2_000)
        return (reply, Int((DispatchTime.now().uptimeNanoseconds - started) / 1_000))
      }
    }
    XCTAssertEqual(samples.filter { $0.reply == .value(Signals()) }.count, warmUp + 50)
    let timed = samples.dropFirst(warmUp).map(\.micros).sorted()
    let p50 = timed[timed.count / 2]
    let p95 = timed[Int(Double(timed.count) * 0.95) - 1]
    let line = "signals bridge call: n=\(timed.count) p50=\(p50)us p95=\(p95)us min=\(timed.first ?? 0)us max=\(timed.last ?? 0)us"
    print(line)
    let attachment = XCTAttachment(string: line)
    attachment.name = "signals-call-time"
    attachment.lifetime = .keepAlways
    add(attachment)
    XCTAssertLessThan(p50, 100_000)
  }
}
