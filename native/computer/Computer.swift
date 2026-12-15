import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

struct Failure: Error {
    let reason: String
    init(_ reason: String) { self.reason = reason }
    static let invalid = Failure("Invalid Mac input.")
    static let changed = Failure("The Mac display or focus changed. Look again with computer.screen.")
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

struct View: Equatable {
    let display: CGDirectDisplayID
    let bounds: CGRect
    let application: pid_t
    let window: String
    let width: Int
    let height: Int

    init(display: CGDirectDisplayID, bounds: CGRect, application: pid_t, window: String) {
        self.display = display
        self.bounds = bounds
        self.application = application
        self.window = window
        let scale = min(1, 1280 / max(bounds.width, bounds.height))
        width = Int((bounds.width * scale).rounded())
        height = Int((bounds.height * scale).rounded())
    }

    var target: String { "\(display)/\(bounds)/\(application)/\(window)" }

    func checkKeyboardFocus(_ focused: () throws -> pid_t) throws {
        guard try focused() == application else { throw Failure.changed }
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
        guard view.width == source.width, view.height == source.height else { throw Failure.changed }
        width = view.width
        height = view.height
        target = view.target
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

enum Action: String, Decodable { case screen, move, click, scroll, drag, key, type }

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
        guard try fields.decode(String.self, forKey: .target) == view.target else { throw Failure.changed }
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

func deliver(_ events: [CGEvent], check: () throws -> Void, post: (CGEvent) -> Void) throws {
    var previous: CGEvent?
    for event in events {
        do {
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
