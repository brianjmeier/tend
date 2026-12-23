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
        return View(display: display, bounds: CGDisplayBounds(display), application: app.processIdentifier,
                    window: window ?? kCGNullWindowID)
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

    static func row(_ window: CGWindowID) -> [String: Any]? {
        (CGWindowListCopyWindowInfo([.optionIncludingWindow], window) as? [[String: Any]])?.first
    }

    static func left(out look: Look, of content: SCShareableContent) -> (apps: [SCRunningApplication], windows: [SCWindow]) {
        let listed = content.applications.filter { look.hides(App(pid: $0.processID, bundle: $0.bundleIdentifier, name: $0.applicationName)) }
        // Only a window's process tells whose it is when macOS gives it no app.
        let windows = content.windows.filter { window in
            guard window.owningApplication == nil else { return false }
            return look.hides(App(running: row(window.windowID)?[kCGWindowOwnerPID as String] as? pid_t ?? -1))
        }
        return (listed, windows)
    }

    static func captured(_ view: View, _ look: Look, width: Int, height: Int) async throws -> CGImage? {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard let display = content.displays.first(where: { $0.displayID == view.display }) else {
            throw Failure("The main display is no longer available for capture.")
        }
        let without = left(out: look, of: content)
        let filter = SCContentFilter(display: display, excludingApplications: without.apps, exceptingWindows: without.windows)
        let config = SCStreamConfiguration()
        config.width = width
        config.height = height
        config.showsCursor = false
        let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
        let now = left(out: look, of: try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true))
        let opened = newlyOpened(now.apps.map(\.processID), since: without.apps.map(\.processID))
            || newlyOpened(now.windows.map(\.windowID), since: without.windows.map(\.windowID))
        return opened ? nil : image
    }

    static func inFront() -> App {
        App(running: NSWorkspace.shared.frontmostApplication?.processIdentifier ?? -1)
    }

    static func glance(_ view: View, _ look: Look) async throws -> Data {
        let front = App(running: view.application)
        let image = try await look.picture(behind: front, after: inFront) {
            try await captured(view, look, width: FINGERPRINT_SIDE * 2, height: FINGERPRINT_SIDE * 2)
        }
        guard let image else { return try JSONEncoder().encode(Hidden()) }
        return try JSONEncoder().encode(Glance(fingerprint: Data(try greys(image)).base64EncodedString(),
                                               app: front.name,
                                               bundle: front.bundle,
                                               title: row(view.window)?[kCGWindowName as String] as? String ?? "",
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

    static func field(_ read: AXError, _ value: AXUIElement?) -> Field {
        Field(read, role: value.flatMap { attribute($0, kAXRoleAttribute) as? String }, subrole: value.flatMap { attribute($0, kAXSubroleAttribute) as? String })
    }

    static func part(_ element: AXUIElement) -> Part {
        Part(isPassword: field(.success, element) == .password,
             isFocused: { attribute(element, kAXFocusedAttribute) as? Bool == true },
             children: { (attribute(element, kAXChildrenAttribute) as? [AXUIElement] ?? []).map(part) })
    }

    static func keyboard(of pids: [pid_t], at spot: Act.Spot?) -> Keyboard {
        let system = AXUIElementCreateSystemWide()
        AXUIElementSetMessagingTimeout(system, 1)
        var fronted: CFTypeRef?
        var front: pid_t = 0
        if AXUIElementCopyAttributeValue(system, kAXFocusedApplicationAttribute as CFString, &fronted) == .success, let fronted, CFGetTypeID(fronted) == AXUIElementGetTypeID() {
            AXUIElementGetPid(fronted as! AXUIElement, &front)
        }
        let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]]
        let floats = windows?.contains { row in
            let bounds = (row[kCGWindowBounds as String] as? NSDictionary).flatMap { CGRect(dictionaryRepresentation: $0) }
            let program = (row[kCGWindowOwnerPID as String] as? pid_t).flatMap { try? executable($0) }?.lastPathComponent ?? ""
            return takesKeys(owner: row[kCGWindowOwnerName as String] as? String ?? "", program: program, layer: row[kCGWindowLayer as String] as? Int ?? 0, width: bounds?.width ?? 0)
        } ?? true
        let tend = floats || NSRunningApplication(processIdentifier: front)?.bundleIdentifier == TEND_BUNDLE
        guard let pid = pids.first, AXIsProcessTrusted() else { return Keyboard(focused: .unknown, at: spot.map { _ in .unknown }, tend: tend) }
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 1)
        var focused: CFTypeRef?
        let read = AXUIElementCopyAttributeValue(app, kAXFocusedUIElementAttribute as CFString, &focused)
        let has = focused.flatMap { CFGetTypeID($0) == AXUIElementGetTypeID() ? ($0 as! AXUIElement) : nil }
        let there = spot.map { spot -> Field in
            var under: AXUIElement?
            let read = AXUIElementCopyElementAtPosition(app, Float(spot.x), Float(spot.y), &under)
            return field(read, under)
        }
        var focus = field(read, has)
        if focus == .nothing {
            let until = ProcessInfo.processInfo.systemUptime + 2
            let windows = attribute(app, kAXWindowsAttribute) as? [AXUIElement]
            focus = windows.map { searched($0.map(part), atMost: 4000, late: { ProcessInfo.processInfo.systemUptime > until }) } ?? .unknown
        }
        return Keyboard(focused: focus, at: there, tend: tend)
    }

    static func perform(_ request: Request) async throws {
        if request.action == .listen {
            try await Ear.listen(hints: try request.hints(), now: { ProcessInfo.processInfo.systemUptime }, tick: { try await Task.sleep(for: .milliseconds(500)) })
            return
        }
        if request.action == .bar {
            Bar().run()
            return
        }
        if request.action == .allow {
            FileHandle.standardOutput.write(try JSONEncoder().encode(await allowed(try request.senses())))
            return
        }
        if request.action == .keyboard {
            FileHandle.standardOutput.write(try JSONEncoder().encode(keyboard(of: try request.pids(), at: try request.at())))
            return
        }
        if request.action == .hidden {
            let excluded = try request.excluded()
            let look = Look(leavingOut: excluded, apps: apps)
            let left = LeftOut(try request.pids(), app: try request.app(), excluded: excluded, hides: { look.hides(App(running: $0)) }, find: { wanted in
                if wanted.hasPrefix("/") { return URL(fileURLWithPath: wanted) }
                let bare = plainApp(wanted)
                return NSWorkspace.shared.urlForApplication(withBundleIdentifier: wanted)
                    ?? NSWorkspace.shared.runningApplications.first { plainApp($0.localizedName ?? "") == bare }?.bundleURL
                    ?? ["/Applications", "/Applications/Utilities", "/System/Applications", "\(NSHomeDirectory())/Applications"].map { URL(fileURLWithPath: "\($0)/\(bare).app") }.first { FileManager.default.fileExists(atPath: $0.path) }
            })
            FileHandle.standardOutput.write(try JSONEncoder().encode(left))
            return
        }
        guard CGPreflightScreenCaptureAccess() else { throw Failure("macOS refused Screen Recording.", missing: .screen) }
        let view = try currentView()
        if request.action == .glance {
            FileHandle.standardOutput.write(try await glance(view, Look(leavingOut: request.excluded(), apps: apps)))
            return
        }
        let look = Look(leavingOut: try request.excluded(), apps: apps)
        let image = try await look.shot(behind: App(running: view.application), after: inFront) {
            try await captured(view, look, width: view.width, height: view.height)
        }
        FileHandle.standardOutput.write(try jpeg(image))
    }

    static func main() async {
        var daemon: URL?
        do {
            let helper = try executable(getpid())
            let parent = try executable(getppid())
            try fromDaemon(helper: helper, parent: parent)
            daemon = parent
            let request = try Request(Data((readLine(strippingNewline: true) ?? "").utf8))
            try await perform(request)
        } catch {
            let failure = error as? Failure
            let message = daemon.flatMap { failure?.words(daemon: $0, covers: Grant.covers) } ?? failure?.reason ?? "The Mac could not complete the request. Check the display and recording permissions."
            FileHandle.standardError.write(Data(message.utf8))
            exit(1)
        }
    }
}
