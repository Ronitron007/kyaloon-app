import UIKit
import WebKit
import XCTest
import AgentBrowserLogic
@testable import AgentBrowserWebKit

private final class Events {
  var blocked: [NavBlockReason] = []
  var shown: [WKWebView] = []
  var terminated: [Bool] = []
}

final class TabTests: XCTestCase {
  private static let taskId = "task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F"
  private static let base = "https://shop.example/p/whey"
  private static let page = "<title>whey</title><button onclick=\"window.open('about:blank')\">Pay</button>"
  private static let rawClick = #"{"ref":300001,"type":"click"}"#

  private static let context = NativeTaskContext(
    taskId: taskId,
    contracts: ContractRef(name: "agent-contracts", major: 1, hash: "sha256:" + String(repeating: "d", count: 64)),
    executorId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    spec: TaskSpecInfo(taskId: taskId, targets: [TargetInfo(targetId: "t1", domain: "shop.example", url: base, scopeHosts: ["shop.example"], policyMode: "agent")])
  )

  private static let clickStub = """
  globalThis.__ky = {
    version: 1,
    act() {
      document.querySelector('button').click();
      return { status: 'ok' };
    },
  };
  """

  private static let slowActStub = """
  globalThis.__ky = {
    version: 1,
    act() {
      return new Promise((resolve) => setTimeout(() => resolve({ status: 'ok' }), 1500));
    },
  };
  """

  private static let countingStub = """
  globalThis.__ky = {
    version: 1,
    act() {
      globalThis.acts = (globalThis.acts || 0) + 1;
      return { status: 'ok' };
    },
  };
  """

  private struct Browser {
    let driver: WebKitPageDriver
    let runtime: WebKitRuntime
    let runner: StepRunner
    let events: Events
    let opener: WKWebView
  }

  private func makeBrowser(_ mode: BrowserMode = .agent, source: String = signalsStub) -> Browser {
    let state = ModeState()
    state.set(mode)
    let driver = WebKitPageDriver(dataStoreId: UUID(), mode: state)
    let runtime = WebKitRuntime(driver: driver, source: source)
    let runner = StepRunner(driver: driver, runtime: runtime, mode: state, clock: SystemClock(), dialogs: driver.dialogs, tabs: driver)
    _ = runner.configure(Self.context)
    let events = Events()
    driver.decidePopup = { [weak runner] url in runner?.popupDecision(for: url) ?? .block(.hostOutsideScope) }
    driver.onNavBlocked = { events.blocked.append($0) }
    driver.onActiveTabChange = { events.shown.append($0) }
    driver.onProcessTerminated = { events.terminated.append($0) }
    loadHTMLWithHistory(driver, Self.page, base: Self.base)
    return Browser(driver: driver, runtime: runtime, runner: runner, events: events, opener: driver.activeWebView)
  }

  private func openPopup(_ browser: Browser) -> WKWebView? {
    let before = browser.driver.currentPage().tabCount
    XCTAssertEqual(evaluate("String(window.open('about:blank') !== null)", in: .page, on: browser.opener), "true")
    XCTAssertEqual(browser.driver.currentPage().tabCount, before + 1)
    return browser.events.shown.last
  }

  private func step(_ browser: Browser, _ actions: [ActionPayload]) -> StepReply? {
    offMainThread { try? browser.runner.step(StepRequest(taskId: Self.taskId, toolUseId: "tu_1", actions: actions, deadlineMs: 15_000)) }
  }

  func testWindowOpenMakesATabWithAnOpener() throws {
    let browser = makeBrowser()
    _ = evaluate("document.querySelector('button').click(); true", in: .page, on: browser.opener)
    waitUntil("the synthetic click opens a popup tab") { browser.driver.currentPage().tabCount == 2 }
    let popup = try XCTUnwrap(browser.events.shown.last)
    XCTAssertFalse(popup === browser.opener)
    XCTAssertTrue(browser.driver.activeWebView === popup)
    XCTAssertEqual(browser.driver.currentPage().tabIndex, 1)
    XCTAssertEqual(evaluate("String(window.opener !== null)", in: .page, on: popup), "true")
    XCTAssertEqual(browser.driver.listTabs().map(\.active), [false, true])
    XCTAssertEqual(browser.events.blocked, [])
  }

  func testWindowCloseClosesThePopupAndReturnsToTheOpener() throws {
    let browser = makeBrowser()
    let popup = try XCTUnwrap(openPopup(browser))
    _ = evaluate("window.close(); true", in: .page, on: popup)
    waitUntil("window.close() closes the popup tab") { browser.driver.currentPage().tabCount == 1 }
    XCTAssertTrue(browser.driver.activeWebView === browser.opener)
    XCTAssertTrue(browser.events.shown.last === browser.opener)
    XCTAssertEqual(browser.driver.currentPage().url?.absoluteString, Self.base)
  }

  func testWindowCloseOfTheLastTabIsIgnored() {
    let browser = makeBrowser()
    browser.driver.webViewDidClose(browser.opener)
    XCTAssertEqual(browser.driver.currentPage().tabCount, 1)
    XCTAssertTrue(browser.driver.activeWebView === browser.opener)
  }

  func testAnOutOfScopePopupIsBlocked() {
    let browser = makeBrowser()
    XCTAssertEqual(evaluate("String(window.open('https://elsewhere.example/') === null)", in: .page, on: browser.opener), "true")
    XCTAssertEqual(browser.driver.currentPage().tabCount, 1)
    XCTAssertEqual(browser.events.blocked, [.hostOutsideScope])
    XCTAssertTrue(browser.driver.activeWebView === browser.opener)
  }

  func testAnOutOfScopePopupOpensInUserMode() {
    let browser = makeBrowser(.user)
    XCTAssertEqual(evaluate("String(window.open('https://elsewhere.example/') !== null)", in: .page, on: browser.opener), "true")
    XCTAssertEqual(browser.driver.currentPage().tabCount, 2)
    XCTAssertEqual(browser.events.blocked, [])
  }

  func testAPopupWithARefusedSchemeIsBlocked() {
    let browser = makeBrowser(.user)
    XCTAssertEqual(evaluate("String(window.open('tel:+911234567890') === null)", in: .page, on: browser.opener), "true")
    XCTAssertEqual(browser.driver.currentPage().tabCount, 1)
    XCTAssertEqual(browser.events.blocked, [.externalScheme])
  }

  func testTheFourthPopupIsBlocked() {
    let browser = makeBrowser()
    _ = openPopup(browser)
    _ = openPopup(browser)
    XCTAssertEqual(browser.driver.currentPage().tabCount, TabRule.maxTabs)
    XCTAssertEqual(evaluate("String(window.open('about:blank') === null)", in: .page, on: browser.opener), "true")
    XCTAssertEqual(browser.driver.currentPage().tabCount, TabRule.maxTabs)
    XCTAssertEqual(browser.events.blocked, [.tabLimit])
  }

  func testABackgroundCommitDoesNotEndACallOnTheActiveTab() throws {
    let browser = makeBrowser(source: Self.slowActStub)
    let popup = try XCTUnwrap(openPopup(browser))
    XCTAssertTrue(offMainThread { browser.driver.switchTab(to: 0) })
    let document = offMainThread { browser.driver.documentCounter }
    DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(400)) {
      popup.loadSimulatedRequest(URLRequest(url: URL(string: "https://shop.example/two")!), responseHTML: "<title>two</title>")
    }
    let runtime = browser.runtime
    let reply = offMainThread { runtime.act(ActCall(index: 0, rawAction: Self.rawClick, refBase: document * 100_000), deadlineMs: 8_000) }
    XCTAssertEqual(popup.url?.path, "/two")
    XCTAssertEqual(reply, .value(ActOutcome(status: .ok)))
    XCTAssertEqual(offMainThread { browser.driver.documentCounter }, document)
  }

  func testSwitchTabAndCloseTabRaiseTheDocumentCounterOnTheRealDriver() throws {
    let browser = makeBrowser(source: Self.countingStub)
    let driver = browser.driver
    let first = offMainThread { driver.documentCounter }
    _ = try XCTUnwrap(openPopup(browser))
    let opened = offMainThread { driver.documentCounter }
    XCTAssertTrue(offMainThread { driver.switchTab(to: 0) })
    let switched = offMainThread { driver.documentCounter }
    XCTAssertEqual(offMainThread { driver.closeTab(at: 1) }, .closed)
    let closed = offMainThread { driver.documentCounter }
    XCTAssertTrue(first < opened && opened < switched && switched < closed, "\([first, opened, switched, closed])")
    XCTAssertEqual(offMainThread { driver.closeTab(at: 0) }, .lastTab)
    XCTAssertEqual(offMainThread { driver.closeTab(at: 2) }, .missing)
    XCTAssertEqual(offMainThread { driver.documentCounter }, closed)
    let stale = offMainThread { browser.runtime.act(ActCall(index: 0, rawAction: Self.rawClick, refBase: first * 100_000), deadlineMs: 5_000) }
    XCTAssertEqual(stale, .notSent(detail: "document_changed"))
    XCTAssertEqual(evaluate("String(globalThis.acts)", in: WKContentWorld.world(name: WebKitRuntime.worldName), on: browser.opener), "undefined")
  }

  func testNewTabOpensAnActiveTabWithNoOpenerUpToTheLimit() throws {
    let browser = makeBrowser()
    let driver = browser.driver
    XCTAssertEqual(offMainThread { driver.openTab(TabRule.blank, deadlineMs: 10_000) }, .opened(.finished))
    let tab = try XCTUnwrap(browser.events.shown.last)
    XCTAssertTrue(driver.activeWebView === tab)
    XCTAssertEqual(evaluate("String(window.opener === null)", in: .page, on: tab), "true")
    XCTAssertEqual(offMainThread { driver.openTab(TabRule.blank, deadlineMs: 10_000) }, .opened(.finished))
    XCTAssertEqual(offMainThread { driver.openTab(TabRule.blank, deadlineMs: 10_000) }, .atLimit)
    XCTAssertEqual(driver.currentPage().tabCount, TabRule.maxTabs)
  }

  func testAClickThatOpensAPopupIsOkAndTheRestIsAfterNewTab() throws {
    let browser = makeBrowser(source: Self.clickStub)
    let reply = try XCTUnwrap(step(browser, [ActionPayload(type: "click", ref: 300_001), ActionPayload(type: "click", ref: 300_001)]))
    XCTAssertEqual(reply.results.map(\.status), [.ok, .notRun])
    XCTAssertEqual(reply.results.map(\.reason), [nil, "after_new_tab"])
    XCTAssertEqual([reply.page.tab.index, reply.page.tab.count], [1, 2])
    let list = try XCTUnwrap(step(browser, [ActionPayload(type: "list_tabs")]))
    XCTAssertEqual(list.results.map(\.status), [.ok])
    XCTAssertTrue(list.page.observation.contains(#"text "0 host=shop.example title=whey""#), list.page.observation)
    XCTAssertTrue(list.page.observation.contains(#"text "*1 host=none title=""#), list.page.observation)
  }

  func testAPopupWhoseProcessDiesClosesAndReturnsToTheOpener() throws {
    let browser = makeBrowser()
    let popup = try XCTUnwrap(openPopup(browser))
    browser.driver.webViewWebContentProcessDidTerminate(popup)
    XCTAssertEqual(browser.driver.currentPage().tabCount, 1)
    XCTAssertTrue(browser.driver.activeWebView === browser.opener)
    XCTAssertEqual(browser.events.terminated, [false])
  }

  func testRecoverClosesADeadPopupWithNoURL() throws {
    let browser = makeBrowser()
    _ = try XCTUnwrap(openPopup(browser))
    XCTAssertEqual(offMainThread { browser.driver.recoverActiveTab(at: nil) }, .closed)
    XCTAssertEqual(browser.driver.currentPage().tabCount, 1)
    XCTAssertTrue(browser.driver.activeWebView === browser.opener)
    XCTAssertEqual(offMainThread { browser.driver.recoverActiveTab(at: nil) }, .refused)
  }
}
