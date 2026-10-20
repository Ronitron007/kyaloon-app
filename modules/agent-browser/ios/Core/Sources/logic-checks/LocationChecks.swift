import Foundation
import AgentBrowserLogic

final class FakeLocation: LocationProvider {
  var fix: LocationFix
  var onLocate: (() -> Void)?
  private(set) var deadlines: [Int] = []

  init(_ fix: LocationFix) {
    self.fix = fix
  }

  func locate(deadlineMs: Int) -> LocationFix {
    deadlines.append(deadlineMs)
    onLocate?()
    return fix
  }
}

func locationChecks(_ c: Checker) {
  let getLocation = ActionPayload(type: "get_location")
  let click = ActionPayload(type: "click", ref: 3)
  let bengaluru = LocationFix.located(latitude: 12.971_94, longitude: 77.593_69, accuracyM: 35.4)

  c.equal("location line: rounds to 3 decimals", LocationRead.line(latitude: 12.971_94, longitude: 77.593_69, accuracyM: 35.4), "lat=12.972 lon=77.594 accuracy_m=35")
  c.equal("location line: keeps the sign", LocationRead.line(latitude: -33.867_85, longitude: -151.207_32, accuracyM: 5), "lat=-33.868 lon=-151.207 accuracy_m=5")
  c.equal("location line: pads to 3 decimals", LocationRead.line(latitude: 28.6, longitude: 77, accuracyM: 100), "lat=28.600 lon=77.000 accuracy_m=100")
  c.equal("location line: a value that rounds to zero has no minus sign", LocationRead.line(latitude: -0.000_4, longitude: 0.000_4, accuracyM: 0), "lat=0.000 lon=0.000 accuracy_m=0")
  c.equal("location line: half a step rounds away from zero", LocationRead.line(latitude: 0.000_5, longitude: -0.000_5, accuracyM: 0.5), "lat=0.001 lon=-0.001 accuracy_m=1")
  c.equal("location line: an out-of-range latitude gives no line", LocationRead.line(latitude: 90.5, longitude: 0, accuracyM: 10), nil)
  c.equal("location line: a negative accuracy gives no line", LocationRead.line(latitude: 1, longitude: 1, accuracyM: -1), nil)
  c.equal("location line: NaN gives no line", LocationRead.line(latitude: .nan, longitude: 1, accuracyM: 10), nil)

  do {
    let location = FakeLocation(bengaluru)
    let reply = try Fixture.runner(location: location).step(Fixture.request([getLocation]))
    let expected = "lat=12.972 lon=77.594 accuracy_m=35"
    c.equal("get_location: a fix is ok", line(reply.results[0]), "ok//")
    c.equal("get_location: the provider gets the row deadline of 10 s", location.deadlines, [10_000])
    c.equal("get_location: the read renders as a location block",
            observationLine(reply.page, "[read] "), "[read] index=0 kind=location chars=\(expected.utf16.count)")
    c.equal("get_location: the block holds the rounded line", observationLines(reply.page).first { $0.hasPrefix("  text ") }, "  text \"\(expected)\"")
    let json = ContractCoding.encode(reply)
    c.check("get_location: the reply has no full-precision coordinate", !json.contains("12.971") && !json.contains("77.593"), json)
  } catch { c.check("get_location: fix", false, "\(error)") }

  do {
    let location = FakeLocation(bengaluru)
    _ = try Fixture.runner(location: location).step(Fixture.request([getLocation], deadlineMs: 3_000))
    c.equal("get_location: the provider deadline stays inside the step deadline", location.deadlines, [3_000])
  } catch { c.check("get_location: deadline", false, "\(error)") }

  for (fix, expected) in [
    (LocationFix.denied, "not_run/location_denied/"),
    (.restricted, "not_run/location_denied/restricted"),
    (.servicesOff, "not_run/location_denied/services_off"),
    (.unavailable, "no_effect/no_change/location_unavailable"),
    (.timedOut, "timeout/deadline/"),
    (.located(latitude: 120, longitude: 0, accuracyM: 10), "no_effect/no_change/location_unavailable"),
  ] {
    do {
      let runtime = FakeRuntime()
      let reply = try Fixture.runner(runtime: runtime, location: FakeLocation(fix)).step(Fixture.request([getLocation, click]))
      c.equal("get_location: \(fix) is \(expected)", line(reply.results[0]), expected)
      c.equal("get_location: \(fix) stops the batch", line(reply.results[1]), "not_run/after_failure/")
      c.equal("get_location: \(fix) has no read block", observationLine(reply.page, "[read] "), nil)
      c.equal("get_location: \(fix) runs no page action", runtime.acted.count, 0)
    } catch { c.check("get_location: \(fix)", false, "\(error)") }
  }

  do {
    let runtime = FakeRuntime()
    let reply = try Fixture.runner(runtime: runtime, location: FakeLocation(bengaluru)).step(Fixture.request([getLocation, click]))
    c.equal("get_location: an ok fix lets the next action run", runtime.acted.map(\.type), ["click"])
    c.equal("get_location: the read keeps its action index", observationLine(reply.page, "[read] ")?.hasPrefix("[read] index=0 kind=location"), true)
  } catch { c.check("get_location: then click", false, "\(error)") }

  do {
    let runtime = FakeRuntime()
    let reply = try Fixture.runner(runtime: runtime).step(Fixture.request([getLocation]))
    c.equal("get_location: without a provider it is not_run not_sent phase_unavailable", line(reply.results[0]), "not_run/not_sent/phase_unavailable")
  } catch { c.check("get_location: no provider", false, "\(error)") }

  do {
    let clock = FakeClock()
    let activity = AppActivity()
    let location = FakeLocation(bengaluru)
    location.onLocate = { activity.set(active: false) }
    clock.onRead = { _ in if clock.pauses.count == 3 { activity.set(active: true) } }
    let reply = try Fixture.runner(clock: clock, activity: activity, location: location).step(Fixture.request([getLocation]))
    c.equal("get_location: a permission alert that ends before the deadline keeps the fix", line(reply.results[0]), "ok//")
    c.check("get_location: the wait polls at the poll interval", !clock.pauses.isEmpty && clock.pauses.allSatisfy { $0 == 100 }, "\(clock.pauses)")
  } catch { c.check("get_location: alert", false, "\(error)") }

  do {
    let activity = AppActivity()
    let location = FakeLocation(bengaluru)
    location.onLocate = { activity.set(active: false) }
    let reply = try Fixture.runner(activity: activity, location: location).step(Fixture.request([getLocation]))
    c.equal("get_location: an app that stays inactive to the deadline is outcome_unknown app_backgrounded", line(reply.results[0]), "outcome_unknown/app_backgrounded/")
    c.equal("get_location: no read block when the app went to the background", observationLine(reply.page, "[read] "), nil)
  } catch { c.check("get_location: background", false, "\(error)") }
}
