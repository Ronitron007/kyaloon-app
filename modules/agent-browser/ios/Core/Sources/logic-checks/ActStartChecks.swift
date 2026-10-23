import Foundation
import AgentBrowserLogic

func actStartChecks(_ c: Checker) {
  callTrackChecks(c)
  actStartStepChecks(c)
}

private func cut(_ track: CallTrack) -> RuntimeReply<ActOutcome> {
  track.reach.cutByDialog()
}

func callTrackChecks(_ c: Checker) {
  let dialogOpen = RuntimeReply<ActOutcome>.notSent(detail: "dialog_open")

  var act = CallTrack(acknowledges: true)
  c.equal("act start: an act that a dialog cuts before the send is not sent", cut(act), dialogOpen)
  act.acknowledged()
  c.equal("act start: a start ack before the send changes nothing", act.reach, .notSent)
  act.sent()
  c.equal("act start: an act sent with no start ack is queued", act.reach, .queued)
  c.equal("act start: a queued act that a dialog cuts is not run, so it cannot be ok", cut(act), dialogOpen)
  act.acknowledged()
  c.equal("act start: an act with a start ack that a dialog cuts keeps the U2.2 rules", cut(act), .invalid)

  var observe = CallTrack(acknowledges: false)
  observe.sent()
  c.equal("act start: a call with no start ack counts as started once sent", cut(observe), .invalid)

  c.equal("act start: the late-start refusal of the runtime is not sent, detail late_start",
          ActStart.reply(ActOutcome(status: .notRun, reason: "not_sent", detail: "late_start")), .notSent(detail: "late_start"))
  c.equal("act start: another not_sent reply of the runtime stays a value",
          ActStart.reply(ActOutcome(status: .notRun, reason: "not_sent", detail: "phase_unavailable")), .value(ActOutcome(status: .notRun, reason: "not_sent", detail: "phase_unavailable")))
  c.equal("act start: not_after is the send time plus the start window", ActStart.notAfter(sentAtMs: 1_700_000_000_000) - 1_700_000_000_000, ActStart.windowMs)
}

func actStartStepChecks(_ c: Checker) {
  let removed = DialogFacts(kind: .alert, text: "Removed")
  let click = ActionPayload(type: "click", ref: 3)
  let getText = ActionPayload(type: "get_text")

  for (ack, reply, expected) in [
    ("no start ack", RuntimeReply<ActOutcome>.notSent(detail: "dialog_open"), "not_run/dialog_open/"),
    ("a start ack", .invalid, "ok//"),
  ] {
    do {
      let dialogs = FakeDialogs()
      dialogs.open(removeConfirm)
      let runtime = FakeRuntime()
      runtime.actReply = { _ in
        dialogs.open(removed)
        return reply
      }
      let result = try Fixture.runner(runtime: runtime, dialogs: dialogs).step(Fixture.request([answerDialog(true), click, getText]))
      c.equal("act start: a click after answer_dialog that an alert cuts, with \(ack), is \(expected)", result.results.map(line), ["ok//", expected, "not_run/after_dialog/"])
      c.equal("act start: the page after the cut click with \(ack) shows the alert", observationLine(result.page, "[dialog] "), #"[dialog] kind=alert text="Removed""#)
    } catch { c.check("act start: a click after answer_dialog with \(ack)", false, "\(error)") }
  }

  do {
    let runtime = FakeRuntime()
    runtime.outcome = .notSent(detail: ActStart.lateDetail)
    let result = try Fixture.runner(runtime: runtime, dialogs: FakeDialogs()).step(Fixture.request([click, getText]))
    c.equal("act start: a late start with no dialog is not_run unstable, and the rest is after_failure", result.results.map(line), ["not_run/unstable/late_start", "not_run/after_failure/"])
    c.equal("act start: the action after a late start makes no runtime call", runtime.calls.count, 1)
  } catch { c.check("act start: a late start", false, "\(error)") }

  do {
    let dialogs = FakeDialogs()
    let runtime = FakeRuntime()
    runtime.actReply = { _ in
      dialogs.open(removed)
      return .notSent(detail: ActStart.lateDetail)
    }
    let result = try Fixture.runner(runtime: runtime, dialogs: dialogs).step(Fixture.request([click, getText]))
    c.equal("act start: a late start with a held dialog is not_run dialog_open, and the rest is after_dialog", result.results.map(line), ["not_run/dialog_open/", "not_run/after_dialog/"])
  } catch { c.check("act start: a late start with a dialog", false, "\(error)") }
}
