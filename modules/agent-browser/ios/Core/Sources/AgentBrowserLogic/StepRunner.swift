import Dispatch
import Foundation

/// Runs native calls in the order of spec section 4.1. Each call blocks the calling thread,
/// so the adapter calls it on a background queue.
public final class StepRunner {
  public static let navigateDeadlineMs = 30_000
  public static let backDeadlineMs = 15_000
  public static let pageActionDeadlineMs = 10_000

  private let driver: PageDriver
  private let runtime: PageRuntime
  public let mode: ModeState
  private let clock: MonotonicClock

  private let lock = NSLock()
  private var scope: TaskScope?
  private var occupant: Occupant?
  private var startedActions = 0
  private var cancelRequested = false

  private enum Occupant: Equatable {
    case step(toolUseId: String)
    case load
  }

  public init(driver: PageDriver, runtime: PageRuntime, mode: ModeState, clock: MonotonicClock) {
    self.driver = driver
    self.runtime = runtime
    self.mode = mode
    self.clock = clock
  }

  // MARK: Task

  /// Installs the task scope. It does not navigate. A second call replaces the task.
  public func configure(_ context: NativeTaskContext) -> ConfigureTaskReply {
    locked { scope = TaskScope(context: context) }
    return ConfigureTaskReply(ok: true, error: nil)
  }

  public func clear(_ request: ClearTaskRequest) -> ClearTaskReply {
    locked { if scope?.taskId == request.taskId { scope = nil } }
    return ClearTaskReply(ok: true)
  }

  // MARK: Calls

  public func observe(_ request: ObserveRequest) throws -> PageSnapshot {
    _ = try requireTask(request.taskId)
    return page()
  }

  /// Code-only load of a pinned target URL (node 06 section 12.1).
  public func loadUrl(_ request: LoadUrlRequest) throws -> LoadUrlReply {
    _ = try requireTask(request.taskId)
    guard (1_000...30_000).contains(request.deadlineMs) else { throw BrowserError.invalidCall }
    let scope = try begin(.load, taskId: request.taskId)
    defer { end() }
    if mode.mode == .user {
      return LoadUrlReply(ok: false, error: "user_control", page: page())
    }
    guard let url = URL(string: request.url), scope.targets.contains(where: { $0.url == request.url }),
          let host = url.host, scope.allows(host: host), !SitePolicy.isCheckoutRoute(url) else {
      return LoadUrlReply(ok: false, error: "scope_blocked", page: page())
    }
    switch driver.load(url, deadlineMs: request.deadlineMs) {
    case .finished: return LoadUrlReply(ok: true, error: nil, page: page())
    case .timedOut: return LoadUrlReply(ok: false, error: "timeout", page: page())
    case .failed, .noHistory: return LoadUrlReply(ok: false, error: "load_failed", page: page())
    case .processTerminated: return LoadUrlReply(ok: false, error: "process_terminated", page: page())
    }
  }

  public func cancel(_ request: CancelRequest) -> CancelReply {
    locked {
      guard occupant == .step(toolUseId: request.toolUseId) else { return CancelReply(state: "not_running") }
      cancelRequested = true
      return CancelReply(state: startedActions == 0 ? "cancelled_before_start" : "stopping_after_current")
    }
  }

  public func step(_ request: StepRequest) throws -> StepReply {
    _ = try requireTask(request.taskId)
    guard (1...4).contains(request.actions.count), (1_000...30_000).contains(request.deadlineMs),
          !request.toolUseId.isEmpty else { throw BrowserError.invalidCall }
    let scope = try begin(.step(toolUseId: request.toolUseId), taskId: request.taskId)
    defer { end() }

    let start = clock.nowMs()
    var results: [ActionResult] = []
    var actMs = 0
    var rest: (status: ActionStatus, reason: String)?

    for (index, action) in request.actions.enumerated() {
      if let rest {
        results.append(Self.echo(ActionResult(index: index, type: action.type, status: rest.status, reason: rest.reason), action))
        continue
      }
      if mode.mode == .user {
        results.append(Self.echo(ActionResult(index: index, type: action.type, status: .refusedUserControl, reason: "user_control"), action))
        rest = (.refusedUserControl, "user_control")
        continue
      }
      let remaining = request.deadlineMs - (clock.nowMs() - start)
      if remaining <= 0 && index > 0 {
        results.append(Self.echo(ActionResult(index: index, type: action.type, status: .notRun, reason: "after_failure", detail: "step_deadline"), action))
        rest = (.notRun, "after_failure")
        continue
      }
      guard beginAction() else {
        results.append(Self.echo(ActionResult(index: index, type: action.type, status: .aborted, reason: "user_stop"), action))
        rest = (.aborted, "user_stop")
        continue
      }
      let begun = clock.nowMs()
      var result = Self.echo(run(action, rawAction: request.rawActions[index], index: index, remainingMs: max(remaining, 1), scope: scope), action)
      result.ms = clock.nowMs() - begun
      actMs += result.ms ?? 0
      results.append(result)
      if result.status != .ok {
        rest = (.notRun, "after_failure")
      } else if ["navigate", "go_back", "switch_tab"].contains(action.type) {
        rest = (.notRun, "after_navigation")
      }
    }

    let observeStart = clock.nowMs()
    let snapshot = page()
    let timings = StepTimings(actMs: actMs, settleMs: 0, observeMs: clock.nowMs() - observeStart, bridgeMs: nil)
    return StepReply(results: results, page: snapshot, timings: timings, takeoverMs: nil, screenshotId: nil)
  }

  // MARK: Actions

  private func run(_ action: ActionPayload, rawAction: String, index: Int, remainingMs: Int, scope: TaskScope) -> ActionResult {
    switch action.type {
    case "navigate":
      let result: ActionResult
      switch PolicyGate.checkNavigate(targetId: action.targetId, url: action.url, scope: scope) {
      case .block(let status, let reason, let detail):
        result = ActionResult(index: index, type: action.type, status: status, reason: reason, detail: detail)
      case .allow:
        let url = URL(string: action.url ?? "")!
        result = loadResult(driver.load(url, deadlineMs: min(Self.navigateDeadlineMs, remainingMs)), index: index, type: action.type)
      }
      return result
    case "go_back":
      guard let back = driver.backURL() else {
        return ActionResult(index: index, type: action.type, status: .notRun, reason: "no_history")
      }
      if back.scheme?.lowercased() != "about" && !(back.host.map(scope.allows(host:)) ?? false) {
        return ActionResult(index: index, type: action.type, status: .scopeBlocked, reason: "host_outside_scope", detail: "back_target")
      }
      return loadResult(driver.goBack(deadlineMs: min(Self.backDeadlineMs, remainingMs)), index: index, type: action.type)
    case "switch_tab":
      guard let tab = action.index else {
        return ActionResult(index: index, type: action.type, status: .notRun, reason: "invalid_action")
      }
      return driver.switchTab(to: tab)
        ? ActionResult(index: index, type: action.type, status: .ok)
        : ActionResult(index: index, type: action.type, status: .notRun, reason: "tab_missing")
    default:
      let call = ActCall(index: index, action: action, rawAction: rawAction, refBase: driver.documentCounter * 100_000)
      switch runtime.act(call, deadlineMs: min(Self.pageActionDeadlineMs, remainingMs)) {
      case .value(let outcome):
        var result = ActionResult(index: index, type: action.type, status: outcome.status, reason: outcome.reason, detail: outcome.detail)
        result.refHint = outcome.refHint
        return result
      case .timedOut:
        return ActionResult(index: index, type: action.type, status: .outcomeUnknown, reason: "deadline")
      case .invalid:
        return ActionResult(index: index, type: action.type, status: .outcomeUnknown, reason: "invalid_result")
      case .notSent(let detail):
        return ActionResult(index: index, type: action.type, status: .notRun, reason: "not_sent", detail: detail)
      }
    }
  }

  /// Contract I04: each result carries the ref of its action, and the target_id of a navigate
  /// action, for every status. The check of a result against its call needs both.
  static func echo(_ result: ActionResult, _ action: ActionPayload) -> ActionResult {
    var echoed = result
    echoed.ref = action.ref
    echoed.targetId = action.type == "navigate" ? action.targetId : nil
    return echoed
  }

  private func loadResult(_ outcome: LoadOutcome, index: Int, type: String) -> ActionResult {
    switch outcome {
    case .finished: return ActionResult(index: index, type: type, status: .ok)
    case .timedOut: return ActionResult(index: index, type: type, status: .ok, detail: "load_incomplete")
    case .noHistory: return ActionResult(index: index, type: type, status: .notRun, reason: "no_history")
    case .failed: return ActionResult(index: index, type: type, status: .noEffect, reason: "no_change", detail: "load_failed")
    // The navigation may or may not have reached the server, so the outcome is unknown.
    case .processTerminated: return ActionResult(index: index, type: type, status: .outcomeUnknown, reason: "process_terminated")
    }
  }

  // MARK: State

  private func page() -> PageSnapshot {
    let facts = driver.currentPage()
    return mode.mode == .user ? ObservationBuilder.withheld(facts) : ObservationBuilder.snapshot(facts)
  }

  private func requireTask(_ taskId: String) throws -> TaskScope {
    guard let scope = locked({ scope }), scope.taskId == taskId else { throw BrowserError.noRunningTask }
    return scope
  }

  private func begin(_ claim: Occupant, taskId: String) throws -> TaskScope {
    try locked {
      guard occupant == nil else { throw BrowserError.busy }
      guard let scope, scope.taskId == taskId else { throw BrowserError.noRunningTask }
      occupant = claim
      startedActions = 0
      cancelRequested = false
      return scope
    }
  }

  private func end() {
    locked {
      occupant = nil
      cancelRequested = false
    }
  }

  private func beginAction() -> Bool {
    locked {
      if cancelRequested { return false }
      startedActions += 1
      return true
    }
  }

  private func locked<T>(_ body: () throws -> T) rethrows -> T {
    lock.lock()
    defer { lock.unlock() }
    return try body()
  }
}
