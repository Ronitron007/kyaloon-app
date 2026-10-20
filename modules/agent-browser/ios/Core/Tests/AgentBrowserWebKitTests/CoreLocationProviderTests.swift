import CoreLocation
import XCTest
import AgentBrowserLogic
@testable import AgentBrowserWebKit

final class StubLocationManager: CLLocationManager {
  var status: CLAuthorizationStatus = .notDetermined
  var onRequestAuthorization: (() -> Void)?
  var onRequestLocation: (() -> Void)?
  private(set) var authorizationRequests = 0
  private(set) var locationRequests = 0

  override var authorizationStatus: CLAuthorizationStatus { status }

  override func requestWhenInUseAuthorization() {
    authorizationRequests += 1
    onRequestAuthorization?()
  }

  override func requestLocation() {
    locationRequests += 1
    onRequestLocation?()
  }
}

final class CoreLocationProviderTests: XCTestCase {
  private func locate(_ provider: CoreLocationProvider, deadlineMs: Int = 2_000) -> LocationFix? {
    let done = expectation(description: "locate")
    var fix: LocationFix?
    DispatchQueue.global(qos: .userInitiated).async {
      fix = provider.locate(deadlineMs: deadlineMs)
      done.fulfill()
    }
    wait(for: [done], timeout: 5)
    return fix
  }

  private func fix(at coordinate: CLLocationCoordinate2D, accuracy: Double) -> CLLocation {
    CLLocation(coordinate: coordinate, altitude: 0, horizontalAccuracy: accuracy, verticalAccuracy: -1, timestamp: Date())
  }

  func testDeniedPermissionIsDeniedWithoutARequest() {
    let manager = StubLocationManager()
    manager.status = .denied
    let provider = CoreLocationProvider(manager: manager, servicesEnabled: { true })
    XCTAssertEqual(locate(provider), .denied)
    XCTAssertEqual(manager.locationRequests, 0)
  }

  func testRestrictedPermissionIsRestricted() {
    let manager = StubLocationManager()
    manager.status = .restricted
    XCTAssertEqual(locate(CoreLocationProvider(manager: manager, servicesEnabled: { true })), .restricted)
  }

  func testLocationServicesOffIsServicesOff() {
    let manager = StubLocationManager()
    XCTAssertEqual(locate(CoreLocationProvider(manager: manager, servicesEnabled: { false })), .servicesOff)
    XCTAssertEqual(manager.authorizationRequests, 0)
  }

  func testAPromptThatIsGrantedReturnsTheFix() {
    let manager = StubLocationManager()
    let provider = CoreLocationProvider(manager: manager, servicesEnabled: { true })
    manager.onRequestAuthorization = {
      manager.status = .authorizedWhenInUse
      provider.locationManagerDidChangeAuthorization(manager)
    }
    manager.onRequestLocation = {
      provider.locationManager(manager, didUpdateLocations: [self.fix(at: CLLocationCoordinate2D(latitude: 12.97194, longitude: 77.59369), accuracy: 35)])
    }
    XCTAssertEqual(locate(provider), .located(latitude: 12.97194, longitude: 77.59369, accuracyM: 35))
    XCTAssertEqual(manager.authorizationRequests, 1)
    XCTAssertEqual(manager.locationRequests, 1)
  }

  func testAPromptThatIsRefusedIsDenied() {
    let manager = StubLocationManager()
    let provider = CoreLocationProvider(manager: manager, servicesEnabled: { true })
    manager.onRequestAuthorization = {
      manager.status = .denied
      provider.locationManagerDidChangeAuthorization(manager)
    }
    XCTAssertEqual(locate(provider), .denied)
    XCTAssertEqual(manager.locationRequests, 0)
  }

  func testAnUnansweredPromptTimesOutAndTheNextCallStartsClean() {
    let manager = StubLocationManager()
    let provider = CoreLocationProvider(manager: manager, servicesEnabled: { true })
    XCTAssertEqual(locate(provider, deadlineMs: 200), .timedOut)
    manager.status = .denied
    XCTAssertEqual(locate(provider), .denied)
  }

  func testALateFixAfterATimeoutIsIgnored() {
    let manager = StubLocationManager()
    manager.status = .authorizedWhenInUse
    let provider = CoreLocationProvider(manager: manager, servicesEnabled: { true })
    XCTAssertEqual(locate(provider, deadlineMs: 200), .timedOut)
    let drained = expectation(description: "drain")
    DispatchQueue.main.async { drained.fulfill() }
    wait(for: [drained], timeout: 2)
    provider.locationManager(manager, didUpdateLocations: [fix(at: CLLocationCoordinate2D(latitude: 1, longitude: 1), accuracy: 10)])
    manager.onRequestLocation = { provider.locationManager(manager, didFailWithError: CLError(.locationUnknown)) }
    XCTAssertEqual(locate(provider), .unavailable)
  }

  func testAFailedFixIsUnavailable() {
    let manager = StubLocationManager()
    manager.status = .authorizedWhenInUse
    let provider = CoreLocationProvider(manager: manager, servicesEnabled: { true })
    manager.onRequestLocation = { provider.locationManager(manager, didFailWithError: CLError(.network)) }
    XCTAssertEqual(locate(provider), .unavailable)
  }

  func testAFixWithAnInvalidAccuracyIsUnavailable() {
    let manager = StubLocationManager()
    manager.status = .authorizedWhenInUse
    let provider = CoreLocationProvider(manager: manager, servicesEnabled: { true })
    manager.onRequestLocation = {
      provider.locationManager(manager, didUpdateLocations: [self.fix(at: CLLocationCoordinate2D(latitude: 1, longitude: 1), accuracy: -1)])
    }
    XCTAssertEqual(locate(provider), .unavailable)
  }

  func testACallOnTheMainThreadIsUnavailable() {
    let manager = StubLocationManager()
    manager.status = .authorizedWhenInUse
    XCTAssertEqual(CoreLocationProvider(manager: manager, servicesEnabled: { true }).locate(deadlineMs: 1_000), .unavailable)
    XCTAssertEqual(manager.locationRequests, 0)
  }
}
