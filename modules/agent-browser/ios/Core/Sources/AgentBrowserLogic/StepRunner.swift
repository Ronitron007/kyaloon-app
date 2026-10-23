import Dispatch
import Foundation

public final class StepRunner {
  private static let pageActions: Set<String> = [
    "get_text", "get_readable", "find_elements", "get_page_info", "extract",
    "click", "input_text", "select_option", "hover", "press_key",
    "scroll", "scroll_to_text", "scroll_and_collect", "wait_for",
  ]
  private static let blockedByDialog = pageActions.union(["execute_js"])
  private static let highlighted: Set<String> = ["click", "input_text", "select_option", "hover"]
  private static let targetEchoTypes: Set<String> = ["navigate", "new_tab"]
  private static let settleMarginMs = RuntimeSettings.bridgeMarginMs
  private static let replyFrameBytes = #"{"page":,"results":,"timings":}"#.utf8.count
  private static let observePlaceholderMs = 1_000_000
  private static let scriptCapMs = 45_000

  private let driver: PageDriver
  private let runtime: PageRuntime
  public let mode: ModeState
  private let clock: MonotonicClock
  public let settings: RuntimeSettings
  public let activity: AppActivity
  private let location: LocationProvider?
  private let dialogs: DialogPort?
  private let tabs: TabPort?
  private let scripts: ScriptPort?
  private let onHighlight: ((PageRect) -> Void)?

  private let lock = NSLock()
  private var scope: TaskScope?
  private var occupant: Occupant?
  private var startedActions = 0
  private var cancelRequested = false
  private var silence: (sinceMs: Int, document: Int)?
  private var lastStage: (document: Int, stage: String)?

  private enum Occupant: Equatable {
    case step(toolUseId: String)
    case load
    case observe
    case timing
  }

  private struct Stop {
    let status: ActionStatus
    let reason: String
    var detail: String? = nil

    static let afterFailure = Stop(status: .notRun, reason: "after_failure")
    static let afterNavigation = Stop(status: .notRun, reason: "after_navigation")
    static let afterStageChange = Stop(status: .notRun, reason: "after_stage_change")
    static let afterDialog = Stop(status: .notRun, reason: "after_dialog")
    static let afterNewTab = Stop(status: .notRun, reason: "after_new_tab")
    static let appBackground = Stop(status: .notRun, reason: "after_failure", detail: "app_background")
  }

  private struct StepRun {
    let end: Int
    var observeEnd: Int
    var actMs = 0
    var settleMs = 0
    var reads: [IndexedRead] = []
    var results: [ActionResult] = []
    var stop: Stop?

    init(start: Int, deadlineMs: Int) {
      end = start + deadlineMs
      observeEnd = end
    }
  }

  private struct Acted {
    var result: ActionResult
    var before: ActBefore? = nil
    var read: ActRead? = nil
    var navigated = false
  }

  private enum SettleEnd {
    case answered(SettleOutcome)
    case deadline
    case unanswered
  }

  public init(
    driver: PageDriver,
    runtime: PageRuntime,
    mode: ModeState,
    clock: MonotonicClock,
    settings: RuntimeSettings = .standard,
    activity: AppActivity = AppActivity(),
    location: LocationProvider? = nil,
    dialogs: DialogPort? = nil,
    tabs: TabPort? = nil,
    scripts: ScriptPort? = nil,
    onHighlight: ((PageRect) -> Void)? = nil
  ) {
    self.driver = driver
    self.runtime = runtime
    self.mode = mode
    self.clock = clock
    self.settings = settings
    self.activity = activity
    self.location = location
    self.dialogs = dialogs
    self.tabs = tabs
    self.scripts = scripts
    self.onHighlight = onHighlight
  }

  public func configure(_ context: NativeTaskContext) -> ConfigureTaskReply {
    locked { scope = TaskScope(context: context) }
    return ConfigureTaskReply(ok: true, error: nil)
  }

  public func clear(_ request: ClearTaskRequest) -> ClearTaskReply {
    let cleared = locked { () -> Bool in
      guard scope?.taskId == request.taskId else { return false }
      scope = nil
      return true
    }
    if cleared { dialogs?.endAll() }
    return ClearTaskReply(ok: true)
  }

  public func observe(_ request: ObserveRequest) throws -> PageSnapshot {
    _ = try begin(.observe, taskId: request.taskId)
    defer { end() }
    return page(deadlineMs: min(settings.readCallMs, request.deadlineMs))
  }

  public func loadUrl(_ request: LoadUrlRequest) throws -> LoadUrlReply {
    _ = try requireTask(request.taskId)
    guard (1_000...30_000).contains(request.deadlineMs) else { throw BrowserError.invalidCall }
    let scope = try begin(.load, taskId: request.taskId)
    defer { end() }
    let started = clock.nowMs()
    func reply(ok: Bool, error: String?) -> LoadUrlReply {
      LoadUrlReply(ok: ok, error: error, page: page(deadlineMs: min(settings.readCallMs, request.deadlineMs - (clock.nowMs() - started))))
    }
    if mode.mode == .user {
      return reply(ok: false, error: "user_control")
    }
    guard let url = URL(string: request.url), scope.targets.contains(where: { $0.url == request.url }),
          let host = url.host, scope.allows(host: host), !SitePolicy.isCheckoutRoute(url) else {
      return reply(ok: false, error: "scope_blocked")
    }
    switch driver.load(url, deadlineMs: request.deadlineMs) {
    case .finished: return reply(ok: true, error: nil)
    case .timedOut: return reply(ok: false, error: "timeout")
    case .failed, .noHistory: return reply(ok: false, error: "load_failed")
    case .processTerminated: return reply(ok: false, error: "process_terminated")
    }
  }

  public func popupDecision(for url: URL?) -> PopupDecision {
    PopupGate.check(url: url, scope: locked { scope }, mode: mode.mode)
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

    var run = StepRun(start: clock.nowMs(), deadlineMs: request.deadlineMs)
    for (index, action) in request.actions.enumerated() {
      let result: ActionResult
      if let stop = run.stop {
        result = ActionResult(index: index, type: action.type, status: stop.status, reason: stop.reason, detail: stop.detail)
      } else if mode.mode == .user {
        result = ActionResult(index: index, type: action.type, status: .refusedUserControl, reason: "user_control")
        run.stop = Stop(status: .refusedUserControl, reason: "user_control")
      } else if run.end <= clock.nowMs() && index > 0 {
        result = ActionResult(index: index, type: action.type, status: .notRun, reason: "after_failure", detail: "step_deadline")
        run.stop = .afterFailure
      } else if !activity.isActive {
        result = ActionResult(index: index, type: action.type, status: .notRun, reason: "not_sent", detail: "app_background")
        run.stop = .appBackground
      } else if !beginAction() {
        result = ActionResult(index: index, type: action.type, status: .aborted, reason: "user_stop")
        run.stop = Stop(status: .aborted, reason: "user_stop")
      } else {
        result = perform(action, rawAction: request.rawActions[index], index: index, scope: scope, run: &run)
      }
      run.results.append(Self.echo(result, action))
    }

    let observeStart = clock.nowMs()
    let placeholder = StepTimings(actMs: run.actMs, settleMs: run.settleMs, observeMs: Self.observePlaceholderMs, bridgeMs: nil)
    let reserve = Self.replyFrameBytes + ContractCoding.encode(run.results).utf8.count + ContractCoding.encode(placeholder).utf8.count
    let snapshot = page(reads: run.reads, deadlineMs: min(settings.readCallMs, run.observeEnd - observeStart), reserveBytes: reserve)
    let timings = StepTimings(actMs: run.actMs, settleMs: run.settleMs, observeMs: clock.nowMs() - observeStart, bridgeMs: nil)
    return StepReply(results: run.results, page: snapshot, timings: timings, takeoverMs: nil, screenshotId: nil)
  }

  public func timeSignals(_ request: SignalsTimingRequest) throws -> SignalsTiming {
    guard (1...10_000).contains(request.count) else { throw BrowserError.invalidCall }
    try locked {
      guard occupant == nil else { throw BrowserError.busy }
      occupant = .timing
    }
    defer { end() }
    var sampleMs: [Double] = []
    var notValues = 0
    for _ in 0..<request.count {
      let started = DispatchTime.now().uptimeNanoseconds
      let reply = runtime.signals(deadlineMs: settings.readCallMs)
      let micros = (DispatchTime.now().uptimeNanoseconds - started) / 1_000
      if case .value = reply {
        sampleMs.append(Double(micros) / 1_000)
      } else {
        notValues += 1
      }
    }
    return SignalsTiming.summarize(count: request.count, notValues: notValues, sampleMs: sampleMs)
  }

  public func readChore(_ presence: ChorePresence) throws -> ChoreRead {
    guard !dialogHeld, case .value(let facts) = runtime.chore(ChoreCall(paymentHosts: SitePolicy.paymentHostSuffixes), deadlineMs: settings.readCallMs) else {
      throw BrowserError.noRuntime
    }
    return ChoreRead(facts: facts, presence: presence)
  }

  private func perform(_ action: ActionPayload, rawAction: String, index: Int, scope: TaskScope, run: inout StepRun) -> ActionResult {
    guard let row = ActionRegistry.row(action.type) else {
      run.stop = .afterFailure
      return ActionResult(index: index, type: action.type, status: .notRun, reason: "invalid_action", detail: "action_type")
    }
    let heldBefore = dialogs?.activeDialog()
    if heldBefore != nil, Self.blockedByDialog.contains(action.type) {
      run.stop = .afterFailure
      return ActionResult(index: index, type: action.type, status: .notRun, reason: "dialog_open")
    }
    let tabsBefore = driver.currentPage().tabCount
    func popupOpened() -> Bool {
      action.type != "new_tab" && driver.currentPage().tabCount > tabsBefore
    }
    let guardsCheckout = action.type == "execute_js" && scripts != nil
    var checkoutBlocked = false
    var acted: Acted
    var stageChanged = false
    var popped: Bool
    do {
      if guardsCheckout { driver.beginCheckoutGuard() }
      defer { if guardsCheckout { checkoutBlocked = driver.endCheckoutGuard() } }
      let begun = clock.nowMs()
      acted = act(action, row: row, rawAction: rawAction, index: index, scope: scope, endMs: run.end)
      acted.result.ms = clock.nowMs() - begun
      run.actMs += acted.result.ms ?? 0

      popped = popupOpened()
      if !popped, acted.result.status == .ok, row.settle == .auto, action.settle != "skip", !dialogOpened(since: heldBefore) {
        let settled = settle(rawAction: rawAction, before: acted.before, navigated: acted.navigated, run: &run)
        acted.navigated = acted.navigated || settled.navigated
        switch settled.end {
        case .answered(let outcome):
          switch outcome.result {
          case .expectFailed:
            acted.result.status = .noEffect
            acted.result.reason = "expect_failed"
          case .challenge:
            waitForChallenge(run: &run)
            acted.result.detail = "challenge_wait"
          case .ok:
            break
          }
          if let before = acted.before {
            stageChanged = outcome.stage != before.stage
          }
        case .deadline where action.expect != nil:
          acted.result.status = .outcomeUnknown
          acted.result.reason = "deadline"
        case .deadline, .unanswered:
          break
        }
        popped = popupOpened()
      }
    }
    if checkoutBlocked {
      var blocked = ActionResult(index: index, type: action.type, status: .commitBlocked, reason: "cart_cta", detail: "checkout_route")
      blocked.ms = acted.result.ms
      acted.result = blocked
    }

    if dialogOpened(since: heldBefore) {
      run.stop = .afterDialog
    } else if !activity.isActive {
      if acted.result.status != .notRun {
        var backgrounded = ActionResult(index: index, type: action.type, status: .outcomeUnknown, reason: "app_backgrounded")
        backgrounded.ms = acted.result.ms
        acted.result = backgrounded
      }
      run.stop = .appBackground
    } else if popped {
      run.stop = .afterNewTab
    } else if acted.navigated {
      run.stop = .afterNavigation
    } else if acted.result.status != .ok {
      run.stop = .afterFailure
    } else if row.navigation {
      run.stop = .afterNavigation
    } else if stageChanged {
      run.stop = .afterStageChange
    }
    if acted.result.status == .ok, row.readKind != nil, let read = acted.read {
      run.reads.append(IndexedRead(index: index, read: read))
    }
    return acted.result
  }

  private func act(_ action: ActionPayload, row: ActionRow, rawAction: String, index: Int, scope: TaskScope, endMs: Int) -> Acted {
    let deadline = max(min(row.defaultDeadlineMs, endMs - clock.nowMs()), 1)
    let documents = driver.documentCounter
    func loaded(_ outcome: LoadOutcome) -> Acted {
      Acted(result: loadResult(outcome, index: index, type: action.type), navigated: driver.documentCounter > documents)
    }
    func refused(_ status: ActionStatus, _ reason: String, _ detail: String? = nil) -> Acted {
      Acted(result: ActionResult(index: index, type: action.type, status: status, reason: reason, detail: detail))
    }
    func gated(_ open: (URL) -> Acted) -> Acted {
      switch PolicyGate.checkNavigate(targetId: action.targetId, url: action.url, scope: scope) {
      case .block(let status, let reason, let detail):
        return refused(status, reason, detail)
      case .allow:
        return open(URL(string: action.url ?? "")!)
      }
    }
    switch action.type {
    case "navigate":
      return gated { loaded(driver.load($0, deadlineMs: deadline)) }
    case "go_back", "go_forward":
      let back = action.type == "go_back"
      guard let target = back ? driver.backURL() : driver.forwardURL() else { return refused(.notRun, "no_history") }
      guard target.scheme?.lowercased() == "about" || target.host.map(scope.allows(host:)) == true else {
        return refused(.scopeBlocked, "host_outside_scope", back ? "back_target" : "forward_target")
      }
      return loaded(back ? driver.goBack(deadlineMs: deadline) : driver.goForward(deadlineMs: deadline))
    case "reload":
      guard let url = driver.currentPage().url else { return refused(.notRun, "no_history") }
      guard url.scheme?.lowercased() == "https" else { return refused(.scopeBlocked, "external_scheme", "scheme") }
      guard TabRecovery.mayReload(url) else { return refused(.notRun, "stage_not_allowed", "reload_checkout") }
      return loaded(driver.reload(deadlineMs: deadline))
    case "switch_tab":
      guard let tab = action.index else { return refused(.notRun, "invalid_action") }
      return driver.switchTab(to: tab) ? Acted(result: ActionResult(index: index, type: action.type, status: .ok)) : refused(.notRun, "tab_missing")
    case "new_tab":
      guard let tabs else { return refused(.notRun, "not_sent", "phase_unavailable") }
      func open(_ url: URL) -> Acted {
        switch tabs.openTab(url, deadlineMs: deadline) {
        case .atLimit: return refused(.notRun, "tab_limit")
        case .opened(let outcome): return loaded(outcome)
        }
      }
      return action.url == nil && action.targetId == nil ? open(TabRule.blank) : gated(open)
    case "close_tab":
      guard let tabs else { return refused(.notRun, "not_sent", "phase_unavailable") }
      guard let tab = action.index else { return refused(.notRun, "invalid_action") }
      switch tabs.closeTab(at: tab) {
      case .closed: return Acted(result: ActionResult(index: index, type: action.type, status: .ok))
      case .missing: return refused(.notRun, "tab_missing")
      case .lastTab: return refused(.notRun, "invalid_action")
      }
    case "list_tabs":
      guard let tabs else { return refused(.notRun, "not_sent", "phase_unavailable") }
      var acted = Acted(result: ActionResult(index: index, type: action.type, status: .ok))
      acted.read = ActRead(kind: TabRule.readKind, lines: TabRule.readLines(tabs.listTabs()))
      return acted
    case "get_location":
      guard let location else { return refused(.notRun, "not_sent", "phase_unavailable") }
      return locate(with: location, index: index, type: action.type, deadlineMs: deadline)
    case "execute_js":
      guard let scripts else { return refused(.notRun, "not_sent", "phase_unavailable") }
      return script(action, with: scripts, index: index, endMs: endMs)
    case "answer_dialog":
      guard let dialogs else { return refused(.notRun, "not_sent", "phase_unavailable") }
      guard let held = dialogs.activeDialog() else { return refused(.notRun, "no_dialog") }
      guard let accept = action.accept, let reply = DialogRule.reply(to: held.facts, accept: accept, text: action.text) else {
        return refused(.notRun, "invalid_action")
      }
      return dialogs.answer(held.token, with: reply) ? Acted(result: ActionResult(index: index, type: action.type, status: .ok)) : refused(.notRun, "no_dialog")
    case _ where Self.pageActions.contains(action.type):
      return pageAct(action, row: row, rawAction: rawAction, index: index, endMs: endMs)
    default:
      return refused(.notRun, "not_sent", "phase_unavailable")
    }
  }

  private func locate(with location: LocationProvider, index: Int, type: String, deadlineMs: Int) -> Acted {
    let end = clock.nowMs() + deadlineMs
    let fix = location.locate(deadlineMs: deadlineMs)
    while !activity.isActive, clock.nowMs() < end {
      clock.pause(ms: settings.pollMs)
    }
    func result(_ status: ActionStatus, _ reason: String? = nil, _ detail: String? = nil) -> Acted {
      Acted(result: ActionResult(index: index, type: type, status: status, reason: reason, detail: detail))
    }
    switch fix {
    case .located(let latitude, let longitude, let accuracyM):
      guard let line = LocationRead.line(latitude: latitude, longitude: longitude, accuracyM: accuracyM) else {
        return result(.noEffect, "no_change", "location_unavailable")
      }
      var acted = result(.ok)
      acted.read = ActRead(kind: LocationRead.kind, lines: [line])
      return acted
    case .denied: return result(.notRun, "location_denied")
    case .restricted: return result(.notRun, "location_denied", "restricted")
    case .servicesOff: return result(.notRun, "location_denied", "services_off")
    case .unavailable: return result(.noEffect, "no_change", "location_unavailable")
    case .timedOut: return result(.timeout, "deadline")
    }
  }

  private func script(_ action: ActionPayload, with scripts: ScriptPort, index: Int, endMs: Int) -> Acted {
    func result(_ status: ActionStatus, _ reason: String? = nil, _ detail: String? = nil, navigated: Bool = false) -> Acted {
      Acted(result: ActionResult(index: index, type: action.type, status: status, reason: reason, detail: detail), navigated: navigated)
    }
    guard let source = action.script, !source.isEmpty, let world = ScriptWorld(field: action.world) else {
      return result(.notRun, "invalid_action", "script_fields")
    }
    let documents = driver.documentCounter
    let probed = call(deadlineMs: min(settings.readCallMs, endMs - clock.nowMs())) {
      scripts.probe(ProbeCall(paymentHosts: SitePolicy.paymentHostSuffixes), deadlineMs: $0)
    }
    guard case .value(let probe) = probed else {
      return dialogHeld ? result(.notRun, "dialog_open") : result(.notRun, "stage_not_allowed", "probe_failed")
    }
    remember(stage: probe.stage, document: documents)
    if case .block(let status, let reason, let detail) = ScriptGate.check(stage: probe.stage, world: world, secretFocused: probe.secretFocused) {
      return result(status, reason, detail)
    }
    let left = min(Self.scriptCapMs, endMs - clock.nowMs())
    guard left > 0 else { return result(.outcomeUnknown, "deadline") }
    let reply = scripts.run(source, world: world, document: documents, href: probe.href, deadlineMs: left)
    let navigated = driver.documentCounter > documents
    let cutByDialog = dialogHeld
    switch reply {
    case .value(.returned(let json)):
      var acted = result(.ok, navigated: navigated)
      acted.read = ScriptRead.make(json)
      return acted
    case .value(.syntaxError):
      return result(.notRun, "invalid_action", "script_syntax", navigated: navigated)
    case .value(.threw):
      return result(.outcomeUnknown, "script_error", navigated: navigated)
    case .value(.navigated):
      return result(.outcomeUnknown, "invalid_result", "navigated", navigated: true)
    case .value(.documentChanged):
      return result(.notRun, "stage_not_allowed", "document_changed", navigated: navigated)
    case .notSent where cutByDialog:
      return result(.notRun, "dialog_open", navigated: navigated)
    case .timedOut where cutByDialog, .invalid where cutByDialog:
      return result(.outcomeUnknown, "script_error", "dialog_open", navigated: navigated)
    case .timedOut:
      return result(.outcomeUnknown, "deadline", navigated: navigated)
    case .invalid:
      return result(.outcomeUnknown, "script_error", navigated: navigated)
    case .notSent(let detail):
      return result(.notRun, "not_sent", detail, navigated: navigated)
    }
  }

  private func pageAct(_ action: ActionPayload, row: ActionRow, rawAction: String, index: Int, endMs: Int) -> Acted {
    let documents = driver.documentCounter
    let refBase = RefBase.of(document: documents)
    let targeted = action.ref != nil || action.selector != nil
    let deadline = min(row.defaultDeadlineMs, endMs - clock.nowMs())
    let reply = call(deadlineMs: deadline, { runtime.act(ActCall(index: index, rawAction: rawAction, refBase: refBase), deadlineMs: $0) })
    if let onHighlight, case .value(let outcome) = reply, outcome.status == .ok, driver.documentCounter == documents,
       Self.highlighted.contains(action.type) || (action.type == "press_key" && targeted) {
      let located = call(deadlineMs: min(settings.readCallMs, endMs - clock.nowMs()), { runtime.locate(LocateCall(rawAction: rawAction, refBase: refBase), deadlineMs: $0) })
      if case .value(.rect(let rect)) = located { onHighlight(rect) }
    }
    let navigated = driver.documentCounter > documents
    let cutByDialog = dialogHeld
    func result(_ status: ActionStatus, _ reason: String? = nil, _ detail: String? = nil) -> ActionResult {
      ActionResult(index: index, type: action.type, status: status, reason: reason, detail: detail)
    }
    switch reply {
    case .value(let outcome):
      remember(stage: outcome.before?.stage, document: documents)
      if outcome.status == .ok, row.readKind != nil, outcome.read?.kind != row.readKind {
        return Acted(result: result(.outcomeUnknown, "invalid_result"), navigated: navigated)
      }
      var acted = Acted(result: result(outcome.status, outcome.reason, outcome.detail), before: outcome.before, read: outcome.read, navigated: navigated)
      acted.result.refHint = outcome.refHint
      return acted
    case .notSent where cutByDialog:
      return Acted(result: result(.notRun, "dialog_open"), navigated: navigated)
    case .notSent(ActStart.lateDetail):
      return Acted(result: result(.notRun, "unstable", ActStart.lateDetail), navigated: navigated)
    case .timedOut where cutByDialog, .invalid where cutByDialog:
      return Acted(result: DialogRule.okNeedsReply(row) ? result(.notRun, "dialog_open") : result(.ok), navigated: navigated)
    case .timedOut where navigated && row.readKind == nil, .invalid where navigated && row.readKind == nil:
      return Acted(result: row.sideEffect ? result(.ok) : result(.timeout, "deadline"), navigated: true)
    case .timedOut:
      if tabIsDead() { return Acted(result: deadTab(index: index, type: action.type), navigated: navigated) }
      return Acted(result: result(row.sideEffect ? .outcomeUnknown : .timeout, "deadline"), navigated: navigated)
    case .invalid:
      return Acted(result: result(.outcomeUnknown, "invalid_result"), navigated: navigated)
    case .notSent(let detail):
      return Acted(result: result(.notRun, "not_sent", detail), navigated: navigated)
    }
  }

  private func settle(rawAction: String, before: ActBefore?, navigated: Bool, run: inout StepRun) -> (end: SettleEnd, navigated: Bool) {
    var afterNavigation = navigated
    for attempt in 0..<2 {
      let now = clock.nowMs()
      guard run.end > now else { return (.deadline, afterNavigation) }
      let fullCap = afterNavigation ? settings.settleCapAfterNavigationMs : settings.settleCapMs
      let cap = max(min(fullCap, run.end - now - Self.settleMarginMs), settings.pollMs)
      let documents = driver.documentCounter
      let settleCall = SettleCall(rawAction: rawAction, before: before, pollMs: settings.pollMs, quietMs: settings.quietMs, capMs: cap)
      let reply = call(deadlineMs: min(cap + Self.settleMarginMs, run.end - now), { runtime.settle(settleCall, deadlineMs: $0) })
      run.settleMs += clock.nowMs() - now
      let navigatedNow = driver.documentCounter > documents
      switch reply {
      case .value(let outcome):
        remember(stage: outcome.stage, document: documents)
        return (.answered(outcome), afterNavigation || navigatedNow)
      case .invalid where navigatedNow && attempt == 0, .timedOut where navigatedNow && attempt == 0:
        afterNavigation = true
      case .timedOut:
        return (.deadline, afterNavigation || navigatedNow)
      case .invalid:
        return (.unanswered, afterNavigation || navigatedNow)
      case .notSent:
        return (.unanswered, afterNavigation)
      }
    }
    return (.unanswered, afterNavigation)
  }

  private func waitForChallenge(run: inout StepRun) {
    let waitEnd = run.end + settings.challengeWaitMs
    run.observeEnd = max(run.observeEnd, waitEnd)
    let pollEnd = waitEnd - settings.readCallMs
    let started = clock.nowMs()
    var now = started
    var done = false
    while !done, now < pollEnd, activity.isActive {
      let documents = driver.documentCounter
      let reply = call(deadlineMs: min(settings.readCallMs, pollEnd - now), { runtime.signals(deadlineMs: $0) })
      switch reply {
      case .value(let signals) where signals.challenge != true:
        done = true
      case .notSent:
        done = true
      case .invalid where driver.documentCounter == documents:
        done = true
      case .value, .timedOut, .invalid:
        clock.pause(ms: settings.pollMs)
        now = clock.nowMs()
      }
    }
    run.settleMs += clock.nowMs() - started
  }

  private func call<Value>(deadlineMs: Int, _ body: (Int) -> RuntimeReply<Value>) -> RuntimeReply<Value> {
    let started = clock.nowMs()
    let document = driver.documentCounter
    let reply = body(max(deadlineMs, 1))
    if case .timedOut = reply, !dialogHeld {
      if silence?.document != document { silence = (started, document) }
    } else {
      silence = nil
    }
    return reply
  }

  private func tabIsDead() -> Bool {
    guard let silence, silence.document == driver.documentCounter else { return false }
    return clock.nowMs() - silence.sinceMs >= RecoverySettings.standard.deadTabLimitMs
  }

  private func deadTab(index: Int, type: String) -> ActionResult {
    let current = driver.currentPage().url
    let target = driver.lastCommittedGetURL().flatMap { TabRecovery.mayReload(current: current, target: $0) ? $0 : nil }
    let outcome = driver.recoverActiveTab(at: target)
    if outcome != .refused { silence = nil }
    let detail: String
    switch outcome {
    case .rebuilt: detail = "tab_rebuilt"
    case .closed: detail = "tab_closed"
    case .refused: detail = "tab_unresponsive"
    }
    return ActionResult(index: index, type: type, status: .outcomeUnknown, reason: "no_response", detail: detail)
  }

  static func echo(_ result: ActionResult, _ action: ActionPayload) -> ActionResult {
    var echoed = result
    echoed.ref = action.ref
    echoed.targetId = targetEchoTypes.contains(action.type) ? action.targetId : nil
    return echoed
  }

  private func loadResult(_ outcome: LoadOutcome, index: Int, type: String) -> ActionResult {
    switch outcome {
    case .finished: return ActionResult(index: index, type: type, status: .ok)
    case .timedOut: return ActionResult(index: index, type: type, status: .ok, detail: "load_incomplete")
    case .noHistory: return ActionResult(index: index, type: type, status: .notRun, reason: "no_history")
    case .failed: return ActionResult(index: index, type: type, status: .noEffect, reason: "no_change", detail: "load_failed")
    case .processTerminated: return ActionResult(index: index, type: type, status: .outcomeUnknown, reason: "process_terminated")
    }
  }

  private func page(reads: [IndexedRead] = [], deadlineMs: Int, reserveBytes: Int = 0) -> PageSnapshot {
    let facts = driver.currentPage()
    if mode.mode == .user { return ObservationBuilder.withheld(facts) }
    var limits = CompositionLimits.standard
    limits.replyBytes = max(limits.replyBytes - reserveBytes, 0)
    if let dialog = dialogPage(facts, reads: reads, limits: limits) { return dialog }
    let documents = driver.documentCounter
    if activity.isActive, !facts.terminated,
       case .value(let observed) = call(deadlineMs: deadlineMs, { runtime.observe(ObserveCall(refBase: RefBase.of(document: documents), paymentHosts: SitePolicy.paymentHostSuffixes), deadlineMs: $0) }) {
      remember(stage: observed.stage, document: documents)
      return ObservationComposer.compose(facts: facts, parts: observed, reads: reads, limits: limits)
    }
    if let dialog = dialogPage(facts, reads: reads, limits: limits) { return dialog }
    let parts = ObserveParts(stage: "unknown", content: .unavailable(facts.terminated ? "process_terminated" : "loading"))
    return ObservationComposer.compose(facts: facts, parts: parts, reads: reads, limits: limits)
  }

  private func dialogPage(_ facts: PageFacts, reads: [IndexedRead], limits: CompositionLimits) -> PageSnapshot? {
    guard let held = dialogs?.activeDialog() else { return nil }
    let stage = lastStage.flatMap { $0.document == driver.documentCounter ? $0.stage : nil } ?? "unknown"
    return ObservationComposer.compose(facts: facts, dialog: held.facts, stage: stage, reads: reads, limits: limits)
  }

  private var dialogHeld: Bool { dialogs?.activeDialog() != nil }

  private func dialogOpened(since before: HeldDialog?) -> Bool {
    guard let now = dialogs?.activeDialog() else { return false }
    return now.token != before?.token
  }

  private func remember(stage: String?, document: Int) {
    guard let stage else { return }
    lastStage = (document, stage)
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
