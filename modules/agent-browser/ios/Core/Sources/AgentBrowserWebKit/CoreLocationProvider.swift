#if canImport(UIKit) && canImport(CoreLocation)
import CoreLocation
import Foundation
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

public final class CoreLocationProvider: NSObject, LocationProvider, CLLocationManagerDelegate {
  private let manager: CLLocationManager
  private let servicesEnabled: () -> Bool
  private var pending: ((LocationFix) -> Void)?
  private var requested = false

  public init(manager: CLLocationManager = CLLocationManager(), servicesEnabled: @escaping () -> Bool = CLLocationManager.locationServicesEnabled) {
    self.manager = manager
    self.servicesEnabled = servicesEnabled
    super.init()
    manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    manager.delegate = self
  }

  public func locate(deadlineMs: Int) -> LocationFix {
    guard !Thread.isMainThread else { return .unavailable }
    guard servicesEnabled() else { return .servicesOff }
    let outcome: DeadlineOutcome<LocationFix> = Deadline.wait(milliseconds: deadlineMs) { finish in
      DispatchQueue.main.async { self.start(finish) }
    }
    switch outcome {
    case .value(let fix):
      return fix
    case .timedOut:
      DispatchQueue.main.async { self.finish(with: nil) }
      return .timedOut
    }
  }

  private func start(_ finish: @escaping (LocationFix) -> Void) {
    self.finish(with: .unavailable)
    pending = finish
    advance()
  }

  private func advance() {
    guard pending != nil else { return }
    switch manager.authorizationStatus {
    case .notDetermined:
      manager.requestWhenInUseAuthorization()
    case .denied:
      finish(with: .denied)
    case .restricted:
      finish(with: .restricted)
    case .authorizedWhenInUse, .authorizedAlways:
      guard !requested else { return }
      requested = true
      manager.requestLocation()
    @unknown default:
      finish(with: .unavailable)
    }
  }

  private func finish(with fix: LocationFix?) {
    let waiting = pending
    pending = nil
    requested = false
    if let fix { waiting?(fix) }
  }

  public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    advance()
  }

  public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard pending != nil else { return }
    guard let last = locations.last, last.horizontalAccuracy >= 0 else { return finish(with: .unavailable) }
    finish(with: .located(latitude: last.coordinate.latitude, longitude: last.coordinate.longitude, accuracyM: last.horizontalAccuracy))
  }

  public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    guard pending != nil else { return }
    finish(with: (error as? CLError)?.code == .denied ? .denied : .unavailable)
  }
}
#endif
