import Foundation
import CoreGraphics
import ApplicationServices

@main
enum Tests {
    static func refused(_ words: String, _ attempt: () throws -> Void) throws {
        do {
            try attempt()
            preconditionFailure("Expected a refusal about \(words).")
        } catch let failure as Failure {
            precondition(failure.reason.contains(words), failure.reason)
            if failure.reason.contains("Accessibility") {
                precondition(!failure.reason.contains("Look again with computer.screen"), failure.reason)
            }
            if ["keyboard focus", "foreground window", "moved or resized", "display bounds"].contains(words) {
                precondition(failure.reason.contains("Look again with computer.screen"), failure.reason)
            }
        }
    }

    static func main() throws {
        let helper = URL(fileURLWithPath: CommandLine.arguments[0]).standardizedFileURL
        let daemon = helper.deletingLastPathComponent().appendingPathComponent("tend-daemon")
        precondition((try? claim(helper: helper, parent: URL(fileURLWithPath: "/bin/sh"))) == nil)
        precondition((try? claim(helper: helper, parent: URL(fileURLWithPath: "/elsewhere/tend-daemon"))) == nil)
        let lock = try claim(helper: helper, parent: daemon)
        precondition((try? claim(helper: helper, parent: daemon)) == nil)
        try lock.close()
        try claim(helper: helper, parent: daemon).close()
        let view = View(display: 1, bounds: CGRect(x: 0, y: 0, width: 2560, height: 1600), application: 7, window: 10, windowBounds: CGRect(x: 0, y: 0, width: 500, height: 300))
        precondition(view.width == 1280 && view.height == 800)
        let portrait = View(display: 2, bounds: CGRect(x: 0, y: 0, width: 1200, height: 1920), application: 8, window: kCGNullWindowID, windowBounds: nil)
        precondition(portrait.width == 800 && portrait.height == 1280)
        func events(_ action: String, _ fields: [String: Any], on screen: View) throws -> [CGEvent] {
            var value = fields
            value["action"] = action
            value["target"] = try view.target
            let input = try JSONSerialization.data(withJSONObject: value)
            return try Request(input).events(on: screen)
        }
        let click: [String: Any] = ["x": 1279, "y": 799, "count": 2, "button": "right"]
        let double = try events("click", click, on: view)
        precondition(double.map(\.type) == [.mouseMoved, .rightMouseDown, .rightMouseUp, .rightMouseDown, .rightMouseUp])
        precondition(double.last!.getIntegerValueField(.mouseEventClickState) == 2)
        precondition(double.last!.location == CGPoint(x: 2559, y: 1599))
        let other = View(display: 1, bounds: view.bounds, application: 9, window: view.window, windowBounds: view.windowBounds)
        let resized = View(display: 1, bounds: view.bounds, application: 7, window: 10, windowBounds: view.bounds)
        let switched = View(display: 1, bounds: view.bounds, application: 7, window: 11, windowBounds: view.windowBounds)
        try refused("frontmost app") { _ = try events("click", click, on: other) }
        try refused("main display") { _ = try events("click", click, on: portrait) }
        let scaled = View(display: 1, bounds: portrait.bounds, application: 7, window: 10, windowBounds: view.windowBounds)
        try refused("display bounds") { _ = try events("key", ["key": "space", "modifiers": ["command"]], on: scaled) }
        let withoutWindow = try JSONSerialization.data(withJSONObject: [
            "action": "key", "key": "space", "modifiers": ["command"], "target": try portrait.target
        ])
        _ = try Request(withoutWindow).events(on: portrait)
        try refused("foreground window") { _ = try events("click", click, on: switched) }
        try refused("moved or resized") { _ = try events("click", click, on: resized) }
        precondition((try? events("move", ["x": 1280, "y": 0], on: view)) == nil)
        let drag = try events("drag", ["x": 0, "y": 0, "toX": 111, "toY": 100], on: view)
        precondition(drag[1].type == .leftMouseDown && drag[2].type == .leftMouseDragged)
        precondition(drag.last!.type == .leftMouseUp && drag.last!.location == CGPoint(x: 223, y: 201))
        var delivered: [CGEvent] = []
        do {
            try deliver(drag, check: {
                if delivered.count == 4 { throw Failure("Interrupted") }
            }, checkFocus: { preconditionFailure() }, post: { delivered.append($0) })
            preconditionFailure("An interrupted drag must stop.")
        } catch is Failure {
            precondition(delivered.count == 5 && delivered.last!.type == .leftMouseUp)
            precondition(delivered.last!.location == delivered[3].location)
        }
        let scroll = try events("scroll", ["x": 1, "y": 2, "direction": "down", "pixels": 80], on: view)
        precondition(scroll.last!.type == .scrollWheel && scroll.last!.getIntegerValueField(.scrollWheelEventPointDeltaAxis1) < 0)
        let keys = try events("key", ["key": "a", "modifiers": ["command", "shift"]], on: view)
        precondition(keys.map(\.type) == [.keyDown, .keyUp])
        precondition(keys[0].flags.contains([.maskCommand, .maskShift]) && keys[0].getIntegerValueField(.keyboardEventKeycode) == 0)
        let shortcut = try events("key", ["key": "space", "modifiers": ["command"]], on: view)
        var opened: [CGEventType] = []
        try deliver(shortcut, check: {}, checkFocus: {
            try view.checkKeyboardFocus({ .app(opened.isEmpty ? view.application : other.application) }, pause: { preconditionFailure() })
        }, post: { opened.append($0.type) })
        precondition(opened == [.keyDown, .keyUp])
        try refused("keyboard focus") {
            try deliver(shortcut, check: {}, checkFocus: {
                try view.checkKeyboardFocus({ .app(other.application) }, pause: { preconditionFailure() })
            }, post: { _ in preconditionFailure() })
        }

        for finalFocus in [KeyboardFocus.app(other.application), .failed(.application, .cannotComplete)] {
            var enumerated = false
            var posted: [CGEventType] = []
            let reason = finalFocus.isTransient ? "Accessibility" : "keyboard focus"
            try refused(reason) {
                try deliver(shortcut, check: {}, checkFocus: {
                    try view.checkPress(focus: { enumerated ? finalFocus : .app(view.application) }, current: {
                        enumerated = true
                        return view
                    }, pause: { preconditionFailure() })
                }, post: { posted.append($0.type) })
            }
            precondition(enumerated && posted.isEmpty)
        }

        try refused("post input") { try Action.key.checkAccess(canPost: false, trusted: { preconditionFailure() }) }
        for action in [Action.type, .key] {
            try refused("Accessibility") { try action.checkAccess(canPost: true, trusted: { false }) }
        }
        try Action.click.checkAccess(canPost: true, trusted: { preconditionFailure() })
        try Action.key.checkAccess(canPost: true, trusted: { true })

        var pauses = 0
        var recovered: [CGEventType] = []
        try deliver(shortcut, check: {}, checkFocus: {
            try view.checkKeyboardFocus({
                pauses == 0 ? .failed(.application, .cannotComplete) : .app(view.application)
            }, pause: { pauses += 1 })
        }, post: { recovered.append($0.type) })
        precondition(pauses == 1 && recovered == [.keyDown, .keyUp])
        pauses = 0
        try refused("keyboard focus") {
            try deliver(shortcut, check: {}, checkFocus: {
                try view.checkKeyboardFocus({
                    pauses == 0 ? .failed(.application, .noValue) : .app(other.application)
                }, pause: { pauses += 1 })
            }, post: { _ in preconditionFailure() })
        }
        precondition(pauses == 1)
        pauses = 0
        try refused("AXUIElementGetPid") {
            try view.checkKeyboardFocus({ .failed(.pid, .cannotComplete) }, pause: { pauses += 1 })
        }
        precondition(pauses == 2)
        try refused("AXError -25211") {
            try view.checkKeyboardFocus({ .failed(.application, .apiDisabled) }, pause: { preconditionFailure() })
        }
        try refused("AXUIElementCopyAttributeValue") {
            try view.checkKeyboardFocus({ .failed(.application, .attributeUnsupported) }, pause: { preconditionFailure() })
        }
        try refused("invalid") {
            try view.checkKeyboardFocus({ .invalid(.application) }, pause: { preconditionFailure() })
        }

        try refused("AXUIElementGetPid") {
            try view.checkKeyboardFocus({ .invalid(.pid) }, pause: { preconditionFailure() })
        }

        var cancelled: [CGEventType] = []
        do {
            try deliver(keys, check: {
                if !cancelled.isEmpty { throw Failure("Interrupted") }
            }, checkFocus: {}, post: { cancelled.append($0.type) })
            preconditionFailure("The key press must report the interruption.")
        } catch is Failure {
            precondition(cancelled == [.keyDown, .keyUp])
        }
        let text = "This is a long line🌱 and café\n👨‍👩‍👧‍👦"
        let typed = try events("type", ["text": text], on: view)
        var sent: [CGEventType] = []
        do {
            try deliver(typed, check: {}, checkFocus: {
                try view.checkKeyboardFocus({ .app(sent.count < 2 ? view.application : other.application) }, pause: { preconditionFailure() })
            }, post: { sent.append($0.type) })
            preconditionFailure("Typing must stop when the front application changes.")
        } catch is Failure {
            precondition(sent == [.keyDown, .keyUp])
        }
        let chunks = typed.filter { $0.type == .keyDown }.map { event in
            var units = [UniChar](repeating: 0, count: 20)
            var length = 0
            event.keyboardGetUnicodeString(maxStringLength: units.count, actualStringLength: &length, unicodeString: &units)
            return String(decoding: units.prefix(length), as: UTF16.self)
        }
        precondition(chunks.joined() == text && typed.count == chunks.count * 2)
        let context = CGContext(data: nil, width: view.width, height: view.height, bitsPerComponent: 8, bytesPerRow: 0,
                                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        let image = try Snapshot(view, context.makeImage()!)
        precondition(image.image.hasPrefix("/9j/") && image.width == 1280 && image.height == 800)
        print("Computer use passed with synthetic pixels and unposted events.")
    }
}
