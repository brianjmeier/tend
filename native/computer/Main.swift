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

    private static let system = AXUIElementCreateSystemWide()
    private static let timeoutStatus = AXUIElementSetMessagingTimeout(system, 0.25)

    static func focusedApplication() -> KeyboardFocus {
        // A synchronous input sequence does not pump AppKit's run loop. Ask Accessibility for live focus.
        guard timeoutStatus == .success else { return .failed(.timeout, timeoutStatus) }
        var value: CFTypeRef?
        let read = AXUIElementCopyAttributeValue(system, kAXFocusedApplicationAttribute as CFString, &value)
        guard read == .success else { return .failed(.application, read) }
        guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return .invalid(.application) }
        var pid: pid_t = 0
        let lookup = AXUIElementGetPid(value as! AXUIElement, &pid)
        guard lookup == .success else { return .failed(.pid, lookup) }
        guard pid > 0 else { return .invalid(.pid) }
        return .app(pid)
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
        guard let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
            throw Failure("The Mac could not read the foreground window list.")
        }
        let front = windows.first { row in
            row[kCGWindowOwnerPID as String] as? pid_t == app.processIdentifier && row[kCGWindowLayer as String] as? Int == 0
        }
        let window = front?[kCGWindowNumber as String] as? CGWindowID
        let rect = front?[kCGWindowBounds as String] as? NSDictionary
        let frame = rect.flatMap { CGRect(dictionaryRepresentation: $0) }
        return View(display: display, bounds: CGDisplayBounds(display), application: app.processIdentifier,
                    window: window ?? kCGNullWindowID, windowBounds: frame)
    }

    static func capture(_ view: View) async throws -> Snapshot {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard let display = content.displays.first(where: { $0.displayID == view.display }) else {
            throw Failure.newFrame("The main display is no longer available for capture.")
        }
        let filter = SCContentFilter(display: display, excludingWindows: [])
        let config = SCStreamConfiguration()
        config.width = view.width
        config.height = view.height
        config.showsCursor = true
        let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
        try view.check(currentView())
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
        let events = try request.events(on: view)
        try request.action.checkAccess(canPost: CGPreflightPostEventAccess() || CGRequestPostEventAccess()) {
            AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
        }
        let stop = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .global())
        stop.setEventHandler { stop.cancel() }
        stop.activate()
        signal(SIGTERM, SIG_IGN)
        defer { stop.cancel() }
        try view.check(currentView())
        try deliver(events, check: {
            if stop.isCancelled { throw Failure("Mac input was interrupted.") }
            if IsSecureEventInputEnabled() { throw Failure("Secure keyboard entry is active. Let the person handle this field.") }
        }, checkFocus: {
            try view.checkKeyboardFocus(focusedApplication, pause: { usleep(20_000) })
            try view.check(currentView())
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
