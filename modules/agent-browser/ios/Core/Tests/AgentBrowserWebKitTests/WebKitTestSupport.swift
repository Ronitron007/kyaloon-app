import UIKit
import WebKit
import XCTest
@testable import AgentBrowserWebKit

let signalsStub = "globalThis.__ky = { version: 1, signals() { return {}; } };"
let mainThreadQoS = DispatchQoS.QoSClass(rawValue: qos_class_main()) ?? .default

extension XCTestCase {
  /// The driver blocks its caller, so each test calls it from a background queue and waits
  /// with an expectation. The wait keeps the main run loop free for WebKit.
  func background<T>(_ body: @escaping () -> T) -> T {
    let done = expectation(description: "background call")
    var value: T?
    DispatchQueue.global(qos: mainThreadQoS).async {
      value = body()
      done.fulfill()
    }
    wait(for: [done], timeout: 20)
    return value!
  }

  /// Loads `html` as the response of a GET request for `base`. `loadHTMLString` adds no
  /// back-forward item, so the helper uses `loadSimulatedRequest`, which acts as a real page load.
  func loadHTML(_ driver: WebKitPageDriver, _ html: String, base: String) {
    let webView = driver.activeWebView
    webView.loadSimulatedRequest(URLRequest(url: URL(string: base)!), responseHTML: html)
    waitUntil("html loaded at \(base)", timeout: 15) { !webView.isLoading && webView.url?.absoluteString == base }
  }

  func pushState(_ driver: WebKitPageDriver, _ path: String) {
    let webView = driver.activeWebView
    webView.evaluateJavaScript("history.pushState({}, '', '\(path)'); location.pathname") { _, _ in }
    waitUntil("pushState \(path)", timeout: 8) { webView.url?.path == path }
  }

  func waitUntil(_ description: String, timeout: TimeInterval = 5, _ condition: @escaping () -> Bool) {
    let met = expectation(description: description)
    let started = Date()
    func poll() {
      if condition() { met.fulfill(); return }
      if Date().timeIntervalSince(started) > timeout { return }
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(50)) { poll() }
    }
    poll()
    wait(for: [met], timeout: timeout + 5)
  }

  func evaluate(_ script: String, in world: WKContentWorld, on webView: WKWebView) -> String {
    let done = expectation(description: "evaluate \(script)")
    var text = ""
    webView.evaluateJavaScript(script, in: nil, in: world) { result in
      switch result {
      case .success(let value): text = String(describing: value)
      case .failure(let error): text = "error: \(error.localizedDescription)"
      }
      done.fulfill()
    }
    wait(for: [done], timeout: 10)
    return text
  }
}
