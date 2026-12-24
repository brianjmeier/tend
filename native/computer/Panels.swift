import ApplicationServices
import CoreGraphics
import Foundation

/// What AppKit calls its panels to accessibility, in every language: one to open files or choose a folder, one to save.
let FILE_PANELS: Set<String> = ["open-panel", "save-panel"]

/// Whether an app has such a panel up.
enum Over: String, Encodable { case none, up, unsure }

/// The windows of apps that Apple's panel program draws in. A panel's window belongs to the app itself, and the drawing is at its very place, though macOS never lists that as shown.
func filePanels(_ shown: [Pane], drawnBy all: [Pane]) -> Set<UInt32> {
    let drawings = all.filter { $0.program.contains("/com.apple.appkit.xpc.openAndSavePanelService.xpc/") }
    return Set(shown.filter { window in
        drawings.contains { drawing in
            drawing.pid != window.pid && drawing.layer == window.layer && drawing.bounds.flatMap { place in window.bounds.map { near($0, place) } } == true
        }
    }.map(\.number))
}

/// `marks` are what the app's windows and sheets are called, or nil when it did not answer. Those of a window that is not shown, as one on another space, are not among them.
func overApp(panels: Set<UInt32>, marks: [String]?, isShown: Bool) -> Over {
    if !panels.isEmpty || marks.map({ !FILE_PANELS.isDisjoint(with: $0) }) == true { return .up }
    return marks != nil && isShown ? .none : .unsure
}

/// What lies around a window right before it is acted in. The app may first be asked something that takes it a while, and all else is read after that.
struct Around {
    let shown: [Pane]
    let frame: CGRect?
    let panel: Over

    init(_ window: UInt32, of pid: pid_t, asks: () -> Void, shown: () throws -> [Pane], frame: () -> CGRect?, every: () -> [Pane], marks: () -> [String]?) rethrows {
        asks()
        let now = try shown()
        let place = frame()
        let isUnder = place.map { panelStops(now, over: $0, of: pid) } ?? true
        self.shown = now
        self.frame = place
        panel = isUnder ? .up : overApp(panels: filePanels(now.filter { $0.pid == pid }, drawnBy: every()), marks: marks(), isShown: now.contains { $0.number == window })
    }
}

func bounds(_ row: [String: Any]) -> CGRect? {
    (row[kCGWindowBounds as String] as? NSDictionary).flatMap { CGRect(dictionaryRepresentation: $0) }
}

/// With those macOS does not show, such as the ones on another space.
func everyWindow() -> [[String: Any]] {
    CGWindowListCopyWindowInfo([.optionAll], kCGNullWindowID) as? [[String: Any]] ?? []
}

func panes(_ rows: [[String: Any]]) -> [Pane] {
    var programs: [pid_t: String] = [:]
    return rows.map { row in
        let owner = row[kCGWindowOwnerPID as String] as? pid_t ?? 0
        let program = programs[owner] ?? (try? executable(owner))?.path ?? ""
        programs[owner] = program
        return Pane(number: row[kCGWindowNumber as String] as? UInt32 ?? 0, pid: owner, layer: row[kCGWindowLayer as String] as? Int ?? 0, bounds: bounds(row), program: program)
    }
}

/// What an app calls its windows and the sheets on them, or nil when it did not answer in time.
func marks(_ app: AXUIElement) -> [String]? {
    let until = ProcessInfo.processInfo.systemUptime + 1
    func read(_ element: AXUIElement, _ name: String) -> (isAnswered: Bool, value: CFTypeRef?) {
        guard ProcessInfo.processInfo.systemUptime < until else { return (false, nil) }
        var value: CFTypeRef?
        let said = AXUIElementCopyAttributeValue(element, name as CFString, &value)
        return ([.success, .noValue, .attributeUnsupported, .notImplemented].contains(said), value)
    }
    func marksOf(_ window: AXUIElement, _ depth: Int) -> [String]? {
        let (name, inside) = (read(window, kAXIdentifierAttribute), read(window, kAXChildrenAttribute))
        guard name.isAnswered, inside.isAnswered else { return nil }
        var found = [name.value as? String ?? ""]
        guard depth < 4 else { return found }
        for child in inside.value as? [AXUIElement] ?? [] {
            let role = read(child, kAXRoleAttribute)
            // One that closed meanwhile is over nothing.
            guard role.value as? String == kAXSheetRole as String else { continue }
            guard let more = marksOf(child, depth + 1) else { return nil }
            found += more
        }
        return found
    }
    let windows = read(app, kAXWindowsAttribute)
    guard windows.isAnswered else { return nil }
    // Some apps leave the window that has the keyboard out of their list.
    let focused = read(app, kAXFocusedWindowAttribute).value.flatMap { CFGetTypeID($0) == AXUIElementGetTypeID() ? ($0 as! AXUIElement) : nil }
    var found: [String] = []
    for window in (windows.value as? [AXUIElement] ?? []) + (focused.map { [$0] } ?? []) {
        guard let more = marksOf(window, 0) else { return nil }
        found += more
    }
    return found
}
