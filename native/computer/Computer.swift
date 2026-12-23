import AppKit
import ApplicationServices
import CoreGraphics
import Foundation
import ImageIO
import NaturalLanguage
import Security
import UniformTypeIdentifiers

enum Grant: String {
    case screen = "Screen & System Audio Recording"
    case accessibility = "Accessibility"

    // macOS keeps a grant under the app that holds the daemon, not under the daemon.
    static func holder(daemon: URL) -> URL {
        let app = daemon.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        return app.pathExtension == "app" ? app : daemon
    }

    static func covers(holder: URL, daemon: URL) -> Bool {
        if holder == daemon { return true }
        var app: SecStaticCode?
        var program: SecStaticCode?
        var rule: SecRequirement?
        guard SecStaticCodeCreateWithPath(holder as CFURL, [], &app) == errSecSuccess, let app,
              SecStaticCodeCreateWithPath(daemon as CFURL, [], &program) == errSecSuccess, let program,
              SecCodeCopyDesignatedRequirement(app, [], &rule) == errSecSuccess, let rule else { return false }
        let identityOnly = SecCSFlags(rawValue: kSecCSDoNotValidateExecutable | kSecCSDoNotValidateResources)
        return SecStaticCodeCheckValidity(program, identityOnly, rule) == errSecSuccess
    }

    func steps(for holder: URL, covered: Bool) -> String {
        guard covered else {
            return "This build of \(holder.path) is signed so that macOS does not apply its permissions to Tend's daemon. Changing System Settings will not help. Install a signed release of Tend."
        }
        return "In System Settings, under Privacy & Security, \(rawValue), turn on \(holder.path). If it is already on, remove it with the minus button and add that same path again. Then try again: every try asks macOS afresh."
    }
}

struct Failure: Error {
    let reason: String
    let missing: Grant?
    init(_ reason: String, missing: Grant? = nil) {
        self.reason = reason
        self.missing = missing
    }
    func words(daemon: URL, covers: (URL, URL) -> Bool) -> String {
        guard let missing else { return reason }
        let holder = Grant.holder(daemon: daemon)
        return "\(reason) \(missing.steps(for: holder, covered: covers(holder, daemon)))"
    }
}

func fromDaemon(helper: URL, parent: URL) throws {
    guard parent == helper.deletingLastPathComponent().appendingPathComponent("tend-daemon") else {
        throw Failure("This program only runs from the Tend daemon.")
    }
}

struct View {
    let display: CGDirectDisplayID
    let bounds: CGRect
    let application: pid_t
    let window: CGWindowID

    private var scale: CGFloat { min(1, 1280 / max(bounds.width, bounds.height)) }
    var width: Int { Int((bounds.width * scale).rounded()) }
    var height: Int { Int((bounds.height * scale).rounded()) }
}

let JPEG_LIMIT = 1_500_000

func jpeg(_ source: CGImage) throws -> Data {
    let data = NSMutableData()
    let failed = Failure("The Mac could not encode the screenshot.")
    guard let writer = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { throw failed }
    CGImageDestinationAddImage(writer, source, [kCGImageDestinationLossyCompressionQuality: 0.82] as CFDictionary)
    guard CGImageDestinationFinalize(writer), data.length <= JPEG_LIMIT else { throw failed }
    return data as Data
}

let FINGERPRINT_SIDE = 16
let TEXT_CAP = 4096
let TEXT_NODES = 600
let TEXT_DEPTH = 24

struct Allowed: Encodable {
    let screen: Bool
    let accessibility: Bool
    let microphone: Bool
    let speech: Bool
}

enum Sense: String, Decodable {
    case hearing, seeing
}

let TEND_BUNDLE = "dev.tend.window"

/// What would get the keys: a password field, something else, nothing that could be one, or no way to tell.
enum Field: String, Encodable {
    case password, other, nothing, unknown

    init(_ read: AXError, role: String?, subrole: String?) {
        switch read {
        case .success:
            let isPassword = role == "AXSecureTextField" || subrole == kAXSecureTextFieldSubrole as String
            self = isPassword ? .password : role == nil ? .unknown : .other
        case .noValue: self = .nothing
        default: self = .unknown
        }
    }
}

/// One element of an app, as the search for its keyboard reads it.
struct Part {
    let isPassword: Bool
    let isFocused: () -> Bool
    let children: () -> [Part]
}

/// macOS names no focused field for an app in the background, so its windows are searched for one.
/// Without one, a password field anywhere, or too much to read, means nobody can tell where keys go.
func searched(_ windows: [Part], atMost: Int, late: () -> Bool) -> Field {
    var left = windows
    var read = 0
    var hasPassword = false
    while let part = left.popLast() {
        read += 1
        if read > atMost || late() { return .unknown }
        if part.isPassword { hasPassword = true }
        let children = part.children()
        if children.isEmpty || part.isPassword, part.isFocused() { return part.isPassword ? .password : .other }
        left += children
    }
    return hasPassword ? .unknown : .nothing
}

struct Keyboard: Encodable {
    let focused: Field
    let at: Field?
    /// Whether a window of Tend's own could take keys sent to the front.
    let tend: Bool
}

/// Home's Tendy at rest holds nothing to type in. Its open chat and its bubble may. The bar and its edge are this program's.
func takesKeys(owner: String, program: String, layer: Int, width: CGFloat) -> Bool {
    owner == "Tend" && program != "tend-computer" && layer > 0 && width > 150
}

/// Which of the asked processes are in an app the person leaves out, and whether the app to open is one.
struct LeftOut: Encodable, Equatable {
    let pids: [pid_t]
    let app: Bool

    init(_ asked: [pid_t], app: String?, excluded: [String], hides: (pid_t) -> Bool, find: (String) -> URL?) {
        pids = asked.filter(hides)
        self.app = app.map { wanted in
            let found = find(wanted)
            let bundle = found.flatMap { Bundle(url: $0) }
            let names = [URL(fileURLWithPath: wanted).lastPathComponent, wanted] + (found.map { [$0.lastPathComponent, FileManager.default.displayName(atPath: $0.path)] } ?? [])
                + ["CFBundleName", "CFBundleDisplayName"].compactMap { bundle?.infoDictionary?[$0] as? String }
            return leavesOut(excluded, bundle: bundle?.bundleIdentifier ?? "", name: "", apps: names + (found.map { enclosingApps($0) { _ in [] } } ?? []))
        } ?? false
    }
}

struct Hidden: Encodable {
    let kind = "hidden"
}

struct Glance: Encodable {
    let kind = "seen"
    let fingerprint: String
    let app: String
    let bundle: String
    let title: String
    let text: String
}

func plainApp(_ app: String) -> String {
    let lower = String(app.unicodeScalars.filter { $0.properties.generalCategory != .format }).lowercased()
    return lower.hasSuffix(".app") ? String(lower.dropLast(4)) : lower
}

// No `apps` means nobody can tell which app the process is in.
func leavesOut(_ excluded: [String], bundle: String, name: String, apps: [String]?) -> Bool {
    let left = Set(excluded.map(plainApp)).subtracting([""])
    guard let apps else { return !left.isEmpty }
    return !left.isDisjoint(with: ([bundle, name] + apps).map(plainApp))
}

func executable(_ pid: pid_t) throws -> URL {
    var path = [CChar](repeating: 0, count: Int(MAXPATHLEN) * 4)
    guard proc_pidpath(pid, &path, UInt32(path.count)) > 0 else {
        throw Failure("The Mac could not identify the process requesting computer use.")
    }
    return URL(fileURLWithPath: String(cString: path))
}

func apps(_ pid: pid_t) -> [String]? {
    let running = NSRunningApplication(processIdentifier: pid)
    guard let path = running?.bundleURL ?? running?.executableURL ?? (try? executable(pid)) else { return nil }
    return enclosingApps(path) { NSRunningApplication.runningApplications(withBundleIdentifier: $0).compactMap(\.localizedName) }
}

// The caller has the names of an app macOS lists, so only the apps around it are opened.
func enclosingApps(_ path: URL, running: (String) -> [String]) -> [String] {
    var names: [String] = []
    var folder = path
    while folder.pathComponents.count > 1 {
        if folder.pathExtension.lowercased() == "app" {
            names.append(folder.lastPathComponent)
            if folder != path {
                names.append(FileManager.default.displayName(atPath: folder.path))
                let bundle = Bundle(url: folder)
                names += ["CFBundleName", "CFBundleDisplayName"].compactMap { bundle?.infoDictionary?[$0] as? String }
                if let id = bundle?.bundleIdentifier { names += [id] + running(id) }
            }
        }
        folder.deleteLastPathComponent()
    }
    return names
}

struct App {
    let pid: pid_t
    let bundle: String
    let name: String
}

extension App {
    init(running pid: pid_t) {
        let app = NSRunningApplication(processIdentifier: pid)
        self.init(pid: pid, bundle: app?.bundleIdentifier ?? "", name: app?.localizedName ?? "")
    }
}

// Reading the apps around a process is slow, so one look reads each process once.
@MainActor
final class Look {
    private let excluded: [String]
    private let apps: (pid_t) -> [String]?
    private var read: [pid_t: [String]?] = [:]

    init(leavingOut excluded: [String], apps: @escaping (pid_t) -> [String]?) {
        self.excluded = excluded
        self.apps = apps
    }

    func hides(_ app: App) -> Bool {
        let around = read[app.pid] ?? apps(app.pid)
        read[app.pid] = .some(around)
        return leavesOut(excluded, bundle: app.bundle, name: app.name, apps: around)
    }

    // The front app is read again after the picture, since the menu bar names whichever app came to the front meanwhile.
    func picture<Picture>(behind front: App, after: () -> App, take: () async throws -> Picture?) async throws -> Picture? {
        guard !hides(front), let picture = try await take() else { return nil }
        return hides(after()) ? nil : picture
    }

    func shot<Picture>(behind front: App, after: () -> App, take: () async throws -> Picture?) async throws -> Picture {
        guard !hidesOther(front) else {
            throw Failure("An app the person leaves out is in front, so Tend took no picture.")
        }
        guard let picture = try await take(), !hidesOther(after()) else {
            throw Failure("An app the person leaves out opened or came to the front while the picture was taken, so it was dropped. Look again.")
        }
        return picture
    }

    // Tend's own windows are always left out, and Home still looks at what is around them.
    private func hidesOther(_ app: App) -> Bool {
        app.bundle != TEND_BUNDLE && hides(app)
    }
}

func newlyOpened<Shown: Hashable>(_ now: [Shown], since before: [Shown]) -> Bool {
    !Set(now).isSubset(of: before)
}

func greys(_ image: CGImage) throws -> [UInt8] {
    var pixels = [UInt8](repeating: 0, count: FINGERPRINT_SIDE * FINGERPRINT_SIDE)
    let drawn = pixels.withUnsafeMutableBytes { bytes -> Bool in
        guard let context = CGContext(data: bytes.baseAddress, width: FINGERPRINT_SIDE, height: FINGERPRINT_SIDE, bitsPerComponent: 8,
                                      bytesPerRow: FINGERPRINT_SIDE, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
        context.interpolationQuality = .medium
        context.draw(image, in: CGRect(x: 0, y: 0, width: FINGERPRINT_SIDE, height: FINGERPRINT_SIDE))
        return true
    }
    guard drawn else { throw Failure("The Mac could not shrink the screen to a fingerprint.") }
    return pixels
}

struct Readable {
    let secure: Bool
    let words: String?
    let children: () -> [Readable]
}

func readText(_ root: Readable) -> String {
    var parts: [String] = []
    var length = 0
    var visited = 0
    func walk(_ node: Readable, _ depth: Int) {
        guard length < TEXT_CAP, visited < TEXT_NODES, depth <= TEXT_DEPTH, !node.secure else { return }
        visited += 1
        if let words = node.words?.trimmingCharacters(in: .whitespacesAndNewlines), !words.isEmpty, parts.last != words {
            parts.append(words)
            length += words.count + 1
        }
        for child in node.children() { walk(child, depth + 1) }
    }
    walk(root, 0)
    return String(parts.joined(separator: "\n").prefix(TEXT_CAP))
}

struct Heard: Encodable {
    let kind = "heard"
    let said: String
    let final: Bool
}

struct Started: Encodable {
    let kind = "started"
}

struct Ready: Encodable {
    let kind = "ready"
}

struct Level: Encodable {
    let kind = "level"
    let level: Double
}

let LEVEL_EVERY: Double = 0.05
let LEVEL_FLOOR_DB: Double = -50
let LEVEL_ATTACK: Double = 0.06
let LEVEL_RELEASE: Double = 0.2

func loudness(_ rms: Double) -> Double {
    guard rms > 0 else { return 0 }
    let decibels = 20 * log10(rms)
    return min(1, max(0, (decibels - LEVEL_FLOOR_DB) / -LEVEL_FLOOR_DB))
}

struct Meter {
    let rate: Double
    var level: Double = 0
    var squares: Double = 0
    var count = 0
    private var ready = false
    private var windows = 0
    private var floor = 0.0
    private var previous = 0.0
    private var pair = 0.0
    private var initialLow = Double.infinity
    private var initialHigh = 0.0
    private var activity: [Double] = []

    func overlaps(start: Double, end: Double) -> Bool {
        start.isFinite && end.isFinite && end > start && activity.contains { $0 >= start - 0.15 && $0 <= end + 0.2 }
    }

    private mutating func measure(_ rms: Double) {
        windows += 1
        let time = Double(windows * window) / rate
        if windows == 1 { floor = rms }
        let sustained = min(previous, rms)
        let starting = time <= 0.5
        if starting {
            initialLow = min(initialLow, rms)
            initialHigh = max(initialHigh, rms)
        }
        let modulated = starting && initialHigh > 1.3 * initialLow && windows >= 3
        if sustained > 0.00035 && (sustained > 1.8 * floor || modulated) {
            activity.append(time)
        } else if starting && pair > max(0.00035, 1.8 * rms) {
            activity.append(time - LEVEL_EVERY)
        }
        pair = sustained
        previous = rms
        floor += (rms - floor) * (rms < floor ? 0.4 : 0.04)
        while let oldest = activity.first, time - oldest > 120 { activity.removeFirst() }
    }

    init(rate: Double) {
        self.rate = rate
    }

    var window: Int { max(1, Int((rate * LEVEL_EVERY).rounded())) }

    mutating func take(_ samples: [Float]) -> (ready: Bool, levels: [Double]) {
        let wasReady = ready
        if !samples.isEmpty { ready = true }
        var levels: [Double] = []
        for sample in samples {
            squares += Double(sample) * Double(sample)
            count += 1
            if count >= window {
                let rms = (squares / Double(count)).squareRoot()
                measure(rms)
                let target = loudness(rms)
                let tau = target > level ? LEVEL_ATTACK : LEVEL_RELEASE
                level += (target - level) * (1 - exp(-LEVEL_EVERY / tau))
                levels.append((level * 100).rounded() / 100)
                squares = 0
                count = 0
            }
        }
        return (!wasReady && ready, levels)
    }
}

func startedLine() throws -> Data {
    var line = try JSONEncoder().encode(Started())
    line.append(0x0A)
    return line
}

func earLines(_ taken: (ready: Bool, levels: [Double])) throws -> Data {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys]
    var lines = Data()
    if taken.ready {
        lines.append(try encoder.encode(Ready()))
        lines.append(0x0A)
    }
    for level in taken.levels {
        lines.append(try encoder.encode(Level(level: level)))
        lines.append(0x0A)
    }
    return lines
}

func sentences(_ transcript: String) -> [String] {
    let tokenizer = NLTokenizer(unit: .sentence)
    tokenizer.string = transcript
    return tokenizer.tokens(for: transcript.startIndex..<transcript.endIndex)
        .map { transcript[$0].trimmingCharacters(in: .whitespacesAndNewlines) }
        .filter { !$0.isEmpty }
}

func heardLines(_ transcript: String) throws -> Data {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
    var lines = Data()
    for said in sentences(transcript) {
        lines.append(try encoder.encode(Heard(said: said, final: true)))
        lines.append(0x0A)
    }
    return lines
}

func hearingLine(_ transcript: String) throws -> Data {
    let said = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !said.isEmpty else { return Data() }
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
    var line = try encoder.encode(Heard(said: said, final: false))
    line.append(0x0A)
    return line
}

let WAKE_HINTS = ["Tendy", "hey Tendy"]

func wakeHints(_ chosen: [String]) -> [String] {
    WAKE_HINTS + chosen.filter { !WAKE_HINTS.contains($0) }
}

let MIC_RESTARTS = 8

let MIC_CHANGED = Failure("The microphone changed or stopped delivering audio. Check your Mac’s sound input and try listening again.")

func usableInput(rate: Double, channels: UInt32) -> Bool {
    (8000...768000).contains(rate) && channels > 0
}

struct Microphone {
    enum Decision { case keep, rebuild, stop }
    private(set) var generation = 0
    private var last: Double
    private var began: Double
    private var invalid = false
    private var retries = 0

    init(now: Double) { began = now; last = now }

    mutating func changed(generation: Int) {
        if generation == self.generation { invalid = true }
    }

    mutating func received(generation: Int, now: Double) -> Bool {
        guard !invalid, generation == self.generation else { return false }
        if now - began >= 10 { retries = 0 }
        last = now
        return true
    }

    mutating func poll(now: Double) -> Decision {
        guard invalid || now - last >= 3 else { return .keep }
        generation += 1
        guard retries < MIC_RESTARTS else { return .stop }
        retries += 1
        invalid = false
        began = now
        last = now
        return .rebuild
    }
}

func checkListening(microphone: Bool, speech: Bool) throws {
    guard microphone else {
        throw Failure("Tend needs the Microphone to listen. Allow Tend in System Settings under Privacy & Security, Microphone.")
    }
    guard speech else {
        throw Failure("Tend needs Speech Recognition to understand what is said. Allow Tend in System Settings under Privacy & Security, Speech Recognition.")
    }
}

enum Action: String, Decodable {
    case glance, shot, listen, allow, bar, hidden, keyboard
}

struct Request: Decodable {
    let action: Action
    private let fields: KeyedDecodingContainer<Field>

    private enum Field: CodingKey {
        case action, exclude, senses, hints, pids, app, at
    }

    init(_ data: Data) throws {
        self = try JSONDecoder().decode(Self.self, from: data)
    }

    init(from decoder: Decoder) throws {
        fields = try decoder.container(keyedBy: Field.self)
        action = try fields.decode(Action.self, forKey: .action)
    }

    func excluded() throws -> [String] {
        try fields.decode([String].self, forKey: .exclude)
    }

    func senses() throws -> [Sense] {
        try fields.decode([Sense].self, forKey: .senses)
    }

    func pids() throws -> [pid_t] {
        try fields.decode([pid_t].self, forKey: .pids)
    }

    /// A point keys would be sent to, from the top left of the main screen.
    func at() throws -> Act.Spot? {
        try fields.decodeIfPresent(Act.Spot.self, forKey: .at)
    }

    /// An app a Tendy wants to open, by name, bundle id or path.
    func app() throws -> String? {
        try fields.decodeIfPresent(String.self, forKey: .app)
    }

    func hints() throws -> [String] {
        try fields.decodeIfPresent([String].self, forKey: .hints) ?? []
    }
}

/// One Tendy that uses this Mac now, as the bar shows it.
struct Row: Decodable, Equatable {
    let tendy: String
    let words: String
    let press: String
    let front: Bool
    let face: String
}

/// What the Tendy that has this Mac does now, and where, from the top left of the main screen.
struct Act: Decodable, Equatable {
    enum Deed: String, Decodable { case click, type, go }
    struct Spot: Decodable, Equatable {
        let x: CGFloat
        let y: CGFloat
    }
    let does: Deed
    let at: Spot?
}

struct Sent: Decodable {
    let rows: [Row]?
    let act: Act?
}

func stopLine(_ tendy: String) throws -> Data {
    try JSONEncoder().encode(["kind": "stop", "tendy": tendy]) + Data("\n".utf8)
}

let ESCAPE: UInt16 = 53

/// An event a program posted names that program. One from the keyboard or the mouse names none.
func byHand(_ event: CGEvent?) -> Bool {
    event?.getIntegerValueField(.eventSourceUnixProcessID) == 0
}
