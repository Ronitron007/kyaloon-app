import Foundation

// Codable mirrors of the node 06 native types (agent-contracts@1, release 4, e13c35c, section 12).
// Swift names are camelCase. ContractCoding converts them to the snake_case JSON keys.
// The decoder ignores keys that phase A does not read.

public enum ActionStatus: String, Codable, Equatable {
  case ok
  case noEffect = "no_effect"
  case refusedUserControl = "refused_user_control"
  case notRun = "not_run"
  case commitBlocked = "commit_blocked"
  case scopeBlocked = "scope_blocked"
  case timeout
  case outcomeUnknown = "outcome_unknown"
  case aborted
}

/// One model action as JSON fields. Page actions keep every field, so node 13 can run them later.
public struct ActionPayload: Codable, Equatable {
  public var type: String
  public var targetId: String?
  public var url: String?
  public var index: Int?
  public var ref: Int?
  public var text: String?
  public var optionText: String?
  public var direction: String?
  public var screens: Double?
  public var textVisible: String?
  public var urlContains: String?
  public var refGone: Int?
  public var timeoutMs: Int?
  public var query: String?
  public var accept: Bool?
  public var expect: ExpectPayload?
  public var settle: String?

  public init(type: String, targetId: String? = nil, url: String? = nil, index: Int? = nil, ref: Int? = nil) {
    self.type = type
    self.targetId = targetId
    self.url = url
    self.index = index
    self.ref = ref
  }
}

public struct ExpectPayload: Codable, Equatable {
  public var kind: String
  public var value: String?
  public var ref: Int?
  public var text: String?
  public var delta: Int?
}

public struct ActionResult: Codable, Equatable {
  public var index: Int
  public var type: String
  public var ref: Int?
  public var targetId: String?
  public var status: ActionStatus
  public var reason: String?
  public var refHint: Int?
  public var detail: String?
  public var ms: Int?

  public init(index: Int, type: String, status: ActionStatus, reason: String? = nil, detail: String? = nil) {
    self.index = index
    self.type = type
    self.status = status
    self.reason = reason
    self.detail = detail
  }
}

public struct TabInfo: Codable, Equatable {
  public var index: Int
  public var count: Int
}

public struct Signals: Codable, Equatable {
  public var cartCount: Int?
  public var priceInr: Double?
  public var outOfStock: Bool?
  public var challenge: Bool?
  public var loginWall: Bool?
  public var otpPrompt: Bool?
  public var locationPrompt: Bool?
  public var appWall: Bool?

  public init(
    cartCount: Int? = nil, priceInr: Double? = nil, outOfStock: Bool? = nil, challenge: Bool? = nil,
    loginWall: Bool? = nil, otpPrompt: Bool? = nil, locationPrompt: Bool? = nil, appWall: Bool? = nil
  ) {
    self.cartCount = cartCount
    self.priceInr = priceInr
    self.outOfStock = outOfStock
    self.challenge = challenge
    self.loginWall = loginWall
    self.otpPrompt = otpPrompt
    self.locationPrompt = locationPrompt
    self.appWall = appWall
  }
}

public struct ObservationMeta: Codable, Equatable {
  public var format: Int = 2
  public var truncated: Bool = false
  public var omittedItems: Int = 0
  public var fallback: String?
}

public struct PageSnapshot: Codable, Equatable {
  public var observation: String
  public var stage: String
  public var url: String
  public var tab: TabInfo
  public var signals: Signals
  public var observationMeta: ObservationMeta
  public var withheld: String?
}

public struct StepTimings: Codable, Equatable {
  public var actMs: Int
  public var settleMs: Int
  public var observeMs: Int
  public var bridgeMs: Int?
}

public struct StepReply: Codable, Equatable {
  public var results: [ActionResult]
  public var page: PageSnapshot
  public var timings: StepTimings
  public var takeoverMs: Int?
  public var screenshotId: String?
}

public struct StepRequest: Codable, Equatable {
  public var taskId: String
  public var toolUseId: String
  public var actions: [ActionPayload]
  public var deadlineMs: Int
  public var rawActions: [String] = []

  private enum CodingKeys: String, CodingKey {
    case taskId, toolUseId, actions, deadlineMs
  }

  public init(taskId: String, toolUseId: String, actions: [ActionPayload], deadlineMs: Int, rawActions: [String] = []) {
    self.taskId = taskId
    self.toolUseId = toolUseId
    self.actions = actions
    self.deadlineMs = deadlineMs
    self.rawActions = rawActions
  }
}

public struct ObserveRequest: Codable, Equatable {
  public var taskId: String
  public var maxChars: Int
  public var deadlineMs: Int

  public init(taskId: String, maxChars: Int, deadlineMs: Int) {
    self.taskId = taskId
    self.maxChars = maxChars
    self.deadlineMs = deadlineMs
  }
}

public struct LoadUrlRequest: Codable, Equatable {
  public var taskId: String
  public var requestId: String
  public var url: String
  public var deadlineMs: Int

  public init(taskId: String, requestId: String, url: String, deadlineMs: Int) {
    self.taskId = taskId
    self.requestId = requestId
    self.url = url
    self.deadlineMs = deadlineMs
  }
}

public struct LoadUrlReply: Codable, Equatable {
  public var ok: Bool
  public var error: String?
  public var page: PageSnapshot
}

public struct CancelRequest: Codable, Equatable {
  public var taskId: String
  public var toolUseId: String

  public init(taskId: String, toolUseId: String) {
    self.taskId = taskId
    self.toolUseId = toolUseId
  }
}

public struct CancelReply: Codable, Equatable {
  public var state: String
}

public struct ClearTaskRequest: Codable, Equatable {
  public var taskId: String

  public init(taskId: String) {
    self.taskId = taskId
  }
}

public struct ClearTaskReply: Codable, Equatable {
  public var ok: Bool
}

public struct ConfigureTaskReply: Codable, Equatable {
  public var ok: Bool
  public var error: String?
}

public struct ContractRef: Codable, Equatable {
  public var name: String
  public var major: Int
  public var hash: String

  public init(name: String, major: Int, hash: String) {
    self.name = name
    self.major = major
    self.hash = hash
  }
}

/// The target fields that native code checks. TaskSpec keys are camelCase in the contract.
public struct TargetInfo: Codable, Equatable {
  public var targetId: String
  public var domain: String
  public var url: String
  public var scopeHosts: [String]
  public var policyMode: String

  public init(targetId: String, domain: String, url: String, scopeHosts: [String], policyMode: String) {
    self.targetId = targetId
    self.domain = domain
    self.url = url
    self.scopeHosts = scopeHosts
    self.policyMode = policyMode
  }
}

public struct TaskSpecInfo: Codable, Equatable {
  public var taskId: String
  public var targets: [TargetInfo]

  public init(taskId: String, targets: [TargetInfo]) {
    self.taskId = taskId
    self.targets = targets
  }
}

public struct NativeTaskContext: Codable, Equatable {
  public var taskId: String
  public var contracts: ContractRef
  public var executorId: String
  public var spec: TaskSpecInfo

  public init(taskId: String, contracts: ContractRef, executorId: String, spec: TaskSpecInfo) {
    self.taskId = taskId
    self.contracts = contracts
    self.executorId = executorId
    self.spec = spec
  }
}

/// The errors that reject a whole call. Node 21 maps them (spec section 3).
public enum BrowserError: String, Error, Equatable {
  case invalidCall = "invalid_call"
  case noRunningTask = "no_running_task"
  case busy
  case noView = "no_view"
}

public enum ContractCoding {
  public static func decoder() -> JSONDecoder {
    let decoder = JSONDecoder()
    decoder.keyDecodingStrategy = .convertFromSnakeCase
    return decoder
  }

  public static func encoder() -> JSONEncoder {
    let encoder = JSONEncoder()
    encoder.keyEncodingStrategy = .convertToSnakeCase
    encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
    return encoder
  }

  /// Decodes one request. Any failure is `invalid_call`.
  public static func decode<T: Decodable>(_ type: T.Type, from json: String) throws -> T {
    do {
      return try decoder().decode(type, from: Data(json.utf8))
    } catch {
      throw BrowserError.invalidCall
    }
  }

  public static func decodeStep(_ json: String) throws -> StepRequest {
    var request = try decode(StepRequest.self, from: json)
    guard let root = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any],
          let actions = root["actions"] as? [[String: Any]], actions.count == request.actions.count else {
      throw BrowserError.invalidCall
    }
    request.rawActions = try actions.map { action in
      guard let data = try? JSONSerialization.data(withJSONObject: action, options: [.sortedKeys, .withoutEscapingSlashes]),
            let text = String(data: data, encoding: .utf8) else { throw BrowserError.invalidCall }
      return text
    }
    return request
  }

  public static func encode<T: Encodable>(_ value: T) -> String {
    guard let data = try? encoder().encode(value), let text = String(data: data, encoding: .utf8) else {
      return "null"
    }
    return text
  }
}
