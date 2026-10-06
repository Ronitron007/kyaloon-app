import Foundation
import AgentBrowserLogic

let repoRoot = URL(fileURLWithPath: #filePath)
  .deletingLastPathComponent()
  .deletingLastPathComponent()
  .deletingLastPathComponent()
  .deletingLastPathComponent()
  .deletingLastPathComponent()
  .deletingLastPathComponent()
  .deletingLastPathComponent()

func mirrorFixtureChecks(_ c: Checker) {
  let decoders: [String: (String) throws -> Void] = [
    "NativeTaskContext": { json in _ = try ContractCoding.decode(NativeTaskContext.self, from: json) },
    "LoadUrlRequest": { json in _ = try ContractCoding.decode(LoadUrlRequest.self, from: json) },
    "ObserveRequest": { json in _ = try ContractCoding.decode(ObserveRequest.self, from: json) },
    "StepRequest": { json in _ = try ContractCoding.decode(StepRequest.self, from: json) },
    "CancelRequest": { json in _ = try ContractCoding.decode(CancelRequest.self, from: json) },
    "ClearTaskRequest": { json in _ = try ContractCoding.decode(ClearTaskRequest.self, from: json) },
    "NativeAction": { json in _ = try ContractCoding.decode(ActionPayload.self, from: json) },
    "Action": { json in _ = try ContractCoding.decode(ActionPayload.self, from: json) },
  ]
  var decoded = 0
  for file in ["native.json", "browser-actions.json"] {
    let url = repoRoot.appendingPathComponent("src/agent/contracts/examples/\(file)")
    guard let data = try? Data(contentsOf: url),
          let fixtures = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
      c.check("mirror: \(file) is readable", false, url.path)
      continue
    }
    for fixture in fixtures {
      guard let schema = fixture["schema"] as? String, let decode = decoders[schema],
            fixture["valid"] as? Bool == true,
            let id = fixture["fixture_id"] as? String,
            let input = fixture["input"],
            let inputData = try? JSONSerialization.data(withJSONObject: input, options: [.fragmentsAllowed]),
            let json = String(data: inputData, encoding: .utf8) else { continue }
      do {
        try decode(json)
        decoded += 1
        c.check("mirror: \(id) decodes as \(schema)", true)
      } catch {
        c.check("mirror: \(id) decodes as \(schema)", false, "\(error)")
      }
    }
  }
  c.check("mirror: every valid request fixture was found", decoded >= 23, "decoded \(decoded)")
  c.equal("mirror: a request with no task_id is invalid_call",
          rejection { try ContractCoding.decode(ClearTaskRequest.self, from: "{}") }, .invalidCall)
}
