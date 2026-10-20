import Foundation
import AgentBrowserLogic

func bridgeChecks(_ c: Checker) {
  let runner = StepRunner(driver: FakeDriver(), runtime: UnavailableRuntime(), mode: ModeState(), clock: FakeClock())
  let bridge = BrowserBridge(runner: runner)

  let stepJSON = #"{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F","tool_use_id":"tu_1","actions":[{"type":"click","ref":3}],"deadline_ms":30000}"#
  c.equal("bridge: a step before configureTask is no_running_task", bridge.step(stepJSON), #"{"error":"no_running_task","ok":false}"#)
  c.equal("bridge: the real nat-context fixture configures the task", bridge.configureTask(natContextJSON), #"{"ok":true,"value":{"ok":true}}"#)
  c.check("bridge: a step after configureTask returns a reply", bridge.step(stepJSON).hasPrefix(#"{"ok":true,"value":{"page":"#))
  c.equal("bridge: bad JSON is invalid_call", bridge.step("{nope"), #"{"error":"invalid_call","ok":false}"#)
  c.equal("bridge: getMode carries the mode and the generation", bridge.getMode(), #"{"ok":true,"value":{"gen":0,"mode":"agent"}}"#)
  c.equal("bridge: a mode reply has the getMode format", BrowserBridge.modeReply(ModeStamp(mode: .agent, gen: 0)), bridge.getMode())
  c.equal("bridge: a user mode reply", BrowserBridge.modeReply(ModeStamp(mode: .user, gen: 1)), #"{"ok":true,"value":{"gen":1,"mode":"user"}}"#)
  c.equal("bridge: a mode change counts one generation", runner.mode.set(.user), ModeStamp(mode: .user, gen: 1))
  c.equal("bridge: a set to the same mode keeps the generation", runner.mode.set(.user), ModeStamp(mode: .user, gen: 1))
  c.equal("bridge: a second change counts the next generation", runner.mode.set(.agent), ModeStamp(mode: .agent, gen: 2))
  c.equal("bridge: getMode after two changes", bridge.getMode(), #"{"ok":true,"value":{"gen":2,"mode":"agent"}}"#)
  c.equal("bridge: cancel with no step", bridge.cancel(#"{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F","tool_use_id":"tu_9"}"#),
          #"{"ok":true,"value":{"state":"not_running"}}"#)
  c.equal("bridge: clearTask", bridge.clearTask(#"{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F"}"#), #"{"ok":true,"value":{"ok":true}}"#)

}
