import Dispatch
import Foundation
import AgentBrowserLogic

func deadlineChecks(_ c: Checker) {
  let fast: DeadlineOutcome<Int> = Deadline.wait(milliseconds: 1_000) { finish in finish(7) }
  if case .value(let value) = fast { c.equal("deadline: work that finishes returns its value", value, 7) } else {
    c.check("deadline: work that finishes returns its value", false, "timed out")
  }

  let start = Date()
  let hung: DeadlineOutcome<Int> = Deadline.wait(milliseconds: 150) { _ in }
  let elapsed = Date().timeIntervalSince(start)
  if case .timedOut = hung { c.check("deadline: work that never finishes times out", true) } else {
    c.check("deadline: work that never finishes times out", false)
  }
  c.check("deadline: the timeout comes near 150 ms", elapsed >= 0.14 && elapsed < 0.6, "elapsed \(elapsed) s")

  let late: DeadlineOutcome<Int> = Deadline.wait(milliseconds: 50) { finish in
    DispatchQueue.global().asyncAfter(deadline: .now() + .milliseconds(200)) { finish(1) }
  }
  if case .timedOut = late { c.check("deadline: a late completion loses to the timer", true) } else {
    c.check("deadline: a late completion loses to the timer", false)
  }
  Thread.sleep(forTimeInterval: 0.3)
  c.check("deadline: a late completion after the timeout does not crash", true)

  let twice: DeadlineOutcome<Int> = Deadline.wait(milliseconds: 1_000) { finish in
    finish(1)
    finish(2)
  }
  if case .value(let value) = twice { c.equal("deadline: the first completion wins", value, 1) } else {
    c.check("deadline: the first completion wins", false)
  }
}
