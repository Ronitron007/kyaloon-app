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
  c.equal("bridge: getMode", bridge.getMode(), #"{"ok":true,"value":"agent"}"#)
  c.equal("bridge: a mode reply has the getMode format", BrowserBridge.modeReply(.agent), bridge.getMode())
  c.equal("bridge: a user mode reply", BrowserBridge.modeReply(.user), #"{"ok":true,"value":"user"}"#)
  c.equal("bridge: cancel with no step", bridge.cancel(#"{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F","tool_use_id":"tu_9"}"#),
          #"{"ok":true,"value":{"state":"not_running"}}"#)
  c.equal("bridge: clearTask", bridge.clearTask(#"{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F"}"#), #"{"ok":true,"value":{"ok":true}}"#)

}
