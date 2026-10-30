import UIKit
import WebKit
import XCTest
import AgentBrowserLogic
@testable import AgentBrowserWebKit

final class DialogRouterTests: XCTestCase {
  private static let agentWorld = WKContentWorld.world(name: WebKitRuntime.worldName)
  private static let taskId = "task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F"
  private static let base = "https://shop.example/cart"
  private static let page = "<title>cart</title><button>Remove</button>"
  private static let confirmRemove = "document.title = String(confirm('Remove?'))"

  private static let clickStub = """
  globalThis.__ky = {
    version: 1,
    act(call) {
      webkit.messageHandlers.\(ActStart.messageName).postMessage(call.start_id);
      document.querySelector('button').click();
      return { status: 'ok' };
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

  private static let removeThenAlert = """
  <title>cart</title>
  <button id="remove" onclick="if (confirm('Remove?')) { const end = Date.now() + 400; while (Date.now() < end) {} alert('Removed'); document.title = 'removed'; }">Remove</button>
  <button id="x" onclick="window.xs = (window.xs || 0) + 1">X</button>
  """

  private static let context = NativeTaskContext(
    taskId: taskId,
    contracts: ContractRef(name: "agent-contracts", major: 1, hash: "sha256:" + String(repeating: "d", count: 64)),
    executorId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    spec: TaskSpecInfo(taskId: taskId, targets: [TargetInfo(targetId: "t1", domain: "shop.example", url: base, scopeHosts: ["shop.example"], policyMode: "agent")])
  )

  private func makeDriver(_ mode: BrowserMode = .agent, lifetimeMs: Int = DialogRule.lifetimeMs) -> (WebKitPageDriver, ModeState) {
    let state = ModeState()
    state.set(mode)
    return (WebKitPageDriver(dataStoreId: UUID(), mode: state, dialogLifetimeMs: lifetimeMs), state)
  }

  private func makeRunner(_ driver: WebKitPageDriver, mode: ModeState, source: String) -> StepRunner {
    let runner = StepRunner(driver: driver, runtime: WebKitRuntime(driver: driver, source: source), mode: mode, clock: SystemClock(), dialogs: driver.dialogs)
    _ = runner.configure(Self.context)
    return runner
  }

  private func step(_ runner: StepRunner, _ actions: [ActionPayload]) -> StepReply? {
    offMainThread { try? runner.step(StepRequest(taskId: Self.taskId, toolUseId: "tu_1", actions: actions, deadlineMs: 15_000)) }
  }

  private func answerDialog(_ accept: Bool, text: String? = nil) -> ActionPayload {
    var action = ActionPayload(type: "answer_dialog")
    action.accept = accept
    action.text = text
    return action
  }

  private func click(_ selector: String) -> ActionPayload {
    var action = ActionPayload(type: "click")
    action.selector = selector
    return action
  }

  private func openFromPage(_ webView: WKWebView, _ driver: WebKitPageDriver, _ script: String) throws -> HeldDialog {
    _ = evaluate("setTimeout(() => { \(script) }, 0); true", in: .page, on: webView)
    waitUntil("the page opens a dialog") { driver.dialogs.activeDialog() != nil }
    return try XCTUnwrap(driver.dialogs.activeDialog())
  }

  private func answeredTitle(_ script: String, _ answer: ActionPayload) throws -> String? {
    let (driver, mode) = makeDriver()
    let runner = makeRunner(driver, mode: mode, source: signalsStub)
    loadHTMLWithHistory(driver, Self.page, base: Self.base)
    let before = driver.activeWebView.title
    _ = try openFromPage(driver.activeWebView, driver, script)
    let reply = try XCTUnwrap(step(runner, [answer]))
    XCTAssertEqual(reply.results.map(\.status), [.ok])
    waitUntil("the page resumes after the answer") { driver.activeWebView.title != before }
    XCTAssertNil(driver.dialogs.activeDialog())
    return driver.activeWebView.title
  }

  func testAnAlertEndsTheRuntimeWaitAndShowsInTheObservation() throws {
    let (driver, mode) = makeDriver()
    let runner = makeRunner(driver, mode: mode, source: Self.clickStub)
    loadHTMLWithHistory(driver, "<title>cart</title><button onclick=\"alert('Out of stock')\">Pay</button>", base: Self.base)
    let started = Date()
    let reply = try XCTUnwrap(step(runner, [ActionPayload(type: "click", ref: 3), ActionPayload(type: "click", ref: 3)]))
    XCTAssertLessThan(Date().timeIntervalSince(started), 5)
    XCTAssertEqual(reply.results.map(\.status), [.ok, .notRun])
    XCTAssertEqual(reply.results.map(\.reason), [nil, "after_dialog"])
    XCTAssertTrue(reply.page.observation.contains(#"[dialog] kind=alert text="Out of stock""#), reply.page.observation)
    XCTAssertTrue(reply.page.observation.contains("[content] unavailable reason=dialog_open"), reply.page.observation)
    XCTAssertEqual(reply.page.signals.dialogOpen, true)
    offMainThread { driver.dialogs.endAll() }
    XCTAssertNil(driver.dialogs.activeDialog())
  }

  func testAConfirmAnsweredTrueResumesThePageWithTrue() throws {
    XCTAssertEqual(try answeredTitle(Self.confirmRemove, answerDialog(true)), "true")
  }

  func testAConfirmAnsweredFalseResumesThePageWithFalse() throws {
    XCTAssertEqual(try answeredTitle(Self.confirmRemove, answerDialog(false)), "false")
  }

  func testAPromptAnsweredWithTextReturnsTheText() throws {
    XCTAssertEqual(try answeredTitle("document.title = prompt('Pincode?', '560001')", answerDialog(true, text: "110001")), "110001")
  }

  func testAPromptAcceptedWithNoTextReturnsItsDefault() throws {
    XCTAssertEqual(try answeredTitle("document.title = prompt('Pincode?', '560001')", answerDialog(true)), "560001")
  }

  func testAnUnansweredConfirmGetsFalseAfterItsLifetime() throws {
    let (driver, _) = makeDriver(lifetimeMs: 300)
    loadHTMLWithHistory(driver, Self.page, base: Self.base)
    _ = try openFromPage(driver.activeWebView, driver, Self.confirmRemove)
    waitUntil("the lifetime answers false") { driver.activeWebView.title == "false" }
    XCTAssertNil(driver.dialogs.activeDialog())
  }

  func testAnAlertInUserModeShowsAnAlertController() throws {
    let (driver, mode) = makeDriver(.user)
    var shown: [UIAlertController] = []
    driver.dialogs.present = { alert in
      shown.append(alert)
      return true
    }
    loadHTMLWithHistory(driver, Self.page, base: Self.base)
    let first = try openFromPage(driver.activeWebView, driver, Self.confirmRemove)
    XCTAssertEqual(shown.map(\.message), ["Remove?"])
    XCTAssertEqual(shown.first?.actions.map(\.title), ["Cancel", "OK"])

    mode.set(.agent)
    XCTAssertEqual(driver.dialogs.activeDialog()?.token, first.token)
    mode.set(.user)
    XCTAssertEqual(shown.count, 2)

    driver.dialogs.tapped(first.token, .confirm(true))
    waitUntil("the tap answers true") { driver.activeWebView.title == "true" }

    let second = try openFromPage(driver.activeWebView, driver, Self.confirmRemove)
    XCTAssertEqual(shown.count, 3)
    driver.dialogs.tapped(first.token, .confirm(false))
    XCTAssertEqual(driver.dialogs.activeDialog()?.token, second.token)
    driver.dialogs.tapped(second.token, .confirm(false))
    waitUntil("the tap answers false") { driver.activeWebView.title == "false" }
  }

  private func userModeBrowser(presentWhen ready: @escaping (UIView) -> Bool) -> (AgentBrowserController, UIView, () -> [String?]) {
    let controller = AgentBrowserController.controller(for: UUID())
    let container = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 600))
    var shown: [String?] = []
    controller.driver.dialogs.present = { alert in
      guard ready(container) else { return false }
      shown.append(alert.message)
      return true
    }
    controller.attach(to: container)
    _ = controller.takeOver()
    controller.driver.dialogs.confirm("Remove?", in: controller.driver.activeWebView) { _ in }
    return (controller, container, { shown })
  }

  func testAHeldUserModeDialogWhoseAlertCouldNotShowShowsWhenTheBrowserGetsAWindow() {
    let (controller, container, shown) = userModeBrowser { $0.window != nil }
    XCTAssertNotNil(controller.driver.dialogs.activeDialog())
    XCTAssertEqual(shown(), [])
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
    window.addSubview(container)
    XCTAssertEqual(shown(), ["Remove?"])
    offMainThread { controller.driver.dialogs.endAll() }
  }

  func testAHeldUserModeDialogWhoseAlertCouldNotShowShowsWhenTheBrowserAttachesAgain() {
    var ready = false
    let (controller, container, shown) = userModeBrowser { _ in ready }
    XCTAssertEqual(shown(), [])
    ready = true
    controller.attach(to: container)
    XCTAssertEqual(shown(), ["Remove?"])
    controller.attach(to: container)
    XCTAssertEqual(shown(), ["Remove?"])
    offMainThread { controller.driver.dialogs.endAll() }
  }

  func testANavigateWhileAConfirmIsHeldAnswersItAndLoadsBeforeTheDeadline() throws {
    let (driver, _) = makeDriver()
    loadHTMLWithHistory(driver, Self.page, base: Self.base)
    _ = try openFromPage(driver.activeWebView, driver, Self.confirmRemove)
    let started = Date()
    XCTAssertEqual(offMainThread { driver.load(URL(string: "about:blank")!, deadlineMs: 10_000) }, .finished)
    XCTAssertLessThan(Date().timeIntervalSince(started), 5)
    XCTAssertNil(driver.dialogs.activeDialog())

    var got: Bool?
    driver.dialogs.confirm("Remove?", in: driver.activeWebView) { got = $0 }
    XCTAssertEqual(offMainThread { driver.load(URL(string: "about:blank")!, deadlineMs: 10_000) }, .finished)
    XCTAssertEqual(got, false)
  }

  func testADialogDuringALoadThatSwiftStartedEndsTheWaitAtOnce() {
    let (driver, _) = makeDriver()
    loadHTMLWithHistory(driver, Self.page, base: Self.base)
    let webView = driver.activeWebView
    var dismissed = false
    func alertWhenPending() {
      if driver.pendingNavigationCount > 0 {
        driver.dialogs.alert("Welcome", in: webView) { dismissed = true }
      } else {
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(5)) { alertWhenPending() }
      }
    }
    DispatchQueue.main.async { alertWhenPending() }
    let started = Date()
    XCTAssertEqual(offMainThread { driver.load(URL(string: "https://10.255.255.1/")!, deadlineMs: 8_000) }, .timedOut)
    XCTAssertLessThan(Date().timeIntervalSince(started), 3)
    offMainThread { driver.dialogs.endAll() }
    XCTAssertTrue(dismissed)
  }

  private func openerBehindAPopup(_ driver: WebKitPageDriver) -> WKWebView {
    loadHTMLWithHistory(driver, Self.page, base: Self.base)
    let opener = driver.activeWebView
    XCTAssertEqual(evaluate("String(window.open('about:blank') !== null)", in: .page, on: opener), "true")
    XCTAssertFalse(driver.activeWebView === opener)
    return opener
  }

  func testAnAlertInTheOpenerWhileThePopupIsActiveIsAnsweredAtOnceInAgentMode() {
    let (driver, _) = makeDriver()
    let opener = openerBehindAPopup(driver)
    _ = evaluate("setTimeout(() => { alert('Saved'); document.title = 'after'; }, 0); true", in: .page, on: opener)
    waitUntil("the opener runs past its alert", timeout: 10) { opener.title == "after" }
    XCTAssertNil(driver.dialogs.activeDialog())
    XCTAssertFalse(driver.dialogs.holds(opener))
  }

  func testAnAlertInTheOpenerWhileThePopupIsActiveShowsTheNativeAlertInUserMode() {
    let (driver, _) = makeDriver(.user)
    var shown: [UIAlertController] = []
    driver.dialogs.present = { alert in
      shown.append(alert)
      return true
    }
    let opener = openerBehindAPopup(driver)
    _ = evaluate("setTimeout(() => { alert('Saved'); document.title = 'after'; }, 0); true", in: .page, on: opener)
    waitUntil("the native alert shows", timeout: 10) { shown.count == 1 }
    XCTAssertEqual(shown.first?.message, "Saved")
    XCTAssertNil(driver.dialogs.activeDialog())
    driver.dialogs.end(opener)
    waitUntil("the opener runs past its alert") { opener.title == "after" }
  }

  func testARuntimeCallWhileADialogIsHeldIsNotSentAndNeverRunsLater() throws {
    let (driver, _) = makeDriver()
    let runtime = WebKitRuntime(driver: driver, source: Self.countingStub)
    loadHTMLWithHistory(driver, Self.page, base: Self.base)
    _ = try openFromPage(driver.activeWebView, driver, Self.confirmRemove)
    let refBase = driver.documentCounter * 100_000
    let started = Date()
    let reply = offMainThread { runtime.act(ActCall(index: 0, rawAction: #"{"ref":300001,"type":"click"}"#, refBase: refBase), deadlineMs: 5_000) }
    XCTAssertEqual(reply, .notSent(detail: "dialog_open"))
    XCTAssertLessThan(Date().timeIntervalSince(started), 2)
    offMainThread { driver.dialogs.endAll() }
    waitUntil("the page resumes") { driver.activeWebView.title == "false" }
    XCTAssertEqual(evaluate("String(globalThis.acts)", in: Self.agentWorld, on: driver.activeWebView), "undefined")
  }

  func testAClickThatAnAlertQueuesAfterAnAnswerIsNotRunAndNeverRunsLater() throws {
    let (driver, mode) = makeDriver()
    let runner = makeRunner(driver, mode: mode, source: RuntimeSource.script)
    driver.activeWebView.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
    loadHTMLWithHistory(driver, Self.removeThenAlert, base: Self.base)

    let remove = try XCTUnwrap(step(runner, [click("#remove")]))
    XCTAssertEqual(remove.results.map(\.status), [.ok])
    XCTAssertEqual(driver.dialogs.activeDialog()?.facts.kind, .confirm)

    let answered = try XCTUnwrap(step(runner, [answerDialog(true), click("#x"), click("#x")]))
    XCTAssertEqual(answered.results.map(\.status), [.ok, .notRun, .notRun])
    XCTAssertEqual(answered.results.map(\.reason), [nil, "dialog_open", "after_dialog"])
    XCTAssertEqual(driver.dialogs.activeDialog()?.facts.kind, .alert)

    let window = expectation(description: "the start window of the queued click ends")
    window.isInverted = true
    wait(for: [window], timeout: Double(ActStart.windowMs) / 1_000 + 0.5)
    let dismissed = try XCTUnwrap(step(runner, [answerDialog(true)]))
    XCTAssertEqual(dismissed.results.map(\.status), [.ok])
    waitUntil("the page runs past its alert") { driver.activeWebView.title == "removed" }
    XCTAssertEqual(evaluate("String(window.xs)", in: .page, on: driver.activeWebView), "undefined")
  }

  func testClearTaskAnswersAHeldConfirmFalse() throws {
    let (driver, mode) = makeDriver()
    let runner = makeRunner(driver, mode: mode, source: signalsStub)
    loadHTMLWithHistory(driver, Self.page, base: Self.base)
    _ = try openFromPage(driver.activeWebView, driver, Self.confirmRemove)
    _ = offMainThread { runner.clear(ClearTaskRequest(taskId: Self.taskId)) }
    waitUntil("clearTask answers false") { driver.activeWebView.title == "false" }
    XCTAssertNil(driver.dialogs.activeDialog())
  }

  func testAProcessTerminationEndsAHeldPromptWithNull() {
    let (driver, _) = makeDriver()
    var got: String??
    driver.dialogs.prompt("Pincode?", defaultText: "560001", in: driver.activeWebView) { got = .some($0) }
    XCTAssertNotNil(driver.dialogs.activeDialog())
    driver.webViewWebContentProcessDidTerminate(driver.activeWebView)
    XCTAssertEqual(got, .some(nil))
    XCTAssertNil(driver.dialogs.activeDialog())
  }
}
