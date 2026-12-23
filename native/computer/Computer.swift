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
    static let invalid = Failure("Invalid Mac input.")
    static func newFrame(_ reason: String) -> Failure {
        Failure("\(reason) Look again with computer.screen.")
    }
    static let event = Failure("macOS could not create the input event.")
}

func fromDaemon(helper: URL, parent: URL) throws {
    guard parent == helper.deletingLastPathComponent().appendingPathComponent("tend-daemon") else {
        throw Failure("Computer use only runs from the Tend daemon.")
    }
}

func claim(helper: URL, parent: URL) throws -> FileHandle {
    try fromDaemon(helper: helper, parent: parent)
    // Cancellation can return to the daemon before the previous helper releases a key or button.
    let file = try FileHandle(forReadingFrom: helper)
    guard flock(file.fileDescriptor, LOCK_EX | LOCK_NB) == 0 else {
        throw Failure("The previous Mac action is still ending. Look again with computer.screen.")
    }
    return file
}

enum KeyboardFocus {
    enum Operation: String {
        case timeout = "AXUIElementSetMessagingTimeout"
        case application = "AXUIElementCopyAttributeValue"
        case pid = "AXUIElementGetPid"
    }

    case app(pid_t)
    case failed(Operation, AXError)
    case invalid(Operation)

    var isTransient: Bool {
        guard case .failed(let operation, let error) = self, operation != .timeout else { return false }
        return error == .cannotComplete || error == .noValue || error == .invalidUIElement
    }
}

struct View: Codable {
    let display: CGDirectDisplayID
    let bounds: CGRect
    let application: pid_t
    let window: CGWindowID
    let windowBounds: CGRect?

    private var scale: CGFloat { min(1, 1280 / max(bounds.width, bounds.height)) }
    var width: Int { Int((bounds.width * scale).rounded()) }
    var height: Int { Int((bounds.height * scale).rounded()) }

    var target: String {
        get throws { String(decoding: try JSONEncoder().encode(self), as: UTF8.self) }
    }

    func check(_ current: View) throws {
        guard display == current.display else { throw Failure.newFrame("The main display changed.") }
        guard bounds == current.bounds else { throw Failure.newFrame("The display bounds changed.") }
        guard application == current.application else { throw Failure.newFrame("The frontmost app changed.") }
        guard window == current.window else { throw Failure.newFrame("The foreground window changed.") }
        guard windowBounds == current.windowBounds else { throw Failure.newFrame("The foreground window moved or resized.") }
    }

    func checkPress(focus: () -> KeyboardFocus, current: () throws -> View, pause: () -> Void) throws {
        try checkKeyboardFocus(focus, pause: pause)
        try check(current())
        // A focus change can race the window list. No retry after this snapshot.
        try requireFocus(focus())
    }

    func checkKeyboardFocus(_ read: () -> KeyboardFocus, pause: () -> Void) throws {
        var focus = read()
        var retries = 0
        while focus.isTransient && retries < 2 {
            pause()
            focus = read()
            retries += 1
        }
        try requireFocus(focus)
    }

    private func requireFocus(_ focus: KeyboardFocus) throws {
        switch focus {
        case .app(let pid):
            guard pid == application else { throw Failure.newFrame("A different app has keyboard focus.") }
        case .invalid(let operation):
            throw Failure("Mac Accessibility returned an invalid result for keyboard focus (\(operation.rawValue)).")
        case .failed(let operation, let error):
            let reason = "Mac Accessibility could not verify keyboard focus (\(operation.rawValue), AXError \(error.rawValue))."
            if error == .apiDisabled { throw Failure(reason, missing: .accessibility) }
            throw Failure(reason)
        }
    }

    func point(_ x: Int, _ y: Int) throws -> CGPoint {
        guard (0..<width).contains(x), (0..<height).contains(y) else { throw Failure.invalid }
        return CGPoint(x: bounds.minX + floor((CGFloat(x) + 0.5) * bounds.width / CGFloat(width)),
                       y: bounds.minY + floor((CGFloat(y) + 0.5) * bounds.height / CGFloat(height)))
    }
}

struct Snapshot: Encodable {
    let width: Int
    let height: Int
    let target: String
    let image: String

    init(_ view: View, _ source: CGImage) throws {
        guard view.width == source.width, view.height == source.height else { throw Failure.newFrame("The screenshot dimensions changed.") }
        width = view.width
        height = view.height
        target = try view.target
        image = try jpeg(source).base64EncodedString()
    }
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

private let keyCodes: [String: CGKeyCode] = [
    "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9,
    "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "3": 20,
    "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29, "]": 30,
    "o": 31, "u": 32, "[": 33, "i": 34, "p": 35, "return": 36, "l": 37, "j": 38, "'": 39, "k": 40,
    ";": 41, "\\": 42, ",": 43, "/": 44, "n": 45, "m": 46, ".": 47, "tab": 48, "space": 49, "`": 50,
    "delete": 51, "escape": 53, "home": 115, "pageUp": 116, "forwardDelete": 117, "end": 119,
    "pageDown": 121, "left": 123, "right": 124, "down": 125, "up": 126
]
private let flags: [String: CGEventFlags] = [
    "command": .maskCommand, "option": .maskAlternate, "shift": .maskShift, "control": .maskControl
]

private func press(_ code: CGKeyCode, _ modifiers: CGEventFlags, _ text: [UniChar]) throws -> [CGEvent] {
    try [true, false].map { down in
        guard let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down) else { throw Failure.event }
        event.flags = modifiers
        if !text.isEmpty { event.keyboardSetUnicodeString(stringLength: text.count, unicodeString: text) }
        return event
    }
}

private func typed(_ text: String) throws -> [CGEvent] {
    guard (1...4096).contains(text.utf16.count) else { throw Failure.invalid }
    var events: [CGEvent] = []
    var units: [UniChar] = []
    for scalar in text.unicodeScalars {
        if units.count + scalar.utf16.count > 20 {
            events += try press(0, [], units)
            units.removeAll(keepingCapacity: true)
        }
        units.append(contentsOf: scalar.utf16)
    }
    return events + (try press(0, [], units))
}

private func mouse(_ type: CGEventType, at point: CGPoint, button: CGMouseButton, count: Int64) throws -> CGEvent {
    guard let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: button) else { throw Failure.event }
    event.flags = []
    event.setIntegerValueField(.mouseEventClickState, value: count)
    return event
}

private func scroll(_ direction: String, _ pixels: Int, at point: CGPoint) throws -> CGEvent {
    guard (1...2000).contains(pixels) else { throw Failure.invalid }
    let delta = Int32(pixels)
    let axes: (Int32, Int32)
    switch direction {
    case "up": axes = (delta, 0)
    case "down": axes = (-delta, 0)
    case "left": axes = (0, delta)
    case "right": axes = (0, -delta)
    default: throw Failure.invalid
    }
    guard let event = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: axes.0, wheel2: axes.1, wheel3: 0) else { throw Failure.event }
    event.flags = []
    event.location = point
    return event
}

enum Action: String, Decodable {
    case screen, glance, shot, listen, allow, move, click, scroll, drag, key, type

    var holdsLock: Bool { self != .listen && self != .glance && self != .shot && self != .allow }

    func checkScreen(granted: Bool, request: () -> Bool) throws {
        if granted { return }
        switch self {
        case .screen, .move, .click, .scroll, .drag, .key, .type:
            if request() { return }
        case .glance, .shot, .listen, .allow: break
        }
        throw Failure("macOS refused Screen Recording.", missing: .screen)
    }

    func checkAccess(canPost: Bool, trusted: () -> Bool) throws {
        guard canPost else { throw Failure("The Mac cannot post input.", missing: .accessibility) }
        if (self == .key || self == .type) && !trusted() {
            throw Failure("The Mac needs Accessibility to verify keyboard focus.", missing: .accessibility)
        }
    }
}

struct Request: Decodable {
    let action: Action
    private let fields: KeyedDecodingContainer<Field>

    private enum Field: CodingKey {
        case action, target, x, y, toX, toY, button, count, direction, pixels, key, modifiers, text, exclude, senses, hints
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

    func hints() throws -> [String] {
        try fields.decodeIfPresent([String].self, forKey: .hints) ?? []
    }

    func events(on view: View) throws -> [CGEvent] {
        let target = try fields.decode(String.self, forKey: .target)
        guard let captured = try? JSONDecoder().decode(View.self, from: Data(target.utf8)) else {
            throw Failure.newFrame("The Mac could not read the captured display and window.")
        }
        try captured.check(view)
        func number(_ key: Field) throws -> Int { try fields.decode(Int.self, forKey: key) }
        func word(_ key: Field) throws -> String { try fields.decode(String.self, forKey: key) }
        switch action {
        case .screen, .glance, .shot, .listen, .allow: throw Failure.invalid
        case .type: return try typed(word(.text))
        case .key:
            guard let code = keyCodes[try word(.key)] else { throw Failure.invalid }
            var mask: CGEventFlags = []
            for name in try fields.decode([String].self, forKey: .modifiers) {
                guard let flag = flags[name] else { throw Failure.invalid }
                mask.insert(flag)
            }
            return try press(code, mask, [])
        case .move, .click, .drag, .scroll:
            let start = try view.point(number(.x), number(.y))
            var events = [try mouse(.mouseMoved, at: start, button: .left, count: 0)]
            if action == .click {
                let button = try word(.button)
                let count = try number(.count)
                guard ["left", "right"].contains(button), (1...2).contains(count) else { throw Failure.invalid }
                let left = button == "left"
                let (mouseButton, down, up): (CGMouseButton, CGEventType, CGEventType) = left ? (.left, .leftMouseDown, .leftMouseUp) : (.right, .rightMouseDown, .rightMouseUp)
                for i in 1...count {
                    events.append(try mouse(down, at: start, button: mouseButton, count: Int64(i)))
                    events.append(try mouse(up, at: start, button: mouseButton, count: Int64(i)))
                }
            }
            if action == .scroll {
                events.append(try scroll(word(.direction), number(.pixels), at: start))
            }
            if action == .drag {
                let end = try view.point(number(.toX), number(.toY))
                events.append(try mouse(.leftMouseDown, at: start, button: .left, count: 1))
                for i in 1...20 {
                    let t = CGFloat(i) / 20
                    let point = CGPoint(x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t)
                    events.append(try mouse(.leftMouseDragged, at: point, button: .left, count: 1))
                }
                events.append(try mouse(.leftMouseUp, at: end, button: .left, count: 1))
            }
            return events
        }
    }
}

func deliver(_ events: [CGEvent], check: () throws -> Void, checkFocus: () throws -> Void, post: (CGEvent) -> Void) throws {
    var previous: CGEvent?
    for event in events {
        do {
            // A shortcut can change focus on key-down. Its matching release still belongs to that press.
            if event.type == .keyDown { try checkFocus() }
            try check()
        } catch {
            guard let previous else { throw error }
            switch previous.type {
            case .leftMouseDown, .leftMouseDragged, .rightMouseDown:
                let left = previous.type != .rightMouseDown
                post(try mouse(left ? .leftMouseUp : .rightMouseUp, at: previous.location, button: left ? .left : .right, count: 1))
            case .keyDown:
                post(event)
            default:
                break
            }
            throw error
        }
        post(event)
        previous = event
    }
}
