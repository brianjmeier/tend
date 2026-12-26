import AppKit
import ApplicationServices
import CoreGraphics
import Foundation
import ImageIO
import LightweightCodeRequirements
import NaturalLanguage
import os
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

    static func names(_ grants: [Grant]) -> String { grants.map(\.rawValue).joined(separator: " and ") }

    static func steps(_ missing: [Grant], for holder: URL, covered: Bool) -> String {
        guard covered else {
            return "This build of \(holder.path) is signed so that macOS does not apply its permissions to Tend's daemon. Changing System Settings will not help. Install a signed release of Tend."
        }
        return "In System Settings, under Privacy & Security, \(names(missing)), turn on \(holder.path). If it is already on, remove it with the minus button and add that same path again. Then try again: every try asks macOS afresh."
    }
}

struct Failure: Error {
    let reason: String
    let missing: [Grant]
    init(_ reason: String, missing: [Grant] = []) {
        self.reason = reason
        self.missing = missing
    }
    static func refused(_ missing: [Grant]) -> Failure {
        Failure("macOS has not allowed Tend \(Grant.names(missing)). Only the person can allow it.", missing: missing)
    }
    func words(daemon: URL, covers: (URL, URL) -> Bool) -> String {
        guard !missing.isEmpty else { return reason }
        let holder = Grant.holder(daemon: daemon)
        return "\(reason) \(Grant.steps(missing, for: holder, covered: covers(holder, daemon)))"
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

    /// Names what reading the screen lacks. Without Accessibility no app can be told from its file panels, so every reading would be empty.
    func orRefuses() throws {
        let missing: [Grant] = (screen ? [] : [.screen]) + (accessibility ? [] : [.accessibility])
        guard missing.isEmpty else { throw Failure.refused(missing) }
    }
}

enum Sense: String, Decodable {
    case hearing, seeing
}

let TEND_BUNDLE = "dev.tend.window"

/// Frames read in two ways can differ by less than a point.
func near(_ one: CGRect, _ other: CGRect) -> Bool {
    abs(one.minX - other.minX) < 2 && abs(one.minY - other.minY) < 2 && abs(one.width - other.width) < 2 && abs(one.height - other.height) < 2
}

/// The one window at a frame. macOS gives a window of accessibility no number, so two in the same place are told apart by their titles.
func only<Window>(_ windows: [(window: Window, frame: CGRect?, title: String?)], at frame: CGRect?, titled title: String?) -> Window? {
    guard let frame else { return nil }
    let there = windows.filter { $0.frame.map { near($0, frame) } == true }
    if there.count == 1 { return there[0].window }
    let named = there.filter { title != nil && $0.title == title }
    return named.count == 1 ? named[0].window : nil
}

/// An Open or Save panel, or another sheet, which macOS draws from a program of its own.
func isServiceProgram(_ path: String) -> Bool { path.contains(".xpc/Contents/MacOS/") }

/// A window on the screen, as the list from front to back has it.
struct Pane {
    let number: UInt32
    let pid: pid_t
    let layer: Int
    let bounds: CGRect?
    /// The path of the program that draws it, or "" when nobody can tell.
    let program: String
    var isService: Bool { isServiceProgram(program) }
}

/// The windows of the bar and of the driver's own drawings.
func drawings(_ panes: [Pane]) -> Set<UInt32> {
    Set(panes.filter { ["tend-computer", "cua-driver"].contains(URL(fileURLWithPath: $0.program).lastPathComponent) }.map(\.number))
}

/// The window that catches a pointer at one of these points inside a window, where that is now, or nil when it reaches the window at each. It is 0 when nobody can tell.
/// `taking` is what macOS says takes the pointer there, below the window it is given, or from the top for 0. Windows of `ours` let a program's pointer through.
func catcher(of points: [CGPoint], in window: UInt32, at frame: CGRect?, ours: Set<UInt32>, taking: (CGPoint, UInt32) -> UInt32) -> UInt32? {
    guard let frame else { return 0 }
    for inside in points {
        let point = CGPoint(x: frame.minX + inside.x, y: frame.minY + inside.y)
        var takes = taking(point, 0)
        var passed = ours
        while passed.remove(takes) != nil { takes = taking(point, takes) }
        if takes != window { return takes }
    }
    return nil
}

/// Whether a window is that of Home's Tendy, with its line or its chat. It is the one of Tend's that floats over every app.
func isHomes(_ window: UInt32, among panes: [Pane], beside folder: URL?) -> Bool {
    panes.contains { $0.number == window && $0.layer == Int(CGWindowLevelForKey(.floatingWindow)) && isTends(program: URL(fileURLWithPath: $0.program), beside: folder) }
}

/// Whether a panel macOS draws from another program may have the keys meant for a window.
/// A panel belongs to the first window under it. Another app's stops nothing, unless it covers the whole window.
func panelStops(_ panes: [Pane], over target: CGRect, of app: pid_t) -> Bool {
    let own = panes.firstIndex { $0.pid == app && $0.bounds.map { near($0, target) } == true } ?? panes.count
    return panes.indices.contains { at in
        let panel = panes[at]
        guard at < own, panel.isService, panel.pid != app, [0, 8].contains(panel.layer) else { return false }
        guard let place = panel.bounds else { return true }
        guard place.intersects(target) else { return false }
        let host = panes[(at + 1)...].first { !$0.isService && $0.layer == 0 && $0.bounds?.intersects(place) == true }
        return host == nil || host?.pid == app || place.contains(target)
    }
}

/// Whether a window is this Tend's, which may be installed under another name: its program lies beside this one.
func isTends(program: URL?, beside folder: URL?) -> Bool {
    folder != nil && program?.deletingLastPathComponent().path == folder?.path
}

/// Who made a program, as its signature proves it. Without one that leads to Apple nobody is named.
struct Maker: Equatable {
    let bundle: String
    let team: String
    let developer: String
    /// Whether Apple signed it for the App Store, where the certificate names no developer.
    let store: Bool
    /// Whether nobody is named because the file is another one by now, or gone.
    var isReplaced = false

    static let nobody = Maker(bundle: "", team: "", developer: "", store: false)
    static let replaced = Maker(bundle: "", team: "", developer: "", store: false, isReplaced: true)
    static let APPLE = "apple"
    static let STORE = "Apple Mac OS Application Signing"

    /// Another developer's team needs that developer's own certificate, or Apple's for the App Store.
    static func rule(_ id: String, team: String?) -> String {
        guard let team else { return "anchor apple and identifier \"\(id)\"" }
        return "anchor apple generic and identifier \"\(id)\" and (certificate leaf[subject.OU] = \"\(team)\" or certificate leaf[field.1.2.840.113635.100.6.1.9] exists)"
    }

    /// The name in a developer's certificate, without its kind and team.
    private static func named(_ certificate: String?, team: String) -> String {
        let name = certificate?.split(separator: ":", maxSplits: 1).last.map(String.init) ?? ""
        let bare = name.replacingOccurrences(of: " (\(team))", with: "").trimmingCharacters(in: .whitespaces)
        return certificate?.contains(":") == true && !bare.isEmpty ? bare : "team \(team)"
    }

    private static func isPlain(_ words: String) -> Bool {
        !words.isEmpty && words.unicodeScalars.allSatisfy { $0.isASCII && ($0.properties.isAlphabetic || $0.properties.numericType != nil || "._-".unicodeScalars.contains($0)) }
    }

    /// The signature is held to the rule before anything it says is believed.
    private static func read(_ file: SecStaticCode, holds: (SecRequirement) -> OSStatus) -> Maker {
        var info: CFDictionary?
        guard SecCodeCopySigningInformation(file, SecCSFlags(rawValue: kSecCSSigningInformation), &info) == errSecSuccess,
              let said = info as? [String: Any], let id = said[kSecCodeInfoIdentifier as String] as? String, isPlain(id) else { return .nobody }
        let team = said[kSecCodeInfoTeamIdentifier as String] as? String
        guard team.map(isPlain) ?? true else { return .nobody }
        var wanted: SecRequirement?
        guard SecRequirementCreateWithString(rule(id, team: team) as CFString, [], &wanted) == errSecSuccess, let wanted, holds(wanted) == errSecSuccess else { return .nobody }
        guard let team else { return Maker(bundle: id, team: APPLE, developer: "Apple", store: false) }
        let leaf = (said[kSecCodeInfoCertificates as String] as? [SecCertificate])?.first.flatMap { SecCertificateCopySubjectSummary($0) as String? }
        return Maker(bundle: id, team: team, certificate: leaf)
    }

    static func of(running pid: pid_t) -> Maker {
        var code: SecCode?
        var file: SecStaticCode?
        var said = SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributePid: pid] as CFDictionary, [], &code)
        if let code { said = SecCodeCopyStaticCode(code, [], &file) }
        if let code, let file {
            let maker = read(file) { SecCodeCheckValidity(code, [], $0) }
            if maker != .nobody { return maker }
            said = SecCodeCheckValidity(code, [], nil)
        }
        guard isAnotherFile(said, under: pid) else { return .nobody }
        // An app that updated itself runs on while its next version lies there. That file only gives the name to ask about, so its signature is enough and its pages are not read.
        let next = (try? executable(pid)).map { signed($0, kSecCSBasicValidateOnly) } ?? .nobody
        return next != .nobody && runs(pid, as: next) ? next : .replaced
    }

    /// Whether macOS says by this that a running program's file is no longer the one it was started from.
    private static func isAnotherFile(_ said: OSStatus, under pid: pid_t) -> Bool {
        // A program that never was signed lies there without a signature that holds, too.
        if [errSecCSUnsigned, errSecCSSignatureFailed, errSecCSInfoPlistFailed, errSecCSBadBundleFormat].contains(said) { return task(pid).flatMap { SecTaskCopySigningIdentifier($0, nil) } != nil }
        return [errSecCSStaticCodeChanged, errSecCSBadObjectFormat, OSStatus(errSecErrnoBase) + ENOENT].contains(said)
    }

    /// Whether a running program was signed as that app by that developer, whatever its file is by now. Older macOS cannot tell, so there it was not.
    static func runs(_ pid: pid_t, as maker: Maker) -> Bool {
        guard #available(macOS 14.4, *), let task = task(pid) else { return false }
        let wanted = try? ProcessCodeRequirement.allOf {
            SigningIdentifier(maker.bundle)
            ProcessCodeSigningFlags.isSuperset(of: .isDynamicallyValid)
            if maker.team == APPLE {
                ValidationCategory(.platform)
            } else {
                TeamIdentifier(maker.team)
                ValidationCategory(maker.store ? .appStore : .developerID)
            }
        }
        return wanted.flatMap { try? SecTaskValidateForRequirement(task: task, requirement: $0) } == true
    }

    private static func task(_ pid: pid_t) -> SecTask? {
        var name = mach_port_t(MACH_PORT_NULL)
        guard task_name_for_pid(mach_task_self_, pid, &name) == KERN_SUCCESS else { return nil }
        defer { mach_port_deallocate(mach_task_self_, name) }
        var token = audit_token_t()
        var count = mach_msg_type_number_t(MemoryLayout<audit_token_t>.size / MemoryLayout<natural_t>.size)
        let said = withUnsafeMutablePointer(to: &token) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(name, task_flavor_t(TASK_AUDIT_TOKEN), $0, &count) }
        }
        return said == KERN_SUCCESS ? SecTaskCreateWithAuditToken(nil, token) : nil
    }

    static func of(app: URL) -> Maker { signed(app, kSecCSDoNotValidateResources) }

    private static func signed(_ program: URL, _ flags: UInt32) -> Maker {
        var file: SecStaticCode?
        guard SecStaticCodeCreateWithPath(program as CFURL, [], &file) == errSecSuccess, let file else { return .nobody }
        return read(file) { SecStaticCodeCheckValidity(file, SecCSFlags(rawValue: flags), $0) }
    }
}

extension Maker {
    init(bundle: String, team: String, certificate: String?) {
        self.init(bundle: bundle, team: team, developer: Maker.named(certificate, team: team), store: certificate == Maker.STORE)
    }
}

/// An app of this Mac: by whom it was made, what a person calls it, and whether it is Tend or one they leave out.
struct Identity: Encodable {
    let bundle: String
    let team: String
    let developer: String
    let store: Bool
    /// Whether its file changed or went away while it ran, so that nobody can tell any more who signed what runs.
    let replaced: Bool
    let name: String
    let tend: Bool
    let left: Bool
    /// Whether macOS draws it for other apps, as it does an Open or Save panel.
    let service: Bool

    var signed: Signed { Signed(bundle: bundle, team: team) }

    init(_ maker: Maker, name: String, tend: Bool, left: Bool, service: Bool) {
        (bundle, team, developer, store, replaced) = (maker.bundle, maker.team, maker.developer, maker.store, maker == .replaced)
        (self.name, self.tend, self.left, self.service) = (name, tend, left, service)
    }
}

/// Whose a window is.
struct Owned: Encodable {
    let window: UInt32
    let pid: pid_t
    let app: Identity
    /// Whether it is an Open or Save panel.
    let panel: Bool
}

/// A field as its app names it.
struct FieldName: Equatable {
    let role: String
    let name: String
    let isSecure: Bool

    enum Words { case role, subrole, title, description, label, placeholder }

    /// The kinds that take text, or do not say what they are.
    private static let TEXTS = [kAXTextFieldRole, kAXTextAreaRole, kAXComboBoxRole, kAXSecureTextFieldSubrole, kAXUnknownRole, ""] as [String]

    /// One part of a window as a field, when it is of the same kind as the one looked for or takes a password. Nil stands for a part that cannot be read.
    static func of(_ wanted: FieldName, _ read: (Words) throws -> String?) -> [FieldName?] {
        identify(like: wanted, read)
    }

    /// Read the role and subrole just once, even if only one identifies a password.
    /// Without a target row we need the cursor's kind, but its label is optional.
    private static func identify(like wanted: FieldName?, _ read: (Words) throws -> String?) -> [FieldName?] {
        let (role, subrole) = (Result { try read(.role) ?? "" }, Result { try read(.subrole) })
        func name() throws -> String {
            // In the order the rows of a look take them.
            for one in [Words.title, .description, .label, .placeholder] {
                let name = try read(one)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                if !name.isEmpty { return name }
            }
            return ""
        }
        // What says that it takes a password does, whatever else of it cannot be read.
        if [try? role.get(), try? subrole.get()].contains(kAXSecureTextFieldSubrole as String) {
            return [FieldName(role: (try? role.get()) ?? "", name: (try? name()) ?? "", isSecure: true)]
        }
        do {
            let role = try role.get()
            guard let wanted else {
                let kind = role.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !kind.isEmpty, kind != kAXUnknownRole else { return [nil] }
                _ = try subrole.get()
                return [FieldName(role: kind, name: (try? name()) ?? "", isSecure: false)]
            }
            if role == wanted.role || TEXTS.contains(role) { _ = try subrole.get() }
            return role == wanted.role ? [FieldName(role: role, name: try name(), isSecure: false)] : []
        } catch { return [nil] }
    }

    /// What has the cursor, or nil when nobody can read what kind it is. Its name is only for the Tendy.
    static func withCursor(_ read: (Words) throws -> String?) -> FieldName? {
        identify(like: nil, read).first ?? nil
    }
}

/// What an app answered for a part, or nil when it has no such thing. Throws when that cannot be known.
func said<Value>(_ error: AXError, _ value: Value?, for which: FieldName.Words?) throws -> Value? {
    switch error {
    case .success: return value
    case .noValue, .attributeUnsupported: return nil
    // macOS's own text area answers so for its description, each time and to the look as well.
    case .failure where which == .description: return nil
    default: throw Failure("An app could not tell of a field.")
    }
}

/// How a field stands to its row in the look. Renamed is one of the same kind under another name.
enum FieldNow: String, Encodable {
    case same, renamed, secure, unread, changed

    /// `there` is what stands at its place now, with nil for what cannot be read.
    init(looked: FieldName, there: [FieldName?]) {
        let read = there.compactMap { $0 }
        if read.contains(where: \.isSecure) { self = .secure; return }
        if read.count < there.count { self = .unread; return }
        self = read.contains(looked) ? .same : read.contains { $0.role == looked.role } ? .renamed : .changed
    }
}

/// What a field holds, as text. Nil for anything but a text or a number.
func heldText(_ value: Any?) -> String? { value as? String ?? (value as? NSNumber)?.stringValue }

/// The parts with a place, from the given windows down, and whether all that was searched could be read. What hangs over their edge counts too, and a part without a size of its own is looked into. Everywhere looks into every part, wherever it lies.
func partsAt<Part>(_ place: CGPoint, everywhere: Bool, from windows: [Part], most: Int, children: (Part) throws -> [Part], frame: (Part) throws -> CGRect?) -> (parts: [Part], isWhole: Bool) {
    var (isWhole, read) = (true, 0)
    func inside(_ part: Part) -> [Part] {
        guard let all = try? children(part) else { isWhole = false; return [] }
        return all
    }
    func at(_ part: Part) -> CGRect? {
        do { return try frame(part) ?? .zero } catch { isWhole = false; return nil }
    }
    var found = windows.filter { at($0).map { isAt(place, $0) } ?? false }
    var next = windows.flatMap(inside)
    while !next.isEmpty {
        read += next.count
        guard read <= most else { return (found, false) }
        let framed = next.compactMap { part in at(part).map { (part: part, frame: $0) } }
        found += framed.filter { isAt(place, $0.frame) }.map(\.part)
        next = framed.filter { everywhere || isAt(place, $0.frame) || $0.frame.isEmpty }.flatMap { inside($0.part) }
    }
    return (found, isWhole)
}

/// Reads the fields of an app's windows. `shown` is what the app itself says it shows at a place.
struct Fields<Part> {
    let windows: [Part]
    let most: Int
    let shown: (CGPoint) -> [Part]
    let children: (Part) throws -> [Part]
    let frame: (Part) throws -> CGRect?
    let read: (Part) -> [FieldName?]

    /// How a field stands to its row in the look, by what lies at its place now, with that field when it is the same.
    func now(_ looked: FieldName, at place: CGPoint, everywhere: Bool) -> (is: FieldNow, part: Part?) {
        let shown = shown(place)
        let near = standing(looked, place, shown, everywhere: false)
        // What is scrolled out of sight lies outside of what holds it, so every part of the window is searched for it.
        guard everywhere, near.is == .renamed || near.is == .changed else { return near }
        return standing(looked, place, shown, everywhere: true)
    }

    /// How the field stands that a text has begun in, wherever its page has moved it. Nil when it is there no more.
    func since(_ looked: FieldName, _ part: Part) -> FieldNow? {
        guard let at = try? frame(part), !at.isEmpty else { return nil }
        let own = read(part)
        let place = CGPoint(x: at.midX, y: at.midY)
        let around = standing(looked, place, shown(place), everywhere: false).is
        if around == .secure || around == .unread { return around }
        return FieldNow(looked: looked, there: own)
    }

    private func standing(_ looked: FieldName, _ place: CGPoint, _ shown: [Part], everywhere: Bool) -> (is: FieldNow, part: Part?) {
        let (parts, isWhole) = partsAt(place, everywhere: everywhere, from: windows, most: most, children: children, frame: frame)
        let there = (shown + parts).flatMap { part in read(part).map { (name: $0, part: part) } }
        let field = FieldNow(looked: looked, there: there.map(\.name) + (isWhole ? [] : [nil]))
        return (field, field == .same ? there.first { $0.name == looked }?.part : nil)
    }
}

func isAt(_ place: CGPoint, _ frame: CGRect) -> Bool { frame.insetBy(dx: -1, dy: -1).contains(place) }

/// Stop retires the permission held by workers for this row. Never hold the lock
/// over an accessibility call: an app that stops answering cannot hold up Stop.
final class WindowUse: Sendable {
    private let ended = OSAllocatedUnfairLock(initialState: false)
    var stopped: Bool { ended.withLock { $0 } }
    func stop() { ended.withLock { $0 = true } }

    func raise(_ window: () -> Void, front: () -> Void) {
        guard !stopped else { return }
        window()
        if !stopped { front() }
    }
}

/// The bar can show the same Tendy again after Stop. Old workers keep the retired use.
struct WindowUses {
    private var active: [String: WindowUse] = [:]

    subscript(_ tendy: String?) -> WindowUse? { tendy.flatMap { active[$0] } }

    mutating func show(_ tendies: [String]) {
        for (id, use) in active where !tendies.contains(id) {
            use.stop()
            active[id] = nil
        }
        for id in tendies where active[id] == nil { active[id] = WindowUse() }
    }
}

/// A field of a page right before its value is set.
struct Focused {
    /// Whether it has the keyboard of its page, or `front` where its window has to come to the front first.
    enum Keyboard: String, Encodable { case has, none, front }

    let field: FieldNow
    let keyboard: Keyboard

    /// Chrome's pages give a field the keyboard wherever their window is. Others bring their app to the front for it, so there it is only given in front.
    init(_ field: FieldNow, use: WindowUse, isChrome: Bool, isFront: () -> Bool, isSecure: () -> Bool, isPersons: () -> Bool, has: () -> Bool, gives: () -> Void, waits: () -> Void, again: () -> FieldNow) {
        guard field == .same, isChrome || isFront() else {
            (self.field, keyboard) = (field, field == .same ? .front : .none)
            return
        }
        guard !isSecure(), !isPersons(), takesKeyboard(use: use, has: has, gives: gives, waits: waits) else { (self.field, keyboard) = (field, .none); return }
        // A page can change a field once it has the keyboard, or take the keyboard on to another.
        self.field = again()
        keyboard = has() ? .has : .none
    }
}

/// Whether what has the keyboard is that part of a page, or lies inside it.
func isInside<Part>(_ part: Part, _ focused: Part?, same: (Part, Part) -> Bool, around: (Part) -> Part?) -> Bool {
    var one = focused
    for _ in 0..<8 {
        guard let now = one else { return false }
        if same(now, part) { return true }
        one = around(now)
    }
    return false
}

/// Whether what the person types now may go to an app. macOS names one for the keyboard, or 0 for none, as it often does with Chrome. While the person writes in a panel, such as Home's chat, the app in front beneath it gets the keyboard back. In doubt it may. It goes by app, since the driver moves the keyboard between the windows of one.
func mayBeTypedIn(_ pid: pid_t, named: pid_t, front: pid_t, top: pid_t?) -> Bool {
    [named, front, top].contains(pid) || (named == 0 && front == -1)
}

/// Who has the keyboard, seen from an app.
enum Keys: String, Encodable {
    case here
    /// Something that lies over the app in front, such as Home's chat or a search of macOS.
    case over
    /// Another app, or the desktop, where the person went.
    case away
    /// macOS names nobody, as it often does with Chrome.
    case unknown

    /// By the program macOS names for the keyboard, or 0 for none, and the app in front, or -1 for none.
    init(of pid: pid_t, named: pid_t, front: pid_t) {
        self = switch named {
        case 0: .unknown
        case pid: .here
        default: front == -1 || named == front ? .away : .over
        }
    }
}

/// Whether the person is in the way of giving a field in their app the keyboard: until the Tendy has taken over, and then until whoever may have it over that app was asked to let go.
func isInTheWay(persons: Bool, _ keys: Keys, _ step: Question.Step) -> Bool {
    guard persons else { return false }
    return switch step {
    case .behind: true
    case .over: keys != .here
    case .asked, .raised: keys != .here && keys != .unknown
    }
}

/// The field that each window's text has begun in, for the further pieces of that text and to read what it holds.
struct Begun<Part> {
    private var fields: [UInt32: (looked: Question.Looked, part: Part)] = [:]

    mutating func begins(_ window: UInt32, _ looked: Question.Looked, in part: Part?) {
        // A window that is gone leaves its field here.
        if fields.count >= 50 { fields = [:] }
        fields[window] = part.map { (looked, $0) }
    }

    /// How that field stands for a further piece. Once the field itself is gone, only one of the same name takes its place.
    func stands(_ window: UInt32, _ looked: Question.Looked, since: (Part) -> FieldNow?, now: () -> (is: FieldNow, part: Part?)) -> (is: FieldNow, part: Part?) {
        if let field = fields[window], field.looked == looked, let since = since(field.part) { return (since, field.part) }
        let found = now()
        return found.is == .renamed ? (.changed, nil) : found
    }
}

/// Gives a field the keyboard of its page, unless it has it, and says whether it has it then.
func takesKeyboard(use: WindowUse, has: () -> Bool, gives: () -> Void, waits: () -> Void) -> Bool {
    if has() { return !use.stopped }
    guard !use.stopped else { return false }
    gives()
    for _ in 0..<30 {
        if use.stopped { return false }
        if has() { return true }
        waits()
    }
    return has()
}

/// Whether the field a text goes into still has the cursor, which a page can move after any letter.
enum TextCursor: Equatable, Encodable {
    case there, unread
    /// The app identifies a non-password field, but its location cannot be compared.
    case plain
    case moved(FieldName)

    /// `isIn` says whether the field that is typed into has it, and is nil without such a field. `now` is nil when what has it cannot be read.
    init(isIn: Bool?, now: FieldName?, isSeen: Bool) {
        guard let now else { self = .unread; return }
        // A page that nobody sees can say late where its cursor is, and a password field is not risked for that.
        if now.isSecure || (isIn == false && isSeen) { self = .moved(now) }
        else { self = isIn == true ? .there : .plain }
    }

    private enum Key: CodingKey { case `is`, role, name, isPassword }
    func encode(to encoder: Encoder) throws {
        var said = encoder.container(keyedBy: Key.self)
        switch self {
        case .there: try said.encode("there", forKey: .is)
        case .plain: try said.encode("plain", forKey: .is)
        case .unread: try said.encode("unread", forKey: .is)
        case .moved(let now):
            try said.encode("moved", forKey: .is)
            try said.encode(now.role, forKey: .role)
            try said.encode(now.name, forKey: .name)
            try said.encode(now.isSecure, forKey: .isPassword)
        }
    }
}

/// What a field holds, and where its page has the cursor, read in that order. A letter that shows can have its page take the cursor on, so a cursor from before that letter says nothing.
struct Typed {
    let holds: String?
    let cursor: TextCursor?

    init(holds: () -> String?, cursor: () -> TextCursor?) {
        self.holds = holds()
        self.cursor = cursor()
    }
}

/// Whether a row of a look shows at its middle: it is what the app shows there, or holds that. Something else can lie over it, such as a header that stays while the rows scroll.
func showsRow<Part>(_ row: FieldName, at place: CGPoint, _ shown: [Part], read: (Part) -> [FieldName?], frame: (Part) -> CGRect?) -> Bool {
    shown.contains { part in
        frame(part).map { abs($0.midX - place.x) < 2 && abs($0.midY - place.y) < 2 } == true && read(part).contains(row)
    }
}

/// A comparison needs a place outside the target. Try the side margins
/// before the corners, where sticky headers and footers often cover the page.
/// A new attempt may try another edge. Never mix replies from two edges in one check.
func otherPlaces(in page: CGRect, around part: CGRect?) -> [CGPoint] {
    let inner = page.insetBy(dx: 3, dy: 3)
    guard !inner.isNull, !inner.isEmpty else { return [] }
    let edges = [
        CGPoint(x: inner.maxX, y: inner.midY), CGPoint(x: inner.minX, y: inner.midY),
        CGPoint(x: inner.maxX, y: inner.maxY), CGPoint(x: inner.minX, y: inner.minY),
    ]
    return edges.filter { part?.contains($0) != true }
}

/// How long a page may take to say by itself what lies at a place.
let WORD_WITHIN_MS = 5_000
/// A stalled renderer can take another turn for each hit test already in its queue.
private let PAGE_TURN_MS = 600
/// Once the comparison has arrived, do not accept a much later change of the cache.
private let TARGET_WITHIN_MS = 1_500

/// Each asynchronous hit test can still be waiting when its caller returns.
/// Serialize probes per app and count time spent doing other work as idle time.
/// No window contents or element references are kept between calls.
final class PageChecks: Sendable {
    struct Turn {
        let delay: Int
        let retry: Bool
        let edge: Int
    }
    private struct Slot {
        let available: Int
        let retryUntil: Int
        let quiet: Bool
        let edge: Int
    }
    private let slots = OSAllocatedUnfairLock(initialState: [pid_t: Slot]())
    private let longestWait = 6 * PAGE_TURN_MS
    private let quiet = 2 * WORD_WITHIN_MS

    /// Give a new request the rest of the previous quiet interval. Nothing
    /// is probed while waiting. Only begin can reserve a fresh check.
    func settled(_ pid: pid_t, use: WindowUse, now: () -> Int, waits: (Int) -> Void) -> Bool {
        let until = slots.withLock { slots -> Int? in
            guard let last = slots[pid], last.quiet else { return nil }
            return last.available
        }
        if let until {
            while !use.stopped {
                let left = until - now()
                if left <= 0 { break }
                waits(min(50, left))
            }
        }
        return !use.stopped
    }

    func begin(_ pid: pid_t, at now: Int) -> Turn? {
        slots.withLock { slots in
            // Retain only the side to try, for one interval beyond the retry.
            slots = slots.filter { $0.value.available > now || $0.value.retryUntil > now - quiet }
            let previous = slots[pid]
            let delay = max(0, (previous?.available ?? now) - now)
            // A check in progress, or still cooling down. Asking again cannot
            // extend that interval indefinitely.
            guard delay <= longestWait, delay == 0 || previous?.quiet != true else { return nil }
            slots[pid] = Slot(available: Int.max, retryUntil: 0, quiet: false, edge: 0)
            let retry = previous.map { $0.retryUntil > now } ?? false
            return Turn(delay: delay, retry: retry, edge: previous?.edge ?? 0)
        }
    }

    func end(_ pid: pid_t, at now: Int, web: Bool, confirmed: Bool, turn: Turn, unresolved: Bool = false) {
        // A nested frame or a comparison we never saw can answer out of
        // order. A normal hit leaves up to five samples plus the driver's
        // own check. Count failures after the wait as well as during it.
        let hold = unresolved || (!confirmed && turn.retry)
        let interval = hold ? quiet : longestWait
        let retryUntil = confirmed ? now : now + interval + quiet
        let edge = confirmed ? turn.edge : turn.edge + 1
        slots.withLock { $0[pid] = web ? Slot(available: now + interval, retryUntil: retryUntil, quiet: hold, edge: edge) : nil }
    }
}

/// Chrome answers from its cache while the page processes a hit test. Find a part
/// spanning both places and wait for it to appear at the target. A timeout,
/// or the spanning part itself, never confirms a hit.
func pagesWord<Place, Part>(at target: Place, for pid: pid_t, checks: PageChecks, others: (Part) -> [Place], ask: (Place) -> Part?, isWeb: (Part) -> Bool?, isPage: (Part) -> Bool, spans: (Part) -> Bool, same: (Part, Part) -> Bool, now: () -> Int, waits: (Int) -> Void, nested: () -> Bool = { false }, covered: Bool = false) -> Part? {
    guard let turn = checks.begin(pid, at: now()) else { return nil }
    if turn.delay > 0 { waits(turn.delay) }
    // A hit test may still be queued when its first answer is unreadable.
    // Only a known native control can skip the quiet interval.
    var (isPageCheck, confirmed) = (true, false)
    var unresolved = false
    defer { checks.end(pid, at: now(), web: isPageCheck, confirmed: confirmed, turn: turn, unresolved: nested() || unresolved) }
    let limit = now() + WORD_WITHIN_MS
    var deadline = limit
    var probes = 0
    func read(_ place: Place, after delay: Int = 0) -> Part? {
        // Allow two final cross-checks without waiting once out of probes.
        guard probes < 11, now() + delay < deadline else { return nil }
        if delay > 0 { waits(delay) }
        probes += 1
        guard now() < deadline, let part = ask(place), now() < deadline else { return nil }
        return part
    }
    guard var here = read(target), let web = isWeb(here) else { return nil }
    isPageCheck = web
    guard web else { return here }

    // If the whole page is already cached, we cannot see it arrive.
    while isPage(here) {
        guard probes < 3, let next = read(target, after: PAGE_TURN_MS) else { return nil }
        here = next
    }

    // A reply from a rejected edge can evict the comparison after it was
    // seen. Chrome would then give the target by geometry alone. Change
    // edges only on a fresh attempt, after the pending replies have drained.
    let places = others(here)
    guard !places.isEmpty else { return nil }
    unresolved = true
    let other = places[turn.edge % places.count]
    // A cold accessibility tree can miss one edge reading. Ask that same
    // place once more within both limits. Never retry a mismatch or a click.
    var missedEdge = false
    func edge(after delay: Int) -> Part? {
        let before = probes
        if let answer = read(other, after: delay) { return answer }
        guard !missedEdge, probes > before else { return nil }
        missedEdge = true
        return read(other)
    }
    // Leave a little more than a full turn at the edge. A late comparison
    // may be a reply still queued from the last check.
    guard let first = edge(after: PAGE_TURN_MS), !same(first, here), spans(first),
          let mark = edge(after: 700), !same(mark, here), spans(mark),
          // A covered renderer can take a quarter second to publish the edge.
          let arrived = read(target, after: covered ? PAGE_TURN_MS / 2 : 0),
          same(arrived, mark) else { return nil }
    unresolved = false
    deadline = min(deadline, now() + TARGET_WITHIN_MS)
    var waited = false
    while let next = read(target, after: PAGE_TURN_MS) {
        if same(next, mark) {
            waited = true
            continue
        }
        guard isWeb(next) == true, now() < deadline else { return nil }
        // A stalled renderer can keep returning the old target indefinitely.
        // Ask about the same edge again, then require it to appear at the
        // target before the target can confirm itself a second time.
        deadline = limit
        unresolved = true
        func atEdge(after ms: Int) -> Bool {
            guard let answer = read(other, after: ms) else { return false }
            return same(answer, mark) || (isPage(next) && same(answer, next))
        }
        // Check immediately: a sidebar can be in the cache only briefly.
        guard atEdge(after: 0) else { return nil }
        // A covered renderer can coalesce the immediate probe with the last
        // target read. Ask again in a separate turn and allow time for both
        // the marker and the fresh target to reach the accessibility cache.
        let throttled = covered && waited
        let settle: Int
        if throttled {
            guard atEdge(after: PAGE_TURN_MS / 2) else { return nil }
            settle = PAGE_TURN_MS / 2
        } else if waited {
            // Leave a turn and 150 ms for the final answer.
            settle = max(0, limit - now() - PAGE_TURN_MS - 150)
        } else {
            guard atEdge(after: 700) else { return nil }
            settle = PAGE_TURN_MS
        }
        guard let displaced = read(target, after: settle) else { return nil }
        if !same(displaced, mark) {
            // An immediate target answer can already have replaced the marker.
            // Try to observe it once more, never accepting the target alone.
            guard !covered, !waited, same(displaced, next), atEdge(after: 0),
                  let fast = read(target, after: 15), same(fast, mark) else { return nil }
        }
        unresolved = false
        guard let final = read(target, after: PAGE_TURN_MS) else { return nil }
        if throttled {
            guard same(final, next) || same(final, mark),
                  let late = read(target, after: PAGE_TURN_MS / 2), same(late, next) else { return nil }
        } else if !same(final, next) { return nil }
        confirmed = true
        return next
    }
    return nil
}

/// Whether any of a window shows. Only windows of apps cover one: what the bar, the driver and macOS draw over everything lets it show.
func shows(_ window: UInt32, in panes: [Pane]) -> Bool {
    guard let at = panes.firstIndex(where: { $0.number == window }), let frame = panes[at].bounds else { return false }
    let ours = drawings(panes)
    let over = panes[..<at].filter { $0.layer == 0 && !ours.contains($0.number) }.compactMap(\.bounds)
    return stride(from: frame.minX + 1, to: frame.maxX, by: 12).contains { x in
        stride(from: frame.minY + 1, to: frame.maxY, by: 12).contains { y in !over.contains { $0.contains(CGPoint(x: x, y: y)) } }
    }
}

/// What an app says has its cursor.
struct Cursor {
    let role: String
    /// Whether it shows nothing inside itself.
    let isEmpty: Bool
}

/// Whether macOS hides keys from listeners, as it does while a password is typed anywhere.
enum Secure: String, Encodable {
    case off, on
    /// Only left on by this app, whose page has the cursor in no field any more. A click into another field ends it.
    case left

    /// Whatever may take a password counts as taking one: a terminal does in a plain text area, and a page that shows nothing may in a field nobody sees.
    init(isOn: Bool, holder: pid_t?, app: pid_t, cursor: Cursor?) {
        let isInNoField = cursor.map { $0.role == "AXWebArea" && !$0.isEmpty } ?? false
        self = !isOn ? .off : holder == app && isInNoField ? .left : .on
    }
}

/// A window right before it is acted in.
struct Standing: Encodable {
    let pid: pid_t
    let app: Identity
    let secure: Secure
    /// Whether an Open or Save panel of its app is up, or another panel that macOS draws lies over it.
    let panel: Over
    /// Read only when points were asked about.
    let pointer: Pointer?
    /// Whether the app said what lies at the points, where it was asked for that. A page can fail to say it in time.
    let isTold: Bool?
    /// Whether what a look showed at a place can still be there. Read only when that was asked about.
    let isThere: Bool?
    /// Whether a row still shows where it was in the look. Read only when one was asked about.
    let row: Bool?
    /// Read only when a field was asked about.
    let field: FieldNow?
    /// Whether what the person types now may go to that app.
    let persons: Bool
    let keys: Keys
    /// Whether that field has the keyboard of its page. Read only when it was to be given that.
    let keyboard: Focused.Keyboard?
    /// Read only for a further piece of a text.
    let cursor: TextCursor?
    /// What that field holds, where that was asked and can be read.
    let holds: String?
}

/// What a pointer sent to a window would meet.
struct Pointer: Encodable {
    /// Whether the window's app is the one in front.
    let front: Bool
    /// Whether a pointer at every point asked about reaches the window.
    let lands: Bool
    /// Whether Home's Tendy, with its line or its chat, is what would catch it.
    let home: Bool
}

/// An app that is to be opened.
struct Found: Encodable {
    let path: String
    let app: Identity
    /// Whether what the person types now may go to that app.
    let persons: Bool
    let keys: Keys
}

/// Whether a program that runs is that app, or another copy of it.
func isRunning(_ program: URL?, _ bundle: String?, as app: URL, _ wanted: String) -> Bool { program == app || (wanted != "" && bundle == wanted) }

struct Hidden: Encodable {
    let kind = "hidden"
}

/// An app in front that the person has not allowed.
struct Named: Encodable {
    let kind = "named"
    let app: String
}

struct Glance: Encodable {
    let kind = "seen"
    let fingerprint: String
    let app: String
    let title: String
    let text: String
    /// Whose windows were read.
    let of: Set<Signed>
    /// The process the title and the text are of.
    let pid: pid_t
}

/// Whether what was read of an app may still be told.
struct Still: Encodable {
    let still: Bool
}

struct Shot: Encodable {
    /// Nil when no window may be in a picture.
    let jpeg: Data?
    let of: Set<Signed>
    /// The app in front, when it is one the person has not allowed.
    let front: String?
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

// Bundle keeps what it first read for as long as the program runs, and the bar runs on while apps are replaced.
func appInfo(_ app: URL) -> [String: Any] {
    CFBundleCopyInfoDictionaryInDirectory(app as CFURL) as? [String: Any] ?? [:]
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
                let info = appInfo(folder)
                names += ["CFBundleName", "CFBundleDisplayName"].compactMap { info[$0] as? String }
                if let id = info["CFBundleIdentifier"] as? String { names += [id] + running(id) }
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

/// An app by its signature, as the person allowed it.
struct Signed: Codable, Hashable {
    let bundle: String
    let team: String
}

/// A picture, and the apps whose windows are in it.
struct Picture<Image> {
    let image: Image
    let of: Set<Signed>
}

/// Which apps may be seen, for one reading. Who made an app takes a moment to read, so that is done once for each.
@MainActor
final class Look {
    private let allowed: Set<Signed>
    private let who: (pid_t) -> Identity
    private let over: (pid_t) -> Over
    private var read: [pid_t: Identity] = [:]
    private var panels: [pid_t: Over] = [:]

    init(allowing allowed: Set<Signed>, who: @escaping (pid_t) -> Identity, over: @escaping (pid_t) -> Over) {
        (self.allowed, self.who, self.over) = (allowed, who, over)
    }

    func identity(_ pid: pid_t) -> Identity {
        let app = read[pid] ?? who(pid)
        read[pid] = app
        return app
    }

    func isAllowed(_ pid: pid_t) -> Bool {
        let app = identity(pid)
        return !app.team.isEmpty && !app.tend && !app.left && !app.service && allowed.contains(app.signed)
    }

    /// An app that has an Open or Save panel up, or may have, shows nothing: such a panel lists any file.
    func shows(_ pid: pid_t) -> Bool {
        guard isAllowed(pid) else { return false }
        let state = panels[pid] ?? over(pid)
        panels[pid] = state
        return state == .none
    }

    func shown<Window>(_ windows: [(window: Window, pid: pid_t)]) -> [Window] { windows.filter { shows($0.pid) }.map(\.window) }

    /// Takes a picture that names the windows in it, and judges them anew afterwards. Nil when there is none to take, or one in it may not be seen by now.
    func picture<Window: Hashable, Image>(of windows: [(window: Window, pid: pid_t)], again: () async throws -> (Look, [(window: Window, pid: pid_t)]),
                                          take: ([Window]) async throws -> Image) async throws -> Picture<Image>? {
        let named = windows.filter { shows($0.pid) }
        guard !named.isEmpty else { return nil }
        let image = try await take(named.map(\.window))
        let (look, now) = try await again()
        let owners = Dictionary(now.map { ($0.window, $0.pid) }, uniquingKeysWith: { first, _ in first })
        guard named.allSatisfy({ (owners[$0.window] ?? $0.pid) == $0.pid && look.shows($0.pid) }) else { return nil }
        return Picture(image: image, of: Set(named.map { identity($0.pid).signed }))
    }
}

/// What may be told of the app in front. Nothing at all of one the person leaves out, of Tend itself, or while a file panel is up.
enum Front: Equatable { case shown, named(String), hidden }

@MainActor
func front(_ pid: pid_t, _ look: Look) -> Front {
    let app = look.identity(pid)
    if app.tend || app.left || app.service || app.name.isEmpty { return .hidden }
    if !look.isAllowed(pid) { return .named(app.name) }
    return look.shows(pid) ? .shown : .hidden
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
    case glance, still, shot, app, listen, allow, grants, bar
}

struct Request: Decodable {
    let action: Action
    private let fields: KeyedDecodingContainer<Field>

    private enum Field: CodingKey {
        case action, exclude, allowed, app, pid, senses, hints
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

    func allowed() throws -> Set<Signed> { try fields.decode(Set<Signed>.self, forKey: .allowed) }
    func app() throws -> String { try fields.decode(String.self, forKey: .app) }
    func pid() throws -> pid_t { try fields.decode(pid_t.self, forKey: .pid) }

    func senses() throws -> [Sense] {
        try fields.decode([Sense].self, forKey: .senses)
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
    /// Where the overlay shows the Tendy, which comes out from there to take over and goes back there. Nil under the bar.
    let stands: Act.Spot?
}

/// What the Tendy that has this Mac does now, and where, from the top left of the main screen. Once it is back where it came out from, it leaves.
struct Act: Decodable, Equatable {
    enum Deed: String, Decodable { case click, type, go, leave }
    struct Spot: Decodable, Equatable {
        let x: CGFloat
        let y: CGFloat
    }
    let does: Deed
    let at: Spot?
}

/// What the daemon sends the bar. Each line says too whether its windows are kept out of screen recordings and shares.
struct Sent: Decodable {
    let rows: [Row]?
    let act: Act?
    let outOfCaptures: Bool?
}

/// What the daemon asks the bar about the Mac. The number it asked with comes back with the answer.
struct Question: Decodable {
    enum Action: String, Decodable { case menus, owners, window, app, release, arrived }
    let ask: Int
    let tendy: String?
    let action: Action
    private let fields: KeyedDecodingContainer<Field>

    private enum Field: CodingKey { case ask, action, tendy, exclude, pid, app, raise, window, windows, points, asks, was, row, field, begun, gives, sure, reads, cursor }

    init(from decoder: Decoder) throws {
        fields = try decoder.container(keyedBy: Field.self)
        ask = try fields.decode(Int.self, forKey: .ask)
        tendy = try fields.decodeIfPresent(String.self, forKey: .tendy)
        action = try fields.decode(Action.self, forKey: .action)
    }

    func excluded() throws -> [String] { try fields.decode([String].self, forKey: .exclude) }
    func pid() throws -> pid_t { try fields.decode(pid_t.self, forKey: .pid) }
    /// The window that is acted in.
    func window() throws -> UInt32 { try fields.decode(UInt32.self, forKey: .window) }
    func points() throws -> [CGPoint]? { try fields.decodeIfPresent([Act.Spot].self, forKey: .points)?.map { CGPoint(x: $0.x, y: $0.y) } }
    /// Whether the app is to say first what lies at those points, since the driver goes by that.
    func asks() throws -> Bool { try fields.decodeIfPresent(Bool.self, forKey: .asks) ?? false }
    /// What a look showed at the first of those points.
    func was() throws -> Looked? { try fields.decodeIfPresent(Looked.self, forKey: .was) }
    /// A row that has to show at its middle.
    func row() throws -> Looked? { try fields.decodeIfPresent(Looked.self, forKey: .row) }
    /// A field by its row in a look, with its middle from the corner of the window.
    struct Looked: Decodable, Equatable, Sendable {
        let role: String
        let name: String
        let x: CGFloat
        let y: CGFloat
    }
    func field() throws -> Looked? { try fields.decodeIfPresent(Looked.self, forKey: .field) }
    /// How far a Tendy came that wants the field to have the keyboard of its page: it works from behind, has taken over, has also had Home's chat asked, or has had the window brought to the front as well.
    enum Step: String, Decodable { case behind, over, asked, raised }
    /// Nil when that field is not to be given the keyboard.
    func gives() throws -> Step? { try fields.decodeIfPresent(Step.self, forKey: .gives) }
    /// Whether the driver was asked about a panel that the Mac cannot tell, and saw none.
    func sure() throws -> Bool { try fields.decodeIfPresent(Bool.self, forKey: .sure) ?? false }
    /// Whether a text has begun in that field already.
    func begun() throws -> Bool { try fields.decodeIfPresent(Bool.self, forKey: .begun) ?? false }
    /// Whether to read what has the cursor, since letters go there.
    func cursor() throws -> Bool { try fields.decodeIfPresent(Bool.self, forKey: .cursor) ?? false }
    /// Whether to read what the field holds.
    func reads() throws -> Bool { try fields.decodeIfPresent(Bool.self, forKey: .reads) ?? false }
    func windows() throws -> [UInt32] { try fields.decode([UInt32].self, forKey: .windows) }
    /// Whether to bring it to the front first.
    func raise() throws -> Bool { try fields.decodeIfPresent(Bool.self, forKey: .raise) ?? false }
    /// An app a Tendy wants to open, by name, bundle id or path.
    func app() throws -> String { try fields.decode(String.self, forKey: .app) }
}

extension FieldName {
    init(_ looked: Question.Looked) { self.init(role: looked.role, name: looked.name, isSecure: false) }
}

private let saying = NSLock()

/// One line at a time, since answers come from many threads.
func say(_ line: Data) {
    saying.withLock { FileHandle.standardOutput.write(line) }
}

private struct Answered<Said: Encodable>: Encodable {
    let kind = "answer"
    let ask: Int
    let said: Said?
}

func answerLine<Said: Encodable>(_ ask: Int, _ said: Said) throws -> Data {
    try JSONEncoder().encode(Answered(ask: ask, said: said)) + Data("\n".utf8)
}

func noAnswerLine(_ ask: Int) -> Data {
    Data("{\"kind\":\"answer\",\"ask\":\(ask)}\n".utf8)
}

func stopLine(_ tendy: String) throws -> Data {
    try JSONEncoder().encode(["kind": "stop", "tendy": tendy]) + Data("\n".utf8)
}

let ESCAPE: UInt16 = 53

/// An event a program posted names that program. One from the keyboard or the mouse names none.
func byHand(_ event: CGEvent?) -> Bool {
    event?.getIntegerValueField(.eventSourceUnixProcessID) == 0
}

/// Who made the last press of each mouse button, as far as anyone heard. It keeps no place, no app and no time.
struct Presses {
    private var isByHand: [CGMouseButton: Bool] = [:]

    mutating func hear(_ event: CGEvent?) {
        let hand = byHand(event)
        switch event?.type {
        case .leftMouseDown: isByHand[.left] = hand
        case .rightMouseDown: isByHand[.right] = hand
        case .leftMouseUp: up(.left, byHand: hand)
        case .rightMouseUp: up(.right, byHand: hand)
        default: break
        }
    }

    mutating func up(_ button: CGMouseButton, byHand hand: Bool) {
        if hand || isByHand[button] == false { isByHand[button] = nil }
    }

    /// Those that are down, but the ones a hand pressed last. One of which no press was heard is let go too: a button that stays down is worse than a drag of the person's that ends early.
    func toLetGo(of down: Set<CGMouseButton>) -> Set<CGMouseButton> { down.filter { isByHand[$0] != true } }
}
