import Foundation

struct TendPin: Codable, Equatable {
  let id: String
  let name: String
}

struct TendShareItem: Codable, Equatable {
  let id: String
  let text: String
}

struct TendPreferences: Codable, Equatable {
  var pin: TendPin?
  var bubble: Bool
  var push: Bool

  static let empty = TendPreferences(pin: nil, bubble: false, push: false)
}

struct TendRefusal: Error, CustomStringConvertible {
  let description: String
}

enum TendShared {
  static let groupKey = "TendAppGroup"
  static let longestShare = 32768
  static let mostShares = 64

  static func groupFolder() -> URL? {
    guard let group = Bundle.main.object(forInfoDictionaryKey: groupKey) as? String, !group.isEmpty else { return nil }
    return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
  }

  static func preferences(in folder: URL) -> TendCoordinatedFile<TendPreferences> {
    TendCoordinatedFile(url: folder.appendingPathComponent("surface/preferences.json"), empty: .empty)
  }

  static func shares(in folder: URL) -> TendCoordinatedFile<[TendShareItem]> {
    TendCoordinatedFile(url: folder.appendingPathComponent("surface/shares.json"), empty: [])
  }

  static func isShareable(_ text: String) -> Bool {
    !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && text.utf16.count <= longestShare
  }

  static func enqueue(_ text: String, into shares: TendCoordinatedFile<[TendShareItem]>) throws -> TendShareItem {
    guard isShareable(text) else { throw TendRefusal(description: "Tend takes from 1 to \(longestShare) characters") }
    let item = TendShareItem(id: UUID().uuidString.lowercased(), text: text)
    try shares.update { queue in
      guard queue.count < mostShares else { throw TendRefusal(description: "Tend already holds \(mostShares) shares: open Tend to send them") }
      queue.append(item)
    }
    return item
  }
}

// Shared by the app and its extensions, which run as separate processes: every read and write is coordinated.
final class TendCoordinatedFile<Value: Codable> {
  private let url: URL
  private let empty: Value

  init(url: URL, empty: Value) {
    self.url = url
    self.empty = empty
  }

  func read() -> Value {
    var value = empty
    var failure: NSError?
    NSFileCoordinator(filePresenter: nil).coordinate(readingItemAt: url, options: [], error: &failure) { at in
      value = decoded(at)
    }
    return value
  }

  @discardableResult
  func update(_ change: (inout Value) throws -> Void) throws -> Value {
    var result = empty
    var failure: NSError?
    var thrown: Error?
    NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: .forMerging, error: &failure) { at in
      do {
        var value = decoded(at)
        try change(&value)
        try FileManager.default.createDirectory(at: at.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(value).write(to: at, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        result = value
      } catch {
        thrown = error
      }
    }
    if let failure { throw failure }
    if let thrown { throw thrown }
    return result
  }

  private func decoded(_ at: URL) -> Value {
    guard let data = try? Data(contentsOf: at), let value = try? JSONDecoder().decode(Value.self, from: data) else { return empty }
    return value
  }
}
