import UIKit
import XCTest
import AgentBrowserLogic
@testable import AgentBrowserWebKit

final class SceneObserverTests: XCTestCase {
  private let center = NotificationCenter.default

  private func observer(watching scene: AnyObject) -> (SceneObserver, AppActivity) {
    let activity = AppActivity()
    let observer = SceneObserver(activity: activity)
    observer.watch(scene: { scene })
    return (observer, activity)
  }

  func testWillDeactivateOfTheOwnSceneEndsActivityAndDidActivateRestoresIt() {
    let scene = NSObject()
    let (observer, activity) = observer(watching: scene)
    center.post(name: UIScene.willDeactivateNotification, object: scene)
    XCTAssertFalse(activity.isActive)
    center.post(name: UIScene.didActivateNotification, object: scene)
    XCTAssertTrue(activity.isActive)
    withExtendedLifetime(observer) {}
  }

  func testDidEnterBackgroundOfTheOwnSceneEndsActivity() {
    let scene = NSObject()
    let (observer, activity) = observer(watching: scene)
    center.post(name: UIScene.didEnterBackgroundNotification, object: scene)
    XCTAssertFalse(activity.isActive)
    withExtendedLifetime(observer) {}
  }

  func testANotificationFromAnotherSceneChangesNothing() {
    let scene = NSObject()
    let other = NSObject()
    let (observer, activity) = observer(watching: scene)
    center.post(name: UIScene.willDeactivateNotification, object: other)
    center.post(name: UIScene.didEnterBackgroundNotification, object: other)
    center.post(name: UIScene.willDeactivateNotification, object: nil)
    XCTAssertTrue(activity.isActive)
    activity.set(active: false)
    center.post(name: UIScene.didActivateNotification, object: other)
    XCTAssertFalse(activity.isActive)
    withExtendedLifetime(observer) {}
  }

  func testAViewOutsideAWindowHasNoSceneToWatch() {
    let activity = AppActivity()
    let observer = SceneObserver(activity: activity)
    let view = UIView()
    observer.watch(view)
    XCTAssertNil(view.window?.windowScene)
    center.post(name: UIScene.willDeactivateNotification, object: nil)
    center.post(name: UIScene.willDeactivateNotification, object: NSObject())
    XCTAssertTrue(activity.isActive)
    withExtendedLifetime(observer) {}
  }

  func testAReleasedObserverStopsListening() {
    let scene = NSObject()
    let activity = AppActivity()
    var observer: SceneObserver? = SceneObserver(activity: activity)
    observer?.watch(scene: { scene })
    observer = nil
    center.post(name: UIScene.willDeactivateNotification, object: scene)
    XCTAssertTrue(activity.isActive)
  }
}
