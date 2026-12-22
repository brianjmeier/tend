import AppKit
import AVFoundation
import Carbon
import ScreenCaptureKit
import Speech
import os

enum Ear {
    static func speechAllowed() async -> Bool {
        await withCheckedContinuation { done in
            SFSpeechRecognizer.requestAuthorization { done.resume(returning: $0 == .authorized) }
        }
    }

    static func checkAccess() throws {
        try checkListening(microphone: AVCaptureDevice.authorizationStatus(for: .audio) == .authorized,
                           speech: SFSpeechRecognizer.authorizationStatus() == .authorized)
    }

    static func listen(hints: [String], now: @escaping @Sendable () -> Double, tick: @escaping () async throws -> Void) async throws {
        guard #available(macOS 26, *) else { throw Failure("Listening needs macOS 26 or later.") }
        try checkAccess()
        do {
            try await hear(hints: hints, now: now, tick: tick)
        } catch let failure as Failure {
            throw failure
        } catch {
            throw Failure("On-device speech stopped: \(error.localizedDescription)")
        }
    }

    static func samples(_ audio: AVAudioPCMBuffer) -> [Float]? {
        let indices = stride(from: 0, to: Int(audio.frameLength) * audio.stride, by: audio.stride)
        if let channel = audio.floatChannelData?[0] { return indices.map { channel[$0] } }
        if let channel = audio.int16ChannelData?[0] { return indices.map { Float(channel[$0]) / 32768 } }
        if let channel = audio.int32ChannelData?[0] { return indices.map { Float(channel[$0]) / 2147483648 } }
        return nil
    }

    static func converted(_ buffer: AVAudioPCMBuffer, _ converter: AVAudioConverter) -> AVAudioPCMBuffer? {
        let ratio = converter.outputFormat.sampleRate / converter.inputFormat.sampleRate
        let capacity = AVAudioFrameCount((Double(buffer.frameLength) * ratio).rounded(.up)) + 1
        guard let out = AVAudioPCMBuffer(pcmFormat: converter.outputFormat, frameCapacity: capacity) else { return nil }
        var given = false
        var error: NSError?
        let status = converter.convert(to: out, error: &error) { _, state in
            if given {
                state.pointee = .noDataNow
                return nil
            }
            given = true
            state.pointee = .haveData
            return buffer
        }
        return status == .error ? nil : out
    }

    @available(macOS 26, *)
    @MainActor
    static func hear(hints: [String], now: @escaping @Sendable () -> Double, tick: @escaping () async throws -> Void) async throws {
        let (input, feed) = AsyncStream.makeStream(of: AnalyzerInput.self)
        let stopped = OSAllocatedUnfairLock(initialState: false)
        let end: @Sendable () -> Void = {
            stopped.withLock { $0 = true }
            feed.finish()
        }
        Thread.detachNewThread {
            var byte: UInt8 = 0
            while read(STDIN_FILENO, &byte, 1) > 0 {}
            end()
        }
        guard SpeechTranscriber.isAvailable else { throw Failure("This Mac cannot transcribe speech on device.") }
        guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: Locale.current) else {
            throw Failure("On-device speech does not support \(Locale.current.identifier).")
        }
        let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [.volatileResults], attributeOptions: [])
        if let install = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            try await install.downloadAndInstall()
        }
        guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) else {
            throw Failure("On-device speech offers no audio format for \(locale.identifier).")
        }
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        let context = AnalysisContext()
        context.contextualStrings[.general] = wakeHints(hints)
        try? await analyzer.setContext(context)
        try await analyzer.prepareToAnalyze(in: format)
        // Until here SIGTERM ends the helper by itself.
        let term = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .global())
        term.setEventHandler(handler: end)
        term.activate()
        signal(SIGTERM, SIG_IGN)
        defer { term.cancel() }
        if stopped.withLock({ $0 }) { return }
        let capture = Capture(format: format, feed: feed, now: now)
        defer { capture.stop() }
        try capture.start()
        let watch = Task {
            while !Task.isCancelled {
                do {
                    try await tick()
                    try Task.checkCancellation()
                    try capture.poll()
                } catch {
                    if !Task.isCancelled { capture.failed = error; feed.finish() }
                    return
                }
            }
        }
        defer { watch.cancel() }
        let said = Task {
            for try await result in transcriber.results {
                if result.isFinal && !capture.voiced(result.range) { continue }
                let words = String(result.text.characters)
                FileHandle.standardOutput.write(try result.isFinal ? heardLines(words) : hearingLine(words))
            }
        }
        defer { said.cancel() }
        let last = try await analyzer.analyzeSequence(input)
        watch.cancel()
        capture.stop()
        if let last {
            try await analyzer.finalizeAndFinish(through: last)
        } else {
            await analyzer.cancelAndFinishNow()
        }
        try await said.value
        if let failure = capture.failed { throw failure }
    }
}

@available(macOS 26, *)
@MainActor
final class Capture {
    private struct State {
        var mic: Microphone
        var meter: Meter
    }

    private let state: OSAllocatedUnfairLock<State>
    private let now: @Sendable () -> Double
    private let format: AVAudioFormat
    private let feed: AsyncStream<AnalyzerInput>.Continuation
    private var engine: AVAudioEngine?
    private var generation: Int?
    private var started = false
    private var observer: NSObjectProtocol?
    var failed: Error?

    init(format: AVAudioFormat, feed: AsyncStream<AnalyzerInput>.Continuation, now: @escaping @Sendable () -> Double) {
        self.format = format
        self.feed = feed
        self.now = now
        state = OSAllocatedUnfairLock(initialState: State(mic: Microphone(now: now()), meter: Meter(rate: format.sampleRate)))
    }

    func voiced(_ range: CMTimeRange) -> Bool {
        state.withLock { $0.meter.overlaps(start: range.start.seconds, end: range.end.seconds) }
    }

    func poll() throws {
        switch state.withLock({ $0.mic.poll(now: now()) }) {
        case .keep: return
        case .rebuild: stop(); try start()
        case .stop: stop(); throw MIC_CHANGED
        }
    }

    func stop() {
        if let generation { state.withLock { $0.mic.changed(generation: generation) } }
        generation = nil
        if let observer { NotificationCenter.default.removeObserver(observer) }
        observer = nil
        engine?.stop()
        engine?.inputNode.removeTap(onBus: 0)
        engine = nil
    }

    func start() throws {
        try Ear.checkAccess()
        let generation = state.withLock { $0.mic.generation }
        self.generation = generation
        let changed: @Sendable () -> Void = { [state] in state.withLock { $0.mic.changed(generation: generation) } }
        let fresh = AVAudioEngine()
        let node = fresh.inputNode
        observer = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: fresh, queue: nil) { _ in changed() }
        let hardware = node.inputFormat(forBus: 0)
        guard usableInput(rate: hardware.sampleRate, channels: hardware.channelCount),
              let converter = AVAudioConverter(from: hardware, to: format) else {
            stop()
            return
        }
        engine = fresh
        node.installTap(onBus: 0, bufferSize: 1024, format: hardware) { @Sendable [state, feed, now] buffer, _ in
            guard buffer.frameLength > 0 else { return }
            guard buffer.format == hardware, let audio = Ear.converted(buffer, converter) else { changed(); return }
            guard audio.frameLength > 0 else { return }
            guard let samples = Ear.samples(audio) else { changed(); return }
            state.withLock { current in
                guard current.mic.received(generation: generation, now: now()) else { return }
                if let lines = try? earLines(current.meter.take(samples)), !lines.isEmpty {
                    FileHandle.standardOutput.write(lines)
                }
                feed.yield(AnalyzerInput(buffer: audio))
            }
        }
        fresh.prepare()
        do { try fresh.start() } catch { stop(); return }
        if !started {
            FileHandle.standardOutput.write(try startedLine())
            started = true
        }
    }
}

@main
@MainActor
enum Mac {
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

    static func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
        var value: CFTypeRef?
        return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
    }

    static func readable(_ element: AXUIElement) -> Readable {
        let role = attribute(element, kAXRoleAttribute) as? String
        let subrole = attribute(element, kAXSubroleAttribute) as? String
        return Readable(secure: role == "AXSecureTextField" || subrole == kAXSecureTextFieldSubrole as String,
                        words: attribute(element, kAXValueAttribute) as? String,
                        children: { (attribute(element, kAXChildrenAttribute) as? [AXUIElement] ?? []).map(readable) })
    }

    static func windowText(_ application: pid_t) -> String {
        guard AXIsProcessTrusted() else { return "" }
        let app = AXUIElementCreateApplication(application)
        AXUIElementSetMessagingTimeout(app, 0.1)
        let manual = "AXManualAccessibility" as CFString
        let lent = attribute(app, manual as String) as? Bool != true
        if lent { AXUIElementSetAttributeValue(app, manual, kCFBooleanTrue) }
        defer { if lent { AXUIElementSetAttributeValue(app, manual, kCFBooleanFalse) } }
        guard let window = attribute(app, kAXFocusedWindowAttribute), CFGetTypeID(window) == AXUIElementGetTypeID() else { return "" }
        return readText(readable(window as! AXUIElement))
    }

    static func left(out excluded: [String], of content: SCShareableContent) -> (apps: [SCRunningApplication], windows: [SCWindow]) {
        let listed = content.applications.filter { leavesOut(excluded, bundle: $0.bundleIdentifier, name: $0.applicationName, apps: apps($0.processID)) }
        // Only a window's process tells whose it is when macOS gives it no app.
        let windows = content.windows.filter { window in
            guard window.owningApplication == nil else { return false }
            let rows = CGWindowListCopyWindowInfo([.optionIncludingWindow], window.windowID) as? [[String: Any]]
            let owner = rows?.first?[kCGWindowOwnerPID as String] as? pid_t
            return leavesOut(excluded, bundle: "", name: "", apps: owner.flatMap(apps))
        }
        return (listed, windows)
    }

    static func captured(_ view: View, excluding excluded: [String], width: Int, height: Int) async throws -> CGImage? {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard let display = content.displays.first(where: { $0.displayID == view.display }) else {
            throw Failure("The main display is no longer available for capture.")
        }
        let without = left(out: excluded, of: content)
        let filter = SCContentFilter(display: display, excludingApplications: without.apps, exceptingWindows: without.windows)
        let config = SCStreamConfiguration()
        config.width = width
        config.height = height
        config.showsCursor = false
        let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
        let now = left(out: excluded, of: try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true))
        let opened = newlyOpened(now.apps.map(\.processID), since: without.apps.map(\.processID))
            || newlyOpened(now.windows.map(\.windowID), since: without.windows.map(\.windowID))
        return opened ? nil : image
    }

    static func glance(_ view: View, excluding excluded: [String]) async throws -> Data {
        guard let image = try await captured(view, excluding: excluded, width: FINGERPRINT_SIDE * 2, height: FINGERPRINT_SIDE * 2) else {
            return try JSONEncoder().encode(Hidden())
        }
        let front = NSRunningApplication(processIdentifier: view.application)
        let bundle = front?.bundleIdentifier ?? ""
        let name = front?.localizedName ?? ""
        if leavesOut(excluded, bundle: bundle, name: name, apps: apps(view.application)) { return try JSONEncoder().encode(Hidden()) }
        let rows = CGWindowListCopyWindowInfo([.optionIncludingWindow], view.window) as? [[String: Any]] ?? []
        return try JSONEncoder().encode(Glance(fingerprint: Data(try greys(image)).base64EncodedString(),
                                               app: name,
                                               bundle: bundle,
                                               title: rows.first?[kCGWindowName as String] as? String ?? "",
                                               text: windowText(view.application)))
    }

    static func allowed(_ senses: [Sense]) async -> Allowed {
        let hearing = senses.contains(.hearing)
        let seeing = senses.contains(.seeing)
        let microphone = hearing ? await AVCaptureDevice.requestAccess(for: .audio) : AVCaptureDevice.authorizationStatus(for: .audio) == .authorized
        let speech = hearing ? await Ear.speechAllowed() : SFSpeechRecognizer.authorizationStatus() == .authorized
        let screen = CGPreflightScreenCaptureAccess() || (seeing && CGRequestScreenCaptureAccess())
        let accessibility = seeing ? AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary) : AXIsProcessTrusted()
        return Allowed(screen: screen, accessibility: accessibility, microphone: microphone, speech: speech)
    }

    static func perform(_ request: Request) async throws {
        if request.action == .listen {
            try await Ear.listen(hints: try request.hints(), now: { ProcessInfo.processInfo.systemUptime }, tick: { try await Task.sleep(for: .milliseconds(500)) })
            return
        }
        if request.action == .allow {
            FileHandle.standardOutput.write(try JSONEncoder().encode(await allowed(try request.senses())))
            return
        }
        try request.action.checkScreen(granted: CGPreflightScreenCaptureAccess(), request: CGRequestScreenCaptureAccess)
        let view = try currentView()
        if request.action == .glance {
            FileHandle.standardOutput.write(try await glance(view, excluding: request.excluded()))
            return
        }
        if request.action == .shot {
            guard let image = try await captured(view, excluding: request.excluded(), width: view.width, height: view.height) else {
                throw Failure("An app the person leaves out opened while the picture was taken, so it was dropped. Look again.")
            }
            FileHandle.standardOutput.write(try jpeg(image))
            return
        }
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
            try view.checkPress(focus: focusedApplication, current: currentView, pause: { usleep(20_000) })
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
        var daemon: URL?
        do {
            let helper = try executable(getpid())
            let parent = try executable(getppid())
            try fromDaemon(helper: helper, parent: parent)
            daemon = parent
            let request = try Request(Data((readLine(strippingNewline: true) ?? "").utf8))
            let lock = request.action.holdsLock ? try claim(helper: helper, parent: parent) : nil
            defer { withExtendedLifetime(lock) {} }
            try await perform(request)
        } catch {
            let failure = error as? Failure
            let message = daemon.flatMap { failure?.words(daemon: $0, covers: Grant.covers) } ?? failure?.reason ?? "The Mac could not complete the request. Check the display and recording permissions."
            FileHandle.standardError.write(Data(message.utf8))
            exit(1)
        }
    }
}
