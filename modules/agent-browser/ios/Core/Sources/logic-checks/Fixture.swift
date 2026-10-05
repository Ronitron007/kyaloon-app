import Foundation
import AgentBrowserLogic

/// The node 06 fixture `nat-context` (examples/native.json), as the Worker sends it.
let natContextJSON = #"""
{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F","contracts":{"name":"agent-contracts","major":1,"hash":"sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"},"executor_id":"7c9e6679-7425-40de-944b-e07fc1f90ae7","spec":{"task_id":"task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F","created_at":"2026-10-04T08:05:00Z","identity":{"brand":"Example","name":"Example Whey 2 lb","form":"powder","strengthPerServing":24,"strengthUnit":"g","packQuantity":907,"packUnit":"g","asin":"B0EXAMPLE1"},"targets":[{"targetId":"t1","marketplace":"example","domain":"shop.example","url":"https://shop.example/p/whey","entry":"pdp","expectedPriceInr":2499,"priceSource":"live","observedAt":"2026-10-04T08:00:00Z","packMatch":"same_pack","availability":"in_stock","affiliateDecorated":false,"policyMode":"agent","scopeHosts":["shop.example","checkout.example"]}],"caps":{"quantity":1,"max_unit_price_inr":2873.85,"max_total_inr":5000,"max_steps":40,"max_active_minutes":15,"max_cost_usd":0.6}},"settings":{"max_total_inr":3000,"auto_pick_address":false,"auto_apply_coupon":false}}
"""#

enum Fixture {
  static let taskId = "task_01J9ZQ3W4X5Y6Z7A8B9C0D1E2F"
  static let targetURL = "https://blinkit.com/prn/whey/prid/1"

  static func context(scopeHosts: [String] = ["blinkit.com"]) -> NativeTaskContext {
    NativeTaskContext(
      taskId: taskId,
      contracts: ContractRef(name: "agent-contracts", major: 1, hash: "sha256:" + String(repeating: "d", count: 64)),
      executorId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
      spec: TaskSpecInfo(taskId: taskId, targets: [
        TargetInfo(targetId: "t1", domain: "blinkit.com", url: targetURL, scopeHosts: scopeHosts, policyMode: "agent"),
        TargetInfo(targetId: "t2", domain: "blinkit.com", url: "https://blinkit.com/checkout", scopeHosts: scopeHosts, policyMode: "agent"),
      ])
    )
  }

  static func request(_ actions: [ActionPayload], toolUseId: String = "tu_1", deadlineMs: Int = 30_000) -> StepRequest {
    StepRequest(taskId: taskId, toolUseId: toolUseId, actions: actions, deadlineMs: deadlineMs)
  }
}
