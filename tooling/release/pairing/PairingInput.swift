import Foundation

struct PairingInput {
  let url: URL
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
      let code = items.first(where: { $0.name == "code" })?.value,
      code.utf8.count == 8, code.allSatisfy({ "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".contains($0) })
    else { return nil }
    self.url = url
    self.code = code
  }

  func matches(_ labels: [String]) -> Bool {
    labels.contains { $0.utf8.elementsEqual(code.utf8) }
  }
}
