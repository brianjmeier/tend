import ApplicationServices
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

struct Failure: Error {
    let reason: String
    init(_ reason: String) { self.reason = reason }
    static let invalid = Failure("Invalid Mac input.")
    static func newFrame(_ reason: String) -> Failure {
        Failure("\(reason) Look again with computer.screen.")
    }
    static let accessibility = "Check Accessibility for Tend or its daemon in System Settings under Privacy & Security."
    static let event = Failure("macOS could not create the input event.")
}

func claim(helper: URL, parent: URL) throws -> FileHandle {
    guard parent == helper.deletingLastPathComponent().appendingPathComponent("tend-daemon") else {
        throw Failure("Computer use only runs from the Tend daemon.")
    }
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
            if error == .apiDisabled { throw Failure("\(reason) \(Failure.accessibility)") }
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
        let data = NSMutableData()
        let failed = Failure("The Mac could not encode the screenshot.")
        guard let writer = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { throw failed }
        CGImageDestinationAddImage(writer, source, [kCGImageDestinationLossyCompressionQuality: 0.82] as CFDictionary)
        guard CGImageDestinationFinalize(writer), data.length <= 1_500_000 else { throw failed }
        image = data.base64EncodedString()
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
    case screen, move, click, scroll, drag, key, type

    func checkAccess(canPost: Bool, trusted: () -> Bool) throws {
        guard canPost else { throw Failure("The Mac cannot post input. \(Failure.accessibility)") }
        if (self == .key || self == .type) && !trusted() {
            throw Failure("The Mac needs Accessibility to verify keyboard focus. \(Failure.accessibility)")
        }
    }
}

struct Request: Decodable {
    let action: Action
    private let fields: KeyedDecodingContainer<Field>

    private enum Field: CodingKey {
        case action, target, x, y, toX, toY, button, count, direction, pixels, key, modifiers, text
    }

    init(_ data: Data) throws {
        self = try JSONDecoder().decode(Self.self, from: data)
    }

    init(from decoder: Decoder) throws {
        fields = try decoder.container(keyedBy: Field.self)
        action = try fields.decode(Action.self, forKey: .action)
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
        case .screen: throw Failure.invalid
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
