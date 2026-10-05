import Foundation
import AgentBrowserLogic

func contractChecks(_ c: Checker) {
  let context = try? ContractCoding.decode(NativeTaskContext.self, from: natContextJSON)
  c.equal("contract: nat-context decodes task_id", context?.taskId, "task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F")
  c.equal("contract: nat-context decodes camelCase target fields", context?.spec.targets.first?.scopeHosts, ["shop.example", "checkout.example"])
  c.equal("contract: nat-context decodes executor_id", context?.executorId, "7c9e6679-7425-40de-944b-e07fc1f90ae7")
  c.equal("contract: bad JSON is invalid_call", rejection { try ContractCoding.decode(StepRequest.self, from: "{nope") }, .invalidCall)
  c.equal("contract: a missing field is invalid_call", rejection { try ContractCoding.decode(StepRequest.self, from: #"{"task_id":"x"}"#) }, .invalidCall)

  let newer = try? ContractCoding.decode(StepRequest.self, from: #"{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F","tool_use_id":"tu_1","actions":[{"type":"click","ref":3,"future_field":true}],"deadline_ms":30000,"future_top":{"a":1}}"#)
  c.equal("contract: unknown fields from a newer contract are ignored", newer?.actions.first?.ref, 3)

  var result = ActionResult(index: 0, type: "navigate", status: .notRun, reason: "after_failure")
  result.targetId = "t1"
  c.equal("contract: a result encodes snake_case and omits empty fields",
          ContractCoding.encode(result), #"{"index":0,"reason":"after_failure","status":"not_run","target_id":"t1","type":"navigate"}"#)

  let request = try? ContractCoding.decode(StepRequest.self, from: #"{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F","tool_use_id":"tu_1","actions":[{"type":"wait_for","text_visible":"OTP","timeout_ms":3000},{"type":"click","ref":7,"expect":{"kind":"url_contains","value":"/cart"}}],"deadline_ms":30000}"#)
  c.equal("contract: snake_case action fields decode", request?.actions.first?.textVisible, "OTP")
  c.equal("contract: an expect decodes", request?.actions.last?.expect?.value, "/cart")
  c.equal("contract: a page action encodes back to snake_case",
          request.map { ContractCoding.encode($0.actions[0]) }, #"{"text_visible":"OTP","timeout_ms":3000,"type":"wait_for"}"#)
}

func rejection<T>(_ body: () throws -> T) -> BrowserError? {
  do {
    _ = try body()
    return nil
  } catch {
    return error as? BrowserError
  }
}
