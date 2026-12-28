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

    nonisolated static func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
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

    nonisolated static func row(_ window: CGWindowID) -> [String: Any]? {
        (CGWindowListCopyWindowInfo([.optionIncludingWindow], window) as? [[String: Any]])?.first
    }

    static func look(_ allowed: Set<Signed>, _ excluded: [String]) -> Look {
        let all = panes(everyWindow())
        return Look(allowing: allowed, who: { identity(of: $0, leaving: excluded) }, over: { pid in
            let app = AXUIElementCreateApplication(pid)
            AXUIElementSetMessagingTimeout(app, 1)
            return overApp(panels: filePanels(all.filter { $0.pid == pid }, drawnBy: all), marks: marks(app), isShown: true)
        })
    }

    static func listed() async throws -> (content: SCShareableContent, windows: [(window: CGWindowID, pid: pid_t)]) {
        let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
        return (content, content.windows.map { ($0.windowID, $0.owningApplication?.processID ?? row($0.windowID)?[kCGWindowOwnerPID as String] as? pid_t ?? -1) })
    }

    /// Only named windows are ever in it, so no banner, menu bar, Dock, desktop or window of another app is.
    static func captured(_ view: View, _ look: () -> Look, width: Int, height: Int) async throws -> Picture<CGImage>? {
        guard #available(macOS 14.2, *) else { throw Failure("A picture of only the allowed apps needs macOS 14.2 or later.") }
        let (content, windows) = try await listed()
        guard let display = content.displays.first(where: { $0.displayID == view.display }) else {
            throw Failure("The main display is no longer available for capture.")
        }
        return try await look().picture(of: windows, again: { (look(), try await listed().windows) }) { named in
            let filter = SCContentFilter(display: display, including: content.windows.filter { named.contains($0.windowID) })
            filter.includeMenuBar = false
            let config = SCStreamConfiguration()
            (config.width, config.height, config.showsCursor) = (width, height, false)
            // Otherwise macOS adds what hangs from a window, whoever draws it.
            config.includeChildWindows = false
            config.backgroundColor = PLAIN
            return try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
        }
    }

    /// What shows where no allowed window is.
    static let PLAIN = CGColor(gray: 0.5, alpha: 1)

    nonisolated static func inFront() -> pid_t { NSWorkspace.shared.frontmostApplication?.processIdentifier ?? -1 }

    static func glance(_ view: View, _ look: () -> Look) async throws -> Data {
        let hidden = try JSONEncoder().encode(Hidden())
        let first = look()
        switch front(view.application, first) {
        case .hidden: return hidden
        case .named(let app): return try JSONEncoder().encode(Named(app: app))
        case .shown: break
        }
        guard let picture = try await captured(view, look, width: FINGERPRINT_SIDE * 2, height: FINGERPRINT_SIDE * 2) else { return hidden }
        let read = Glance(fingerprint: Data(try greys(picture.image)).base64EncodedString(),
                          app: first.identity(view.application).name,
                          title: row(view.window)?[kCGWindowName as String] as? String ?? "",
                          text: windowText(view.application),
                          of: picture.of.union([first.identity(view.application).signed]),
                          pid: view.application)
        // Whoever came to the front meanwhile, or a panel that came up, may be what was read.
        guard inFront() == view.application, front(view.application, look()) == .shown else { return hidden }
        return try JSONEncoder().encode(read)
    }

    static func shot(_ view: View, _ look: () -> Look) async throws -> Data {
        let picture = try await captured(view, look, width: view.width, height: view.height)
        var unallowed: String?
        if case .named(let app) = front(inFront(), look()) { unallowed = app }
        return try JSONEncoder().encode(Shot(jpeg: try picture.map { try jpeg($0.image) }, of: picture?.of ?? [], front: unallowed))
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

    nonisolated static func element(_ value: CFTypeRef?) -> AXUIElement? {
        value.flatMap { CFGetTypeID($0) == AXUIElementGetTypeID() ? ($0 as! AXUIElement) : nil }
    }

    nonisolated static func placeOf(_ window: AXUIElement) -> CGRect? {
        var place = CGRect.zero
        guard let origin = attribute(window, kAXPositionAttribute), let size = attribute(window, kAXSizeAttribute),
              CFGetTypeID(origin) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID(),
              AXValueGetValue(origin as! AXValue, .cgPoint, &place.origin), AXValueGetValue(size as! AXValue, .cgSize, &place.size) else { return nil }
        return place
    }

    nonisolated static func onScreen() -> [[String: Any]]? {
        CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]]
    }

    nonisolated static func frontApp() -> pid_t {
        let system = AXUIElementCreateSystemWide()
        AXUIElementSetMessagingTimeout(system, 1)
        var front: pid_t = 0
        if let app = element(attribute(system, kAXFocusedApplicationAttribute)) { AXUIElementGetPid(app, &front) }
        return front
    }

    /// The window keys sent to the front would reach, when it is this app's and macOS leaves no doubt.
    nonisolated static func keyWindow(of pid: pid_t, _ app: AXUIElement) -> CGWindowID? {
        guard frontApp() == pid, let focused = element(attribute(app, kAXFocusedWindowAttribute)).flatMap(windowOf), let place = placeOf(focused) else { return nil }
        let own = (onScreen() ?? []).filter { $0[kCGWindowOwnerPID as String] as? pid_t == pid && $0[kCGWindowLayer as String] as? Int == 0 }
        return only(own.map { ($0, bounds($0), $0[kCGWindowName as String] as? String) }, at: place, titled: titleOf(focused))?[kCGWindowNumber as String] as? CGWindowID
    }

    nonisolated static func titleOf(_ window: AXUIElement) -> String? { attribute(window, kAXTitleAttribute) as? String }

    /// The window of accessibility that is the one with this number.
    nonisolated static func found(_ window: CGWindowID, in windows: [AXUIElement]) -> AXUIElement? {
        let there = row(window)
        return only(windows.map { ($0, placeOf($0), titleOf($0)) }, at: there.flatMap(bounds), titled: there?[kCGWindowName as String] as? String)
    }

    /// Brings a window to the front and waits until it has the keyboard. The caller is told which window does, never that this worked.
    nonisolated static func raise(_ window: CGWindowID, of pid: pid_t, _ app: AXUIElement, use: WindowUse) {
        guard let one = found(window, in: attribute(app, kAXWindowsAttribute) as? [AXUIElement] ?? []) else { return }
        use.raise({
            AXUIElementPerformAction(one, kAXRaiseAction as CFString)
        }, front: {
            AXUIElementSetAttributeValue(app, kAXFrontmostAttribute as CFString, kCFBooleanTrue)
        })
        let until = ProcessInfo.processInfo.systemUptime + 0.5
        while !use.stopped, ProcessInfo.processInfo.systemUptime < until, keyWindow(of: pid, app) != window {
            usleep(10_000)
        }
    }

    /// The window an element is in. A sheet belongs to the window it hangs from.
    nonisolated static func windowOf(_ element: AXUIElement) -> AXUIElement? {
        var one = self.element(attribute(element, kAXWindowAttribute)) ?? element
        for _ in 0..<4 {
            guard attribute(one, kAXRoleAttribute) as? String == kAXSheetRole as String, let around = self.element(attribute(one, kAXParentAttribute)) else { break }
            one = around
        }
        return attribute(one, kAXRoleAttribute) as? String == kAXWindowRole as String ? one : nil
    }

    nonisolated static func folder() -> URL? { (try? executable(getpid()))?.deletingLastPathComponent() }

    nonisolated static func identity(of pid: pid_t, leaving excluded: [String]) -> Identity {
        let running = App(running: pid)
        let program = try? executable(pid)
        let maker = Maker.of(running: pid)
        return Identity(maker, name: running.name.isEmpty ? program?.lastPathComponent ?? "" : running.name,
                        tend: [maker.bundle, running.bundle].contains(TEND_BUNDLE) || isTends(program: program, beside: folder()),
                        left: leavesOut(excluded, bundle: running.bundle, name: running.name, apps: apps(pid)), service: isServiceProgram(program?.path ?? ""))
    }

    nonisolated static func owner(_ window: CGWindowID) throws -> pid_t {
        guard let pid = row(window)?[kCGWindowOwnerPID as String] as? pid_t else { throw Failure("That window is gone.") }
        return pid
    }

    nonisolated static func owners(_ question: Question) throws -> [String: [Owned]] {
        let excluded = try question.excluded()
        let panels = filePanels(panes(onScreen() ?? []), drawnBy: panes(everyWindow()))
        var read: [pid_t: Identity] = [:]
        return ["owners": try question.windows().compactMap { window in
            guard let pid = try? owner(window) else { return nil }
            let app = read[pid] ?? identity(of: pid, leaving: excluded)
            read[pid] = app
            return Owned(window: window, pid: pid, app: app, panel: panels.contains(window))
        }]
    }

    /// The front is read last, since raising takes a moment, and whose the window is after that.
    nonisolated static func ready(_ question: Question, use: WindowUse) throws -> Standing {
        let window = try question.window()
        let pid = try owner(window)
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 1)
        if try question.raise(), keyWindow(of: pid, app) != window { raise(window, of: pid, app, use: use) }
        let points = try question.points()
        let asks = try question.asks()
        var checkedFrame: CGRect?
        var hit: AXUIElement?
        let around = try Around(window, of: pid, asks: {
            guard asks, let point = points?.first, let frame = row(window).flatMap(bounds) else { return }
            checkedFrame = frame
            guard pageChecks.settled(pid, use: use, now: { Int(DispatchTime.now().uptimeNanoseconds / 1_000_000) },
                                     waits: { ms in Thread.sleep(forTimeInterval: Double(ms) / 1_000) }),
                  (try? owner(window)) == pid, row(window).flatMap(bounds) == frame else { return }
            let visible = onScreen().map { shows(window, in: panes($0)) } ?? false
            hit = word(of: app, pid: pid, use: use, covered: !visible, at: CGPoint(x: frame.minX + point.x, y: frame.minY + point.y))
        }, shown: {
            guard let rows = onScreen() else { throw Failure("The Mac could not list its windows.") }
            return panes(rows)
        }, frame: { row(window).flatMap(bounds) }, every: { panes(everyWindow()) }, marks: { marks(app) })
        let (shown, frame, panel) = (around.shown, around.frame, around.panel)
        let (isBegun, reads, asksCursor) = (try question.begun(), try question.reads(), try question.cursor())
        let field = try question.field().map { Self.field($0, isBegun: isBegun, in: window, at: frame, of: app) }
        let step = try question.gives()
        let mayGive = try panel == .none || (panel == .unsure && question.sure())
        let focused = try question.field().flatMap { looked in field.flatMap { field in step.flatMap { mayGive ? focus(field, looked, in: window, at: frame, of: app, pid, $0, use: use) : nil } } }
        let typed = Typed(holds: { reads ? field?.part.flatMap { heldText(attribute($0, kAXValueAttribute)) } : nil },
                          cursor: { asksCursor ? cursor(in: field?.part, of: app, isSeen: shows(window, in: shown)) : nil })
        func met(at places: [CGPoint]) -> Pointer {
            let caught: UInt32? = catcher(of: places, in: window, at: frame, ours: drawings(shown), taking: takesPointer)
            let isHome: Bool = caught.map { (one: UInt32) -> Bool in isHomes(one, among: shown, beside: folder()) } ?? false
            return Pointer(front: frontApp() == pid, lands: caught == nil, home: isHome)
        }
        return Standing(pid: pid, app: identity(of: try owner(window), leaving: try question.excluded()), secure: secure(app, of: pid), panel: panel,
                     pointer: points.map(met),
                     isTold: asks ? hit != nil && frame == checkedFrame : nil,
                     isThere: try question.was().map { was in frame.map { isThere(was, at: $0, by: hit) } ?? false },
                     row: try question.row().map { looked in frame.map { isOpen(looked, at: $0, by: hit) } ?? false },
                     field: focused?.field ?? field?.is,
                     persons: isPersons(pid),
                     keys: keys(of: pid),
                     keyboard: step == nil ? nil : focused?.keyboard ?? Focused.Keyboard.none,
                     cursor: typed.cursor, holds: typed.holds)
    }

    private nonisolated static let pageChecks = PageChecks()

    nonisolated static func word(of app: AXUIElement, pid: pid_t, use: WindowUse, covered: Bool, at place: CGPoint) -> AXUIElement? {
        func isPage(_ part: AXUIElement) -> Bool { attribute(part, kAXRoleAttribute) as? String == "AXWebArea" }
        var nested = false
        /// The page around a part, past the pages inside it.
        func page(_ part: AXUIElement) -> AXUIElement? {
            var (one, last) = (part, isPage(part) ? part : nil)
            for _ in 0..<200 {
                guard let around = element(attribute(one, kAXParentAttribute)) else { break }
                one = around
                if isPage(one) {
                    if last != nil { nested = true }
                    last = one
                }
            }
            return last
        }
        return pagesWord(at: place, for: pid, checks: pageChecks, others: { (here: AXUIElement) -> [CGPoint] in page(here).flatMap(placeOf).map { otherPlaces(in: $0, around: isPage(here) ? nil : placeOf(here)) } ?? [] },
                         ask: { (at: CGPoint) -> AXUIElement? in use.stopped ? nil : part(of: app, at: at) }, isWeb: chromeNode, isPage: isPage,
                         spans: { (one: AXUIElement) -> Bool in placeOf(one)?.contains(place) == true }, same: { (a: AXUIElement, b: AXUIElement) -> Bool in CFEqual(a, b) },
                         now: { Int(DispatchTime.now().uptimeNanoseconds / 1_000_000) }, waits: { (ms: Int) in Thread.sleep(forTimeInterval: Double(ms) / 1_000) },
                         nested: { nested }, covered: covered)
    }

    /// A banner can cover a control even when the browser window itself is fully visible.
    nonisolated static func isThere(_ was: Question.Looked, at frame: CGRect, by hit: AXUIElement?) -> Bool {
        guard let hit, let chrome = chromeNode(hit) else { return false }
        return !chrome || isOpen(was, at: frame, by: hit)
    }

    nonisolated static func isOpen(_ row: Question.Looked, at frame: CGRect, by told: AXUIElement?) -> Bool {
        guard let hit = told else { return false }
        let place = CGPoint(x: frame.minX + row.x, y: frame.minY + row.y)
        return showsRow(FieldName(row), at: place, holding(hit, most: 10) { placeOf($0).map { near($0, frame) } ?? false },
                        read: { part in FieldName.of(FieldName(row)) { try words($0, of: part) } }, frame: placeOf)
    }

    nonisolated static func part(of app: AXUIElement, at place: CGPoint) -> AXUIElement? {
        var hit: AXUIElement?
        return AXUIElementCopyElementAtPosition(app, Float(place.x), Float(place.y), &hit) == .success ? hit : nil
    }

    /// Only the engine of Chrome, and of the apps built on it, has this attribute.
    nonisolated static func chromeNode(_ part: AXUIElement) -> Bool? {
        try? answered(part, "ChromeAXNodeId") != nil
    }

    /// Whether what the person types now may go to that app.
    nonisolated static func isPersons(_ pid: pid_t) -> Bool {
        let top = (onScreen() ?? []).first { $0[kCGWindowLayer as String] as? Int == 0 }
        return mayBeTypedIn(pid, named: frontApp(), front: inFront(), top: top?[kCGWindowOwnerPID as String] as? pid_t)
    }

    nonisolated static func keys(of pid: pid_t) -> Keys { Keys(of: pid, named: frontApp(), front: inFront()) }

    nonisolated static func cursor(in part: AXUIElement?, of app: AXUIElement, isSeen: Bool) -> TextCursor {
        settled({
            do {
                guard let now = element(try answered(app, kAXFocusedUIElementAttribute)) else { return .unread }
                let isIn = part.map { (part: AXUIElement) -> Bool in isInside(part, now, same: CFEqual) { element(attribute($0, kAXParentAttribute)) } }
                return TextCursor(isIn: isIn, now: FieldName.withCursor { try words($0, of: now) }, isSeen: isSeen)
            } catch { return .unread }
        }, isUnread: { $0 == .unread })
    }

    nonisolated static let MOST_PARTS = 4_000

    /// Gives a field the keyboard of its page while it is the one of the look. Its app stays in front or behind, as it was.
    nonisolated static func focus(_ found: (is: FieldNow, part: AXUIElement?), _ looked: Question.Looked, in window: CGWindowID, at frame: CGRect?, of app: AXUIElement, _ pid: pid_t, _ step: Question.Step, use: WindowUse) -> Focused? {
        guard let frame else { return nil }
        // Without the same field nothing is given, so the app stands in for it.
        let part = found.part ?? app
        // A page can have a password field ready once its window comes to the front, and another field ends that.
        return Focused(found.is, use: use, isChrome: chromeNode(part) == true, isFront: { keyWindow(of: pid, app) == window }, isSecure: { step != .raised && IsSecureEventInputEnabled() },
                       isPersons: { isInTheWay(persons: isPersons(pid), keys(of: pid), step) }, has: {
            // A page that nobody sees tells what changed in it once it is asked what lies somewhere in it.
            _ = Self.part(of: app, at: CGPoint(x: frame.midX, y: frame.midY))
            return attribute(part, kAXFocusedAttribute) as? Bool == true || isInside(part, element(attribute(app, kAXFocusedUIElementAttribute)), same: CFEqual) { element(attribute($0, kAXParentAttribute)) }
        }, gives: {
            AXUIElementSetAttributeValue(part, kAXFocusedAttribute as CFString, kCFBooleanTrue)
        }, waits: { usleep(10_000) }, again: {
            // The page may have scrolled to it.
            guard let at = placeOf(part) else { return .changed }
            return now(Question.Looked(role: looked.role, name: looked.name, x: at.midX - frame.minX, y: at.midY - frame.minY), at: frame, of: app).is
        })
    }

    private nonisolated static let begun = OSAllocatedUnfairLock<Begun<AXUIElement>>(uncheckedState: Begun())

    /// How a field stands to its row in the look, with the field itself while it is there. Once something was written into it, the field itself counts, and not its place.
    nonisolated static func field(_ looked: Question.Looked, isBegun: Bool, in window: UInt32, at frame: CGRect?, of app: AXUIElement) -> (is: FieldNow, part: AXUIElement?) {
        func found() -> (is: FieldNow, part: AXUIElement?) { now(looked, at: frame, of: app, everywhere: !isBegun) }
        guard isBegun else {
            let field = found()
            begun.withLockUnchecked { $0.begins(window, looked, in: field.part) }
            return field
        }
        return begun.withLockUnchecked { $0 }.stands(window, looked, since: { part in
            frame.flatMap { frame in settled({ fields(like: looked, at: frame, of: app).since(FieldName(looked), part) }, isUnread: { $0 == FieldNow.unread }) }
        }, now: found)
    }

    /// How a field of the window with that frame stands to its row in the look, by what its app says is there now, with that field when it is the same.
    nonisolated static func now(_ looked: Question.Looked, at frame: CGRect?, of app: AXUIElement, everywhere: Bool = true) -> (is: FieldNow, part: AXUIElement?) {
        guard let frame else { return (.changed, nil) }
        let place = CGPoint(x: frame.minX + looked.x, y: frame.minY + looked.y)
        return settled({ fields(like: looked, at: frame, of: app).now(FieldName(looked), at: place, everywhere: everywhere) }, isUnread: { $0.is == FieldNow.unread })
    }

    /// What is drawn anew while it is read cannot be read, and is there a moment later.
    private nonisolated static func settled<Read>(_ read: () -> Read, isUnread: (Read) -> Bool) -> Read {
        let until = ProcessInfo.processInfo.systemUptime + 0.3
        var last = read()
        for _ in 0..<2 where isUnread(last) && ProcessInfo.processInfo.systemUptime < until { last = read() }
        return last
    }

    /// Reads the fields of the window with that frame that are like this one.
    private nonisolated static func fields(like looked: Question.Looked, at frame: CGRect, of app: AXUIElement) -> Fields<AXUIElement> {
        func isHere(_ window: AXUIElement) -> Bool { placeOf(window).map { near($0, frame) } ?? false }
        return Fields(windows: windows(of: app).filter(isHere), most: MOST_PARTS, shown: { shownAt($0, of: app, most: 5, isHere) }, children: { part in
            try answered(part, kAXChildrenAttribute) as? [AXUIElement] ?? []
        }, frame: { part in
            var (origin, size) = (CGPoint.zero, CGSize.zero)
            guard let at = try answered(part, kAXPositionAttribute), let extent = try answered(part, kAXSizeAttribute),
                  CFGetTypeID(at) == AXValueGetTypeID(), CFGetTypeID(extent) == AXValueGetTypeID(),
                  AXValueGetValue(at as! AXValue, .cgPoint, &origin), AXValueGetValue(extent as! AXValue, .cgSize, &size) else { return nil }
            return CGRect(origin: origin, size: size)
        }, read: { part in FieldName.of(FieldName(looked)) { try words($0, of: part) } })
    }

    /// An attribute, or nil when an app has no such thing. Throws when that cannot be known.
    nonisolated static func answered(_ one: AXUIElement, _ name: String, for which: FieldName.Words? = nil) throws -> CFTypeRef? {
        var value: CFTypeRef?
        let error = AXUIElementCopyAttributeValue(one, name as CFString, &value)
        return try said(error, value, for: which)
    }

    nonisolated static func inside(_ one: AXUIElement) -> [AXUIElement] { attribute(one, kAXChildrenAttribute) as? [AXUIElement] ?? [] }

    /// Every window the app tells of, since it can leave some out of its list, and the sheets on them.
    nonisolated static func windows(of app: AXUIElement) -> [AXUIElement] {
        let main = [kAXFocusedWindowAttribute, kAXMainWindowAttribute].compactMap { element(attribute(app, $0)) }
        let all = (attribute(app, kAXWindowsAttribute) as? [AXUIElement] ?? []) + inside(app) + main
        let own = all.reduce(into: [AXUIElement]()) { all, one in
            if !all.contains(where: { CFEqual($0, one) }) { all.append(one) }
        }
        return own + own.flatMap { inside($0).filter { attribute($0, kAXRoleAttribute) as? String == kAXSheetRole as String } }
    }

    /// What the app shows at a place, with what holds it.
    nonisolated static func shownAt(_ place: CGPoint, of app: AXUIElement, most: Int, _ isHere: (AXUIElement) -> Bool) -> [AXUIElement] {
        part(of: app, at: place).map { holding($0, most: most, isHere) } ?? []
    }

    /// A part with what holds it, where that is in the window it is asked for.
    nonisolated static func holding(_ part: AXUIElement, most: Int, _ isHere: (AXUIElement) -> Bool) -> [AXUIElement] {
        // A sheet's own parts name the window under it, and the sheet as what they stand on.
        guard [kAXWindowAttribute, kAXTopLevelUIElementAttribute].contains(where: { element(attribute(part, $0)).map(isHere) == true }) else { return [] }
        var parts = [part]
        while parts.count < most, let around = element(attribute(parts.last!, kAXParentAttribute)) { parts.append(around) }
        return parts
    }

    /// What an app says of a part of its window, or nil when it says nothing. Throws when it cannot be read.
    nonisolated static func words(_ which: FieldName.Words, of one: AXUIElement) throws -> String? {
        func read(_ name: String, of one: AXUIElement) throws -> CFTypeRef? { try answered(one, name, for: which) }
        switch which {
        case .role: return try read(kAXRoleAttribute, of: one) as? String
        case .subrole: return try read(kAXSubroleAttribute, of: one) as? String
        case .title: return try read(kAXTitleAttribute, of: one) as? String
        case .description: return try read(kAXDescriptionAttribute, of: one) as? String
        case .placeholder: return try read(kAXPlaceholderValueAttribute, of: one) as? String
        case .label:
            guard let label = element(try read(kAXTitleUIElementAttribute, of: one)) else { return nil }
            let value = try read(kAXValueAttribute, of: label) as? String ?? ""
            return value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? try read(kAXTitleAttribute, of: label) as? String : value
        }
    }

    nonisolated static func secure(_ app: AXUIElement, of pid: pid_t) -> Secure {
        guard IsSecureEventInputEnabled() else { return .off }
        let holder = (CGSessionCopyCurrentDictionary() as? [String: Any])?["kCGSSessionSecureInputPID"] as? pid_t
        let cursor = element(attribute(app, kAXFocusedUIElementAttribute)).map {
            Cursor(role: attribute($0, kAXRoleAttribute) as? String ?? "", isEmpty: (attribute($0, kAXChildrenAttribute) as? [AXUIElement] ?? []).isEmpty)
        }
        return Secure(isOn: true, holder: holder, app: pid, cursor: cursor)
    }

    nonisolated static func takesPointer(_ point: CGPoint, below window: UInt32) -> UInt32 {
        let height = CGDisplayBounds(CGMainDisplayID()).height
        return DispatchQueue.main.sync {
            UInt32(clamping: NSWindow.windowNumber(at: NSPoint(x: point.x, y: height - point.y), belowWindowWithWindowNumber: Int(window)))
        }
    }

    nonisolated static func placed(_ wanted: String) -> URL? {
        if wanted.hasPrefix("/") { return URL(fileURLWithPath: wanted) }
        let bare = plainApp(wanted)
        return NSWorkspace.shared.urlForApplication(withBundleIdentifier: wanted)
            ?? NSWorkspace.shared.runningApplications.first { plainApp($0.localizedName ?? "") == bare }?.bundleURL
            ?? ["/Applications", "/Applications/Utilities", "/System/Applications", "/System/Applications/Utilities", "\(NSHomeDirectory())/Applications"].map { URL(fileURLWithPath: "\($0)/\(bare).app") }.first { FileManager.default.fileExists(atPath: $0.path) }
    }

    nonisolated static func found(_ wanted: String, leaving excluded: [String]) throws -> Found {
        guard let app = placed(wanted)?.resolvingSymlinksInPath(), app.pathExtension.lowercased() == "app",
              FileManager.default.fileExists(atPath: app.path) else { throw Failure("No app of that name is installed.") }
        let info = appInfo(app)
        let bundle = info["CFBundleIdentifier"] as? String ?? ""
        let names = ["CFBundleDisplayName", "CFBundleName"].compactMap { info[$0] as? String }
        let shown = names.first ?? app.deletingPathExtension().lastPathComponent
        let maker = Maker.of(app: app)
        let own = NSWorkspace.shared.runningApplications.filter { isRunning($0.bundleURL?.resolvingSymlinksInPath(), $0.bundleIdentifier, as: app, bundle) }
            .map(\.processIdentifier).first(where: isPersons)
        return Found(path: app.path, app: Identity(maker, name: shown, tend: [maker.bundle, bundle].contains(TEND_BUNDLE),
            left: leavesOut(excluded, bundle: bundle, name: shown, apps: names + enclosingApps(app) { _ in [] }), service: false),
            persons: own != nil, keys: keys(of: own ?? -1))
    }

    /// The titles of an app's menus from the left. The first is always the Apple menu, whatever it is called.
    nonisolated static func menus(of pid: pid_t) throws -> [String: [String]] {
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 1)
        guard let bar = element(attribute(app, kAXMenuBarAttribute)), let menus = attribute(bar, kAXChildrenAttribute) as? [AXUIElement], !menus.isEmpty else {
            throw Failure("The Mac could not read the app's menus.")
        }
        let titles = menus.map { attribute($0, kAXTitleAttribute) as? String }
        guard titles.first != .some(nil) else { throw Failure("The Mac could not read the app's first menu.") }
        return ["titles": titles.map { $0 ?? "" }]
    }

    /// Reads the Mac afresh for each question. One it cannot answer gets a line with no answer in it.
    nonisolated static func answer(_ question: Question, use: WindowUse?) -> Data {
        let answered: Data?
        switch question.action {
        case .menus: answered = try? answerLine(question.ask, menus(of: question.pid()))
        case .owners: answered = try? answerLine(question.ask, owners(question))
        case .window:
            guard let use, !use.stopped else { return noAnswerLine(question.ask) }
            answered = try? answerLine(question.ask, ready(question, use: use))
        case .app: answered = try? answerLine(question.ask, found(question.app(), leaving: question.excluded()))
        // The bar answers those itself: it alone heard who pressed, and knows where its Tendy goes.
        case .release, .arrived: answered = nil
        }
        return answered ?? noAnswerLine(question.ask)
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
        if request.action == .grants {
            try await allowed([.seeing]).orRefuses()
            return
        }
        if request.action == .app {
            FileHandle.standardOutput.write(try JSONEncoder().encode(found(request.app(), leaving: request.excluded()).app))
            return
        }
        let (allowed, excluded) = (try request.allowed(), try request.excluded())
        let look = { Self.look(allowed, excluded) }
        if request.action == .still {
            FileHandle.standardOutput.write(try JSONEncoder().encode(Still(still: look().shows(try request.pid()))))
            return
        }
        try await Self.allowed([]).orRefuses()
        let view = try currentView()
        FileHandle.standardOutput.write(request.action == .glance ? try await glance(view, look) : try await shot(view, look))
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
