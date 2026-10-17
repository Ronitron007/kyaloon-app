import UIKit
import WebKit
import XCTest
import AgentBrowserLogic
@testable import AgentBrowserWebKit

private final class TestClock: MonotonicClock {
  var now = 1_000
  func nowMs() -> Int { now }
  func pause(ms: Int) { now += ms }
}

private final class EditingField: UIView {
  override var canBecomeFirstResponder: Bool { true }
}

final class PresenceTests: XCTestCase {
  private let center = NotificationCenter.default
  private var windows: [UIWindow] = []

  private func attached(_ clock: TestClock) -> (AgentBrowserController, UIView, TouchPauseRecognizer?) {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
    let container = UIView(frame: window.bounds)
    window.addSubview(container)
    windows.append(window)
    let controller = AgentBrowserController(dataStoreId: UUID(), clock: clock)
    controller.attach(to: container)
    let recognizer = container.gestureRecognizers?.compactMap { $0 as? TouchPauseRecognizer }.first
    return (controller, container, recognizer)
  }

  private func idle(_ controller: AgentBrowserController, _ clock: TestClock) -> Int {
    controller.presence.idleMs(nowMs: clock.now)
  }

  func testATouchInUserModeRestartsTheIdleTimeAndKeepsUserMode() {
    let clock = TestClock()
    let (controller, _, recognizer) = attached(clock)
    XCTAssertEqual(controller.takeOver(), ModeStamp(mode: .user, gen: 1))
    clock.now += 8_000
    XCTAssertEqual(idle(controller, clock), 8_000)
    recognizer?.touchesBegan([], with: UIEvent())
    XCTAssertEqual(idle(controller, clock), 0)
    XCTAssertEqual(controller.mode.stamp, ModeStamp(mode: .user, gen: 1))
  }

  func testAModeChangeRestartsTheIdleTime() {
    let clock = TestClock()
    let (controller, _, _) = attached(clock)
    clock.now += 5_000
    XCTAssertEqual(idle(controller, clock), 5_000)
    _ = controller.takeOver()
    XCTAssertEqual(idle(controller, clock), 0)
  }

  func testASceneActivationOfTheOwnSceneRestartsTheIdleTime() {
    let clock = TestClock()
    let (controller, _, _) = attached(clock)
    let scene = NSObject()
    controller.sceneObserver.watch(scene: { scene })
    clock.now += 5_000
    center.post(name: UIScene.didActivateNotification, object: NSObject())
    XCTAssertEqual(idle(controller, clock), 5_000)
    center.post(name: UIScene.willDeactivateNotification, object: scene)
    XCTAssertEqual(idle(controller, clock), 5_000)
    center.post(name: UIScene.didActivateNotification, object: scene)
    XCTAssertEqual(idle(controller, clock), 0)
  }

  func testTheKeyboardFlagFollowsTheKeyboardNotifications() {
    let (controller, _, _) = attached(TestClock())
    XCTAssertFalse(controller.presence.keyboard)
    center.post(name: UIResponder.keyboardWillShowNotification, object: nil)
    XCTAssertTrue(controller.presence.keyboard)
    center.post(name: UIResponder.keyboardWillHideNotification, object: nil)
    XCTAssertFalse(controller.presence.keyboard)
  }

  func testAQuietResumeWithTheKeyboardUpOrAFreshTouchKeepsUserModeAndTheField() {
    let clock = TestClock()
    let (controller, container, recognizer) = attached(clock)
    let field = EditingField(frame: CGRect(x: 0, y: 0, width: 200, height: 40))
    container.addSubview(field)
    let user = controller.takeOver()
    XCTAssertTrue(field.becomeFirstResponder())
    var agentStarts = 0
    controller.mode.observe { if $0.mode == .agent { agentStarts += 1 } }

    center.post(name: UIResponder.keyboardWillShowNotification, object: nil)
    clock.now += 10_000
    XCTAssertEqual(controller.resume(quietMs: 2_500), user)
    XCTAssertTrue(field.isFirstResponder)

    center.post(name: UIResponder.keyboardWillHideNotification, object: nil)
    recognizer?.touchesBegan([], with: UIEvent())
    clock.now += 2_499
    XCTAssertEqual(controller.resume(quietMs: 2_500), user)
    XCTAssertTrue(field.isFirstResponder)

    controller.sceneObserver.activity.set(active: false)
    clock.now += 10_000
    XCTAssertEqual(controller.resume(quietMs: 2_500), user)
    XCTAssertTrue(field.isFirstResponder)
    XCTAssertEqual(agentStarts, 0)
    XCTAssertEqual(controller.mode.stamp, user)
  }

  func testAQuietResumeAfterTheIdleTimeWithTheKeyboardDownFlipsToAgentAndEndsEditing() {
    let clock = TestClock()
    let (controller, container, recognizer) = attached(clock)
    let field = EditingField(frame: CGRect(x: 0, y: 0, width: 200, height: 40))
    container.addSubview(field)
    XCTAssertEqual(controller.takeOver(), ModeStamp(mode: .user, gen: 1))
    XCTAssertTrue(field.becomeFirstResponder())
    recognizer?.touchesBegan([], with: UIEvent())
    clock.now += 2_500
    XCTAssertEqual(controller.resume(quietMs: 2_500), ModeStamp(mode: .agent, gen: 2))
    XCTAssertFalse(field.isFirstResponder)
  }

  func testTheResumeReplyReadsAnOptionalQuietInput() {
    let clock = TestClock()
    let (controller, _, recognizer) = attached(clock)
    _ = controller.takeOver()
    XCTAssertEqual(AgentBrowserController.resumeReply("{nope"), #"{"error":"invalid_call","ok":false}"#)
    XCTAssertEqual(AgentBrowserController.resumeReply(#"{"quiet_ms":"2500"}"#), #"{"error":"invalid_call","ok":false}"#)
    recognizer?.touchesBegan([], with: UIEvent())
    XCTAssertEqual(AgentBrowserController.resumeReply(#"{"quiet_ms":2500}"#), #"{"ok":true,"value":{"gen":1,"mode":"user"}}"#)
    XCTAssertEqual(AgentBrowserController.resumeReply(nil), #"{"ok":true,"value":{"gen":2,"mode":"agent"}}"#)
  }

  func testReadChoreReadsTheRealRuntimeInUserModeAndKeepsTheMode() {
    let clock = TestClock()
    let (controller, _, _) = attached(clock)
    loadHTMLWithHistory(controller.driver, "<title>Log in</title><form><label for=p>Password</label><input id=p type=password></form>", base: "https://blinkit.com/login")
    let user = controller.takeOver()
    clock.now += 3_000
    let reply = offMainThread { controller.readChore() }
    XCTAssertEqual(
      reply,
      #"{"ok":true,"value":{"active":true,"facts":{"challenge":false,"location_prompt":false,"login_stage":true,"login_wall":true,"modal_open":false,"otp_prompt":false,"payment_stage":false},"idle_ms":3000,"keyboard":false,"loading":false}}"#
    )
    XCTAssertEqual(controller.mode.stamp, user)
  }
}
