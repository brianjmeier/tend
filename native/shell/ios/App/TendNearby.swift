import Foundation
import Network

private let tendService = "_tend._tcp"
private let policyDenied: DNSServiceErrorType = -65570

final class TendNearby: @unchecked Sendable {
  static let shared = TendNearby()

  private let lock = NSLock()
  private let queue = DispatchQueue(label: "dev.tend.window.nearby")
  private var browser: NWBrowser?
  private var computers: [[String: Any]] = []
  private var denied = false

  private func held<T>(_ body: () -> T) -> T {
    lock.lock()
    defer { lock.unlock() }
    return body()
  }

  func look() -> [String: Any] {
    held {
      if browser == nil { browser = started() }
      return denied ? ["kind": "denied"] : ["kind": "searching", "computers": computers]
    }
  }

  func stop() {
    let stopped: NWBrowser? = held {
      let was = browser
      browser = nil
      computers = []
      denied = false
      return was
    }
    stopped?.cancel()
  }

  private func started() -> NWBrowser {
    let parameters = NWParameters.tcp
    parameters.includePeerToPeer = false
    let browser = NWBrowser(for: .bonjourWithTXTRecord(type: tendService, domain: nil), using: parameters)
    browser.stateUpdateHandler = { [weak self, weak browser] state in
      guard let self, let browser else { return }
      self.changed(state, of: browser)
    }
    browser.browseResultsChangedHandler = { [weak self, weak browser] results, _ in
      guard let self, let browser else { return }
      self.found(results, by: browser)
    }
    browser.start(queue: queue)
    return browser
  }

  private func changed(_ state: NWBrowser.State, of one: NWBrowser) {
    let failed: Bool = held {
      guard browser === one else { return false }
      switch state {
      case .ready:
        denied = false
        return false
      case .waiting(.dns(policyDenied)):
        denied = true
        computers = []
        return false
      case .failed:
        browser = nil
        computers = []
        return true
      default:
        return false
      }
    }
    if failed { one.cancel() }
  }

  private func found(_ results: Set<NWBrowser.Result>, by one: NWBrowser) {
    let listed = results.compactMap(Self.computer).sorted { ($0["name"] as? String ?? "") < ($1["name"] as? String ?? "") }
    held {
      guard browser === one else { return }
      computers = listed
    }
  }

  private static func computer(_ result: NWBrowser.Result) -> [String: Any]? {
    guard case let .service(service, _, _, _) = result.endpoint, case let .bonjour(record) = result.metadata else { return nil }
    guard let relay = record["relay"], let route = record["route"], let seal = record["seal"] else { return nil }
    let name = record["name"].flatMap { $0.isEmpty ? nil : $0 } ?? service
    return ["name": name, "relay": relay, "route": route, "seal": seal, "code": record["code"] == "1"]
  }
}
