import UIKit
import WebKit
import XCTest
import AgentBrowserLogic
@testable import AgentBrowserWebKit

final class SignalsTimingTests: XCTestCase {
  private static let signalsStub = "globalThis.__ky = { version: 1, signals() { return {}; } };"

  private func bridge(_ driver: WebKitPageDriver) -> BrowserBridge {
    let runtime = WebKitRuntime(driver: driver, source: Self.signalsStub)
    return BrowserBridge(runner: StepRunner(driver: driver, runtime: runtime, mode: ModeState(), clock: SystemClock()))
  }

  private func value(of envelope: String) throws -> [String: Any] {
    let object = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(envelope.utf8)) as? [String: Any], envelope)
    XCTAssertEqual(object["ok"] as? Bool, true, envelope)
    return try XCTUnwrap(object["value"] as? [String: Any], envelope)
  }

  func testTheTimingCallMeasuresTheRuntimeFromTheRunnerQueue() throws {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let bridge = bridge(driver)
    loadHTML(driver, "<title>Whey</title><button>ADD</button>", base: "https://shop.example/p/whey")
    let timing = try value(of: background { bridge.timeSignals(#"{"count":20}"#) })
    XCTAssertEqual(timing["count"] as? Int, 20)
    XCTAssertEqual(timing["not_values"] as? Int, 0)
    let p50 = try XCTUnwrap(timing["p50_ms"] as? Double)
    let p95 = try XCTUnwrap(timing["p95_ms"] as? Double)
    let max = try XCTUnwrap(timing["max_ms"] as? Double)
    XCTAssertLessThanOrEqual(p50, p95)
    XCTAssertLessThanOrEqual(p95, max)
    XCTAssertLessThan(max, 5_000)
    let line = "timeSignals x20 on the simulator: p50=\(p50)ms p95=\(p95)ms max=\(max)ms"
    print(line)
    let attachment = XCTAttachment(string: line)
    attachment.name = "time-signals"
    attachment.lifetime = .keepAlways
    add(attachment)
  }

  func testTheTimingCallOnTheMainThreadCountsEveryCallAsNotAValue() throws {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let started = Date()
    let timing = try value(of: bridge(driver).timeSignals(#"{"count":2}"#))
    XCTAssertEqual(timing["count"] as? Int, 2)
    XCTAssertEqual(timing["not_values"] as? Int, 2)
    XCTAssertNil(timing["p50_ms"])
    XCTAssertLessThan(Date().timeIntervalSince(started), 1)
  }
}
