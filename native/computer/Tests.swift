import Foundation
import CoreGraphics

@main
enum Tests {
    static func main() throws {
        let helper = URL(fileURLWithPath: CommandLine.arguments[0]).standardizedFileURL
        let daemon = helper.deletingLastPathComponent().appendingPathComponent("tend-daemon")
        precondition((try? claim(helper: helper, parent: URL(fileURLWithPath: "/bin/sh"))) == nil)
        precondition((try? claim(helper: helper, parent: URL(fileURLWithPath: "/elsewhere/tend-daemon"))) == nil)
        let lock = try claim(helper: helper, parent: daemon)
        precondition((try? claim(helper: helper, parent: daemon)) == nil)
        try lock.close()
        try claim(helper: helper, parent: daemon).close()
        let view = View(display: 1, bounds: CGRect(x: 0, y: 0, width: 2560, height: 1600), application: 7, window: "a")
        precondition(view.width == 1280 && view.height == 800)
        let portrait = View(display: 2, bounds: CGRect(x: 0, y: 0, width: 1200, height: 1920), application: 8, window: "b")
        precondition(portrait.width == 800 && portrait.height == 1280)
        func events(_ action: String, _ fields: [String: Any], on screen: View) throws -> [CGEvent] {
            var value = fields
            value["action"] = action
            value["target"] = view.target
            let input = try JSONSerialization.data(withJSONObject: value)
            return try Request(input).events(on: screen)
        }
        let click: [String: Any] = ["x": 1279, "y": 799, "count": 2, "button": "right"]
        let double = try events("click", click, on: view)
        precondition(double.map(\.type) == [.mouseMoved, .rightMouseDown, .rightMouseUp, .rightMouseDown, .rightMouseUp])
        precondition(double.last!.getIntegerValueField(.mouseEventClickState) == 2)
        precondition(double.last!.location == CGPoint(x: 2559, y: 1599))
        let other = View(display: 1, bounds: view.bounds, application: 9, window: "a")
        precondition((try? events("click", click, on: other)) == nil)
        precondition((try? events("click", click, on: portrait)) == nil)
        precondition((try? events("move", ["x": 1280, "y": 0], on: view)) == nil)
        let drag = try events("drag", ["x": 0, "y": 0, "toX": 111, "toY": 100], on: view)
        precondition(drag[1].type == .leftMouseDown && drag[2].type == .leftMouseDragged)
        precondition(drag.last!.type == .leftMouseUp && drag.last!.location == CGPoint(x: 223, y: 201))
        var delivered: [CGEvent] = []
        do {
            try deliver(drag, check: {
                if delivered.count == 4 { throw Failure.changed }
            }, post: { delivered.append($0) })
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
        var cancelled: [CGEventType] = []
        do {
            try deliver(keys, check: {
                if !cancelled.isEmpty { throw Failure.changed }
            }, post: { cancelled.append($0.type) })
            preconditionFailure("The key press must report the interruption.")
        } catch is Failure {
            precondition(cancelled == [.keyDown, .keyUp])
        }
        let text = "This is a long line🌱 and café\n👨‍👩‍👧‍👦"
        let typed = try events("type", ["text": text], on: view)
        var sent: [CGEventType] = []
        do {
            try deliver(typed, check: {
                try view.checkKeyboardFocus { sent.count < 2 ? view.application : other.application }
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
