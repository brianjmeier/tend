import Foundation
import UniformTypeIdentifiers

struct TendPin: Codable, Equatable {
  let id: String
  let name: String
}

struct TendShareFile: Codable, Equatable {
  let key: String
  let name: String
  let mimeType: String
  let sizeBytes: Int
}

struct TendShareItem: Codable, Equatable {
  let id: String
  let text: String
  let files: [TendShareFile]

  private enum CodingKeys: String, CodingKey {
    case id, text, files
  }

  init(id: String, text: String, files: [TendShareFile]) {
    self.id = id
    self.text = text
    self.files = files
  }

  // Shares kept before files could be shared carry no files key, and must survive an update.
  init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    id = try container.decode(String.self, forKey: .id)
    text = try container.decode(String.self, forKey: .text)
    files = try container.decodeIfPresent([TendShareFile].self, forKey: .files) ?? []
  }

  var bytes: Int { files.reduce(0) { $0 + $1.sizeBytes } }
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
  static let mostFiles = 8
  static let largestShareBytes = 64 << 20
  static let largestQueueBytes = 256 << 20
  static let longestFileField = 255
  static let largestPiece = 262144
  static let fallbackName = "shared"
  static let fallbackMimeType = "application/octet-stream"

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

  static func incoming(in folder: URL) -> URL {
    folder.appendingPathComponent("surface/incoming", isDirectory: true)
  }

  static func stored(in folder: URL) -> URL {
    folder.appendingPathComponent("surface/files", isDirectory: true)
  }

  static func storedFile(_ file: TendShareFile, of item: TendShareItem, in folder: URL) -> URL {
    stored(in: folder).appendingPathComponent(item.id, isDirectory: true).appendingPathComponent(file.key)
  }

  static func isShareable(_ text: String) -> Bool {
    !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && text.utf16.count <= longestShare
  }

  static func enqueue(_ text: String, into shares: TendCoordinatedFile<[TendShareItem]>) throws -> TendShareItem {
    guard isShareable(text) else { throw TendRefusal(description: "Tend takes from 1 to \(longestShare) characters") }
    let item = TendShareItem(id: UUID().uuidString.lowercased(), text: text, files: [])
    try shares.update { queue in
      try admit(item, into: &queue)
      queue.append(item)
    }
    return item
  }

  // The caption and every file arrive together or not at all: the staged folder moves into place under the same coordinated write that adds the share.
  static func enqueue(_ text: String, staged: TendStaging, into shares: TendCoordinatedFile<[TendShareItem]>, in folder: URL) throws -> TendShareItem {
    guard text.utf16.count <= longestShare else { throw TendRefusal(description: "Tend takes at most \(longestShare) characters beside files") }
    guard !staged.files.isEmpty else { throw TendRefusal(description: "There is no file to keep.") }
    let item = TendShareItem(id: staged.id, text: text, files: staged.files)
    let target = stored(in: folder).appendingPathComponent(item.id, isDirectory: true)
    do {
      try shares.update { queue in
        try admit(item, into: &queue)
        try makePrivateFolder(stored(in: folder))
        try FileManager.default.moveItem(at: staged.folder, to: target)
        queue.append(item)
      }
    } catch {
      try? FileManager.default.removeItem(at: target)
      throw error
    }
    return item
  }

  private static func admit(_ item: TendShareItem, into queue: inout [TendShareItem]) throws {
    guard queue.count < mostShares else { throw TendRefusal(description: "Tend already holds \(mostShares) shares: open Tend to send them") }
    guard queue.reduce(item.bytes, { $0 + $1.bytes }) <= largestQueueBytes else { throw TendRefusal(description: "Tend already holds too many files: open Tend to send them") }
  }

  // Called inside the queue's coordinated write, so no share is admitted while its folder is judged.
  static func sweep(keeping queue: [TendShareItem], in folder: URL) throws {
    let root = stored(in: folder)
    let kept = Set(queue.map(\.id))
    let entries = (try? FileManager.default.contentsOfDirectory(atPath: root.path)) ?? []
    for entry in entries where !kept.contains(entry) {
      try FileManager.default.removeItem(at: root.appendingPathComponent(entry))
    }
  }

  static func forgetFiles(in folder: URL) throws {
    for root in [stored(in: folder), incoming(in: folder)] where FileManager.default.fileExists(atPath: root.path) {
      try FileManager.default.removeItem(at: root)
    }
  }

  // Shared files stay on this phone: never in a backup, and locked until the first unlock.
  static func makePrivateFolder(_ folder: URL) throws {
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    var marked = folder
    try marked.setResourceValues(values)
  }

  // A photo can also offer its caption as plain text. Keep the media representation first.
  static func fileType(_ identifiers: [String]) -> UTType? {
    let types = identifiers.compactMap { UTType($0) }
    if let media = types.first(where: { $0.conforms(to: .image) || $0.conforms(to: .audiovisualContent) || $0.conforms(to: .pdf) }) { return media }
    let isFile = types.contains { $0.conforms(to: .fileURL) }
    let isLoose = types.contains { $0.conforms(to: .plainText) || $0.conforms(to: .url) }
    guard isFile || !isLoose else { return nil }
    return types.first { $0.conforms(to: .data) && !$0.conforms(to: .url) }
  }

  static func fileName(_ suggested: String?, _ type: UTType) -> String {
    let last = (suggested ?? "").split(whereSeparator: { $0 == "/" || $0 == "\\" || $0 == ":" }).last.map(String.init) ?? ""
    let visible = String(last.unicodeScalars.filter { !CharacterSet.controlCharacters.contains($0) && !CharacterSet.newlines.contains($0) })
    let trimmed = String(visible.trimmingCharacters(in: .whitespaces).drop(while: { $0 == "." }))
    let named = trimmed.isEmpty ? fallbackName : trimmed
    let suffix = type.preferredFilenameExtension.map { ".\($0)" } ?? ""
    let hasExtension = !(named as NSString).pathExtension.isEmpty
    return hasExtension || suffix.isEmpty ? clipped(named, to: longestFileField) : clipped(named, to: longestFileField - suffix.utf16.count) + suffix
  }

  static func mimeType(_ type: UTType) -> String {
    let mime = type.preferredMIMEType ?? ""
    return isMimeType(mime) ? mime : fallbackMimeType
  }

  static func isMimeType(_ text: String) -> Bool {
    let token = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!#$&^_.+-")
    let parts = text.split(separator: "/", omittingEmptySubsequences: false)
    return text.utf16.count <= longestFileField && parts.count == 2 && parts.allSatisfy { part in
      !part.isEmpty && part != "." && part != ".." && part.unicodeScalars.allSatisfy(token.contains)
    }
  }

  private static func clipped(_ text: String, to limit: Int) -> String {
    var kept = ""
    for character in text {
      guard kept.utf16.count + character.utf16.count <= limit else { break }
      kept.append(character)
    }
    return kept
  }
}

// One share's files, copied while the system's copies are still readable, into a folder only Tend reads.
final class TendStaging {
  let id: String
  let folder: URL
  private(set) var files: [TendShareFile] = []
  private var bytes = 0

  init(in group: URL) throws {
    id = UUID().uuidString.lowercased()
    let incoming = TendShared.incoming(in: group)
    try TendShared.makePrivateFolder(incoming)
    // The extension can be killed without running its cleanup. Leave recent copies to concurrent extensions.
    let previous = try FileManager.default.contentsOfDirectory(at: incoming, includingPropertiesForKeys: [.contentModificationDateKey])
    for path in previous where UUID(uuidString: path.lastPathComponent) != nil {
      if let changed = try? path.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate, changed.timeIntervalSinceNow < -86400 {
        try? FileManager.default.removeItem(at: path)
      }
    }
    folder = incoming.appendingPathComponent(id, isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
  }

  func copy(from source: URL, suggested: String?, type: UTType) throws {
    guard files.count < TendShared.mostFiles else { throw TendRefusal(description: "Tend takes at most \(TendShared.mostFiles) files at once") }
    let key = UUID().uuidString.lowercased()
    let target = folder.appendingPathComponent(key)
    guard FileManager.default.createFile(atPath: target.path, contents: nil, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]) else {
      throw TendRefusal(description: "Tend could not keep the files.")
    }
    let reader = try FileHandle(forReadingFrom: source)
    defer { try? reader.close() }
    let writer = try FileHandle(forWritingTo: target)
    defer { try? writer.close() }
    var size = 0
    var chunk = try reader.read(upToCount: TendShared.largestPiece) ?? Data()
    while !chunk.isEmpty {
      size += chunk.count
      guard bytes + size <= TendShared.largestShareBytes else { throw TendRefusal(description: "Tend takes at most \(TendShared.largestShareBytes >> 20) MB in one share") }
      try writer.write(contentsOf: chunk)
      chunk = try reader.read(upToCount: TendShared.largestPiece) ?? Data()
    }
    guard size > 0 else { throw TendRefusal(description: "Tend cannot keep an empty file") }
    bytes += size
    files.append(TendShareFile(key: key, name: TendShared.fileName(suggested, type), mimeType: TendShared.mimeType(type), sizeBytes: size))
  }

  func discard() {
    try? FileManager.default.removeItem(at: folder)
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

  // Holds the read for the whole body, so no write lands while the body uses what it read.
  func holding<T>(_ body: (Value) throws -> T) throws -> T {
    var result: Result<T, Error>?
    var failure: NSError?
    NSFileCoordinator(filePresenter: nil).coordinate(readingItemAt: url, options: [], error: &failure) { at in
      result = Result { try body(decoded(at)) }
    }
    if let failure { throw failure }
    guard let result else { throw TendRefusal(description: "the shares could not be read") }
    return try result.get()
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
