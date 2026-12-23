import AppKit

/// Shows an empty Open or Save panel of its own, or says by which marks Tend knows the panels an app has up. It prints no title, no file name and no other content, and it presses nothing.
///
///     swiftc -parse-as-library native/computer/Computer.swift native/computer/Panels.swift tests/by-hand/panel-marks.swift -o /tmp/panel-marks
///     /tmp/panel-marks show open|folder|save|alert sheet|own     prints its process, and ends by itself after a minute
///     /tmp/panel-marks read <process>
@main
@MainActor
enum PanelMarks {
    static func main() {
        let words = Array(CommandLine.arguments.dropFirst())
        if words.first == "read", let pid = words.dropFirst().first.flatMap(pid_t.init) { return read(pid) }
        if words.first == "show", words.count == 3 { return show(words[1], isSheet: words[2] == "sheet") }
        print("show open|folder|save|alert sheet|own, or read <process>")
    }

    static func read(_ pid: pid_t) {
        guard AXIsProcessTrusted() else { return print("This program needs Accessibility.") }
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 1)
        let shown = panes(CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? [])
        let own = shown.filter { $0.pid == pid }
        let drawn = filePanels(own, drawnBy: panes(everyWindow()))
        let called = marks(app)
        for window in own { print("window \(window.number) layer \(window.layer) drawn by Apple's panel program: \(drawn.contains(window.number))") }
        print("marks: \(called.map { $0.map { $0.isEmpty ? "(none)" : $0 }.joined(separator: ", ") } ?? "the app did not answer")")
        for window in own { print("window \(window.number): \(overApp(panels: drawn, marks: called, isShown: true).rawValue)") }
    }

    static func show(_ kind: String, isSheet: Bool) {
        let app = NSApplication.shared
        app.setActivationPolicy(.regular)
        let empty = FileManager.default.temporaryDirectory.appendingPathComponent("tend-empty-\(getpid())")
        try? FileManager.default.createDirectory(at: empty, withIntermediateDirectories: true)
        let window = NSWindow(contentRect: NSRect(x: 200, y: 200, width: 700, height: 500), styleMask: [.titled], backing: .buffered, defer: false)
        window.makeKeyAndOrderFront(nil)
        print(getpid())
        fflush(stdout)
        DispatchQueue.main.asyncAfter(deadline: .now() + 60) {
            try? FileManager.default.removeItem(at: empty)
            exit(0)
        }
        if kind == "alert" {
            let alert = NSAlert()
            alert.messageText = "An ordinary dialog"
            if isSheet { alert.beginSheetModal(for: window) } else { alert.window.makeKeyAndOrderFront(nil) }
        } else {
            let panel = kind == "save" ? NSSavePanel() : NSOpenPanel()
            if let open = panel as? NSOpenPanel, kind == "folder" { (open.canChooseDirectories, open.canChooseFiles) = (true, false) }
            panel.directoryURL = empty
            if isSheet { panel.beginSheetModal(for: window) { _ in } } else { panel.begin { _ in } }
        }
        app.activate()
        app.run()
    }
}
