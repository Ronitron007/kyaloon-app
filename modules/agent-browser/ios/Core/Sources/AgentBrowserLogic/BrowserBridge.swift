import Foundation

public final class BrowserBridge {
  private let runner: StepRunner

  public init(runner: StepRunner) {
    self.runner = runner
  }

  public func configureTask(_ json: String) -> String {
    envelope { runner.configure(try ContractCoding.decode(NativeTaskContext.self, from: json)) }
  }

  public func loadUrl(_ json: String) -> String {
    envelope { try runner.loadUrl(try ContractCoding.decode(LoadUrlRequest.self, from: json)) }
  }

  public func observe(_ json: String) -> String {
    envelope { try runner.observe(try ContractCoding.decode(ObserveRequest.self, from: json)) }
  }

  public func step(_ json: String) -> String {
    envelope { try runner.step(try ContractCoding.decodeStep(json)) }
  }

  public func cancel(_ json: String) -> String {
    envelope { runner.cancel(try ContractCoding.decode(CancelRequest.self, from: json)) }
  }

  public func clearTask(_ json: String) -> String {
    envelope { runner.clear(try ContractCoding.decode(ClearTaskRequest.self, from: json)) }
  }

  public func getMode() -> String {
    envelope { runner.mode.stamp }
  }

  public func timeSignals(_ json: String) -> String {
    envelope { try runner.timeSignals(try ContractCoding.decode(SignalsTimingRequest.self, from: json)) }
  }

  public func readChore(_ presence: ChorePresence) -> String {
    envelope { try runner.readChore(presence) }
  }

  public static func error(_ code: BrowserError) -> String {
    ContractCoding.encode(ErrorEnvelope(ok: false, error: code.rawValue))
  }

  public static func modeReply(_ stamp: ModeStamp) -> String {
    ContractCoding.encode(OkEnvelope(ok: true, value: stamp))
  }

  private func envelope<T: Encodable>(_ body: () throws -> T) -> String {
    do {
      return ContractCoding.encode(OkEnvelope(ok: true, value: try body()))
    } catch let error as BrowserError {
      return Self.error(error)
    } catch {
      return Self.error(.invalidCall)
    }
  }
}

struct OkEnvelope<Value: Encodable>: Encodable {
  let ok: Bool
  let value: Value
}

struct ErrorEnvelope: Encodable {
  let ok: Bool
  let error: String
}
