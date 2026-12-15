import AppKit
import Carbon
import ScreenCaptureKit

@main
@MainActor
enum Mac {
    static func executable(_ pid: pid_t) throws -> URL {
        var path = [CChar](repeating: 0, count: Int(MAXPATHLEN) * 4)
        guard proc_pidpath(pid, &path, UInt32(path.count)) > 0 else {
            throw Failure("The Mac could not identify the process requesting computer use.")
        }
        return URL(fileURLWithPath: String(cString: path))
    }

    static func focusedApplication() throws -> pid_t {
        // A synchronous input sequence does not pump AppKit's run loop. Ask Accessibility for live focus.
        var value: CFTypeRef?
        let system = AXUIElementCreateSystemWide()
        guard AXUIElementCopyAttributeValue(system, kAXFocusedApplicationAttribute as CFString, &value) == .success,
              let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { throw Failure.changed }
        var pid: pid_t = 0
        guard AXUIElementGetPid(value as! AXUIElement, &pid) == .success else { throw Failure.changed }
        return pid
    }

    static func currentView() throws -> View {
        let display = CGMainDisplayID()
        guard CGDisplayIsActive(display) != 0, CGDisplayIsAsleep(display) == 0,
              let session = CGSessionCopyCurrentDictionary() as? [String: Any],
              session[kCGSessionOnConsoleKey] as? Bool == true,
              session[kCGSessionLoginDoneKey] as? Bool == true,
              let app = NSWorkspace.shared.frontmostApplication, app.bundleIdentifier != "com.apple.loginwindow" else {
            throw Failure("The Mac needs an active desktop with an awake display.")
        }
        let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]
        let front = windows?.first { row in
            row[kCGWindowOwnerPID as String] as? pid_t == app.processIdentifier && row[kCGWindowLayer as String] as? Int == 0
        }
        let window = front?[kCGWindowNumber as String] as? CGWindowID
        let rect = front?[kCGWindowBounds as String] as? NSDictionary
        let frame = rect.flatMap { CGRect(dictionaryRepresentation: $0) }
        let identity = "\(window ?? kCGNullWindowID)/\(frame ?? .null)"
        return View(display: display, bounds: CGDisplayBounds(display), application: app.processIdentifier, window: identity)
    }

    static func capture(_ view: View) async throws -> Snapshot {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard let display = content.displays.first(where: { $0.displayID == view.display }) else { throw Failure.changed }
        let filter = SCContentFilter(display: display, excludingWindows: [])
        let config = SCStreamConfiguration()
        config.width = view.width
        config.height = view.height
        config.showsCursor = true
        let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
        guard try currentView() == view else { throw Failure.changed }
        return try Snapshot(view, image)
    }

    static func perform(_ request: Request) async throws {
        guard CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess() else {
            throw Failure("The Mac needs Screen Recording for Tend or its daemon in System Settings under Privacy & Security.")
        }
        let view = try currentView()
        if request.action == .screen {
            let shot = try await capture(view)
            FileHandle.standardOutput.write(try JSONEncoder().encode(shot))
            return
        }
        guard CGPreflightPostEventAccess() || CGRequestPostEventAccess() else {
            throw Failure("The Mac needs Accessibility for Tend or its daemon in System Settings under Privacy & Security.")
        }
        let events = try request.events(on: view)
        let stop = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .global())
        stop.setEventHandler { stop.cancel() }
        stop.activate()
        signal(SIGTERM, SIG_IGN)
        defer { stop.cancel() }
        guard try currentView() == view else { throw Failure.changed }
        try deliver(events, check: {
            if stop.isCancelled { throw Failure("Mac input was interrupted.") }
            if IsSecureEventInputEnabled() { throw Failure("Secure keyboard entry is active. Let the person handle this field.") }
            if request.action == .type, try currentView() != view { throw Failure.changed }
            if request.action == .type || request.action == .key { try view.checkKeyboardFocus(focusedApplication) }
        }, post: { event in
            if request.action == .type {
                event.postToPid(view.application)
            } else {
                event.post(tap: .cghidEventTap)
            }
            usleep(8_000)
        })
        print("posted")
    }

    static func main() async {
        do {
            let lock = try claim(helper: executable(getpid()), parent: executable(getppid()))
            defer { withExtendedLifetime(lock) {} }
            let data = FileHandle.standardInput.readDataToEndOfFile()
            try await perform(Request(data))
        } catch {
            let message = (error as? Failure)?.reason ?? "The Mac could not complete the request. Check the display and recording permissions."
            FileHandle.standardError.write(Data(message.utf8))
            exit(1)
        }
    }
}
