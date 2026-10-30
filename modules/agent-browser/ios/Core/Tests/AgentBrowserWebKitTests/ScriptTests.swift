import UIKit
import WebKit
import XCTest
import AgentBrowserLogic
@testable import AgentBrowserWebKit

final class ScriptTests: XCTestCase {
  private static let taskId = "task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F"
  private static let base = "https://shop.example/p/whey"
  private static let scratchWorld = WKContentWorld.world(name: ScriptWorld.scratchName)
  private static let page = "<title>whey</title><script>window.pageSecret = 'page';</script><h1>Whey</h1><button>ADD</button>"
  private static let paymentPage = "<title>pay</title><label>Card number <input autocomplete=\"cc-number\"></label>"

  private static let probeStub = """
  globalThis.__ky = {
    version: 1,
    probe() {
      return { stage: 'product', secret_focused: false, href: location.href };
    },
  };
  """

  private static let movingProbeStub = """
  globalThis.__ky = {
    version: 1,
    probe() {
      const href = location.href;
      globalThis.moves = (globalThis.moves || 0) + 1;
      history.pushState({}, '', '?moves=' + globalThis.moves);
      return { stage: 'product', secret_focused: false, href };
    },
  };
  """

  private static let context = NativeTaskContext(
    taskId: taskId,
    contracts: ContractRef(name: "agent-contracts", major: 1, hash: "sha256:" + String(repeating: "d", count: 64)),
    executorId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    spec: TaskSpecInfo(taskId: taskId, targets: [TargetInfo(targetId: "t1", domain: "shop.example", url: base, scopeHosts: ["shop.example"], policyMode: "agent")])
  )

  private struct Browser {
    let driver: WebKitPageDriver
    let runner: StepRunner
  }

  private func makeBrowser(html: String = page, source: String = probeStub) -> Browser {
    let driver = WebKitPageDriver(dataStoreId: UUID())
    let runtime = WebKitRuntime(driver: driver, source: source)
    let runner = StepRunner(driver: driver, runtime: runtime, mode: ModeState(), clock: SystemClock(), dialogs: driver.dialogs, tabs: driver, scripts: runtime)
    _ = runner.configure(Self.context)
    driver.decidePopup = { [weak runner] url in runner?.popupDecision(for: url) ?? .block(.hostOutsideScope) }
    driver.activeWebView.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
    loadHTMLWithHistory(driver, html, base: Self.base)
    return Browser(driver: driver, runner: runner)
  }

  private func script(_ source: String, world: ScriptWorld? = nil) -> ActionPayload {
    var action = ActionPayload(type: "execute_js")
    action.script = source
    action.world = world?.rawValue
    action.settle = "skip"
    return action
  }

  private func step(_ browser: Browser, _ actions: [ActionPayload]) throws -> StepReply {
    let reply = offMainThread { try? browser.runner.step(StepRequest(taskId: Self.taskId, toolUseId: "tu_1", actions: actions, deadlineMs: 15_000)) }
    return try XCTUnwrap(reply)
  }

  private func result(_ reply: StepReply, _ index: Int = 0) -> String {
    let result = reply.results[index]
    return "\(result.status.rawValue)/\(result.reason ?? "")/\(result.detail ?? "")"
  }

  private func readTexts(_ reply: StepReply) -> [String] {
    let lines = reply.page.observation.components(separatedBy: "\n")
    guard let start = lines.firstIndex(where: { $0.hasPrefix("[read] index=0 kind=script ") }) else { return [] }
    return Array(lines[(start + 1)...].prefix { $0.hasPrefix("  text ") })
  }

  func testAnIsolatedScriptCannotSeeTheRuntimeOrPageGlobals() throws {
    let browser = makeBrowser()
    let reply = try step(browser, [script("return [typeof __ky, typeof pageSecret, document.title]")])
    XCTAssertEqual(result(reply), "ok//")
    XCTAssertEqual(readTexts(reply), [#"  text "[\"undefined\",\"undefined\",\"whey\"]""#])
  }

  func testAPageScriptSeesPageGlobals() throws {
    let browser = makeBrowser()
    let reply = try step(browser, [script("return [typeof __ky, pageSecret]", world: .page)])
    XCTAssertEqual(result(reply), "ok//")
    XCTAssertEqual(readTexts(reply), [#"  text "[\"undefined\",\"page\"]""#])
  }

  func testScratchGlobalsStayUntilTheNextDocument() throws {
    let browser = makeBrowser()
    XCTAssertEqual(result(try step(browser, [script("globalThis.kept = 7; return true")])), "ok//")
    XCTAssertEqual(readTexts(try step(browser, [script("return typeof kept")])), [#"  text "\"number\"""#])
    XCTAssertEqual(evaluate("typeof kept", in: .page, on: browser.driver.activeWebView), "undefined")
    loadHTMLWithHistory(browser.driver, Self.page, base: "https://shop.example/p/whey?next=1")
    XCTAssertEqual(readTexts(try step(browser, [script("return typeof kept")])), [#"  text "\"undefined\"""#])
  }

  func testAScriptWhosePageMovedAfterTheProbeRunsNothing() throws {
    let browser = makeBrowser(source: Self.movingProbeStub)
    for world in [ScriptWorld.isolated, .page] {
      let reply = try step(browser, [script("globalThis.ran = true; return 1", world: world)])
      XCTAssertEqual(result(reply), "not_run/stage_not_allowed/document_changed")
      XCTAssertEqual(readTexts(reply), [])
    }
    XCTAssertEqual(evaluate("typeof ran", in: Self.scratchWorld, on: browser.driver.activeWebView), "undefined")
    XCTAssertEqual(evaluate("typeof ran", in: .page, on: browser.driver.activeWebView), "undefined")
  }

  func testAPaymentStagePageRefusesTheScript() throws {
    let browser = makeBrowser(html: Self.paymentPage, source: RuntimeSource.script)
    for world in [ScriptWorld.isolated, .page] {
      let reply = try step(browser, [script("globalThis.ran = true; return 1", world: world)])
      XCTAssertEqual(result(reply), "not_run/stage_not_allowed/script_stage")
      XCTAssertEqual(readTexts(reply), [])
    }
    XCTAssertEqual(evaluate("typeof ran", in: Self.scratchWorld, on: browser.driver.activeWebView), "undefined")
    XCTAssertEqual(evaluate("typeof ran", in: .page, on: browser.driver.activeWebView), "undefined")
  }

  func testAFocusedSecretFieldRefusesTheScript() throws {
    let browser = makeBrowser(html: "<title>login</title><h1>Whey</h1><input id=\"pw\" type=\"password\">", source: RuntimeSource.script)
    _ = evaluate("document.getElementById('pw').focus(); true", in: .page, on: browser.driver.activeWebView)
    let reply = try step(browser, [script("return 1")])
    XCTAssertEqual(result(reply), "not_run/stage_not_allowed/script_stage")
    let product = makeBrowser(html: "<title>p</title><h1>Whey</h1><label>PAN <input id=\"pan\" autocomplete=\"off\" name=\"pan_number\"></label>", source: RuntimeSource.script)
    _ = evaluate("document.getElementById('pan').focus(); true", in: .page, on: product.driver.activeWebView)
    let refused = try step(product, [script("return 1")])
    XCTAssertEqual(result(refused), "not_run/field_not_allowed/secret_focused")
  }

  func testADomNodeReturnDoesNotCrash() throws {
    let browser = makeBrowser()
    let reply = try step(browser, [script("return { body: document.body, rect: document.querySelector('button').getBoundingClientRect(), when: new Date(0) }")])
    XCTAssertEqual(result(reply), "ok//")
    let text = readTexts(reply).joined()
    XCTAssertTrue(text.contains(#"\"body\":｛\"nodeName\":\"BODY\",\"id\":\"\",\"text\":"#), text)
    XCTAssertTrue(text.contains(#"\"rect\":｛\"x\":"#), text)
    XCTAssertTrue(text.contains(#"\"when\":\"1970-01-01T00:00:00.000Z\""#), text)
  }

  func testACycleAndAFunctionAreNormalized() throws {
    let browser = makeBrowser()
    let reply = try step(browser, [script("const a = { name: 'a', run() {} }; a.me = a; return a")])
    XCTAssertEqual(result(reply), "ok//")
    XCTAssertEqual(readTexts(reply), [#"  text "｛\"name\":\"a\",\"me\":\"[cycle]\"}""#])
  }

  func testACardNumberInTheResultIsMasked() throws {
    let browser = makeBrowser()
    let reply = try step(browser, [script("return { card: '4111 1111 1111 1111', order: '4111111111111112' }")])
    XCTAssertEqual(result(reply), "ok//")
    XCTAssertEqual(readTexts(reply), [#"  text "｛\"card\":\"{{secret}}\",\"order\":\"4111111111111112\"}""#])
  }

  func testAScriptWithNoReturnGivesAnEmptyBlock() throws {
    let browser = makeBrowser()
    let reply = try step(browser, [script("document.title // the last line is a comment")])
    XCTAssertEqual(result(reply), "ok//")
    XCTAssertTrue(reply.page.observation.contains("[read] index=0 kind=script chars=0\n[signals]"), reply.page.observation)
  }

  func testASyntaxErrorRunsNothing() throws {
    let browser = makeBrowser()
    let reply = try step(browser, [script("globalThis.ran = true; return ("), ActionPayload(type: "list_tabs")])
    XCTAssertEqual(result(reply), "not_run/invalid_action/script_syntax")
    XCTAssertEqual(result(reply, 1), "not_run/after_failure/")
    XCTAssertEqual(evaluate("typeof ran", in: Self.scratchWorld, on: browser.driver.activeWebView), "undefined")
  }

  func testAThrowAndARejectionAreScriptErrors() throws {
    let browser = makeBrowser()
    XCTAssertEqual(result(try step(browser, [script("throw new SyntaxError('made at run time')")])), "outcome_unknown/script_error/")
    XCTAssertEqual(result(try step(browser, [script("await Promise.reject(new Error('no'))")])), "outcome_unknown/script_error/")
  }

  func testAScriptCutOffByAConfirmIsScriptError() throws {
    let browser = makeBrowser()
    let reply = try step(browser, [script("confirm('Remove?'); return 1"), ActionPayload(type: "list_tabs")])
    XCTAssertEqual(result(reply), "outcome_unknown/script_error/dialog_open")
    XCTAssertEqual(result(reply, 1), "not_run/after_dialog/")
    XCTAssertTrue(reply.page.observation.contains("[dialog] kind=confirm"), reply.page.observation)
  }

  func testAScriptThatSetsLocationToCheckoutIsBlocked() throws {
    let browser = makeBrowser()
    var action = script("location.href = '/checkout'; await new Promise((done) => setTimeout(done, 500)); return 1")
    action.settle = nil
    let reply = try step(browser, [action])
    XCTAssertEqual(result(reply), "commit_blocked/cart_cta/checkout_route")
    XCTAssertEqual(browser.driver.currentPage().url?.absoluteString, Self.base)
    XCTAssertEqual(readTexts(reply), [])
  }

  func testAScriptWindowOpenToCheckoutIsBlocked() throws {
    let browser = makeBrowser()
    let reply = try step(browser, [script("window.open('/checkout'); return 1", world: .page)])
    XCTAssertEqual(result(reply), "commit_blocked/cart_cta/checkout_route")
    XCTAssertEqual(browser.driver.currentPage().tabCount, 1)
  }
}
