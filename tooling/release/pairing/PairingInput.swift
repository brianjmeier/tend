import Foundation

enum BoardArrival {
  case visible, refused, timedOut
}

// The offer vanishes before dialing, sealing and admission. Give those the
// same connection budget as the peer, but stop on a terminal refusal.
func waitForBoard(
  now: () -> TimeInterval = { ProcessInfo.processInfo.systemUptime },
  visibleWithin: (TimeInterval) -> Bool,
  refused: () -> Bool
) -> BoardArrival {
  let deadline = now() + 75
  while true {
    let left = deadline - now()
    if left <= 0 { return .timedOut }
    if visibleWithin(min(3, left)) { return .visible }
    if refused() { return .refused }
  }
}

struct PairingInput {
  let url: URL
  let health: URL
  private let code: String

  init?(_ text: String) {
    guard let url = URL(string: text), url.absoluteString.utf8.elementsEqual(text.utf8),
      let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
      parts.scheme == "tend", parts.host == "pair", parts.path.isEmpty,
      parts.user == nil, parts.password == nil, parts.port == nil, parts.fragment == nil,
      let items = parts.queryItems, items.count == 4,
      Set(items.map(\.name)) == Set(["relay", "route", "code", "seal"]),
      items.allSatisfy({ $0.value?.isEmpty == false }),
      let relay = items.first(where: { $0.name == "relay" })?.value,
      let port = URLComponents(string: relay)?.port, (1...65535).contains(port),
      relay == "http://127.0.0.1:\(port)",
      let health = URL(string: relay + "/health"),
      let code = items.first(where: { $0.name == "code" })?.value,
      code.utf8.count == 8, code.allSatisfy({ "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".contains($0) })
    else { return nil }
    self.url = url
    self.health = health
    self.code = code
  }

  static func ready(_ data: Data) -> Bool {
    struct Health: Decodable {
      let relay: String
      let routes: Int
    }
    guard let status = try? JSONDecoder().decode(Health.self, from: data) else { return false }
    return status.relay == "tend" && status.routes == 1
  }

  func matches(_ labels: [String]) -> Bool {
    labels.contains { $0.utf8.elementsEqual(code.utf8) }
  }
}
