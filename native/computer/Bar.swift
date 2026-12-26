import AppKit

private let EDGE: CGFloat = 5
private let STILL_COMING = 0.1

private final class Edge: NSView {
    override func draw(_ dirty: NSRect) {
        ACCENT.setStroke()
        let line = NSBezierPath(rect: bounds.insetBy(dx: EDGE / 2, dy: EDGE / 2))
        line.lineWidth = EDGE
        line.stroke()
    }
}

/// Shows who uses this Mac, over every app and space, until its input closes.
@MainActor
final class Bar: NSObject {
    private var rows: [Row] = []
    private var uses = WindowUses()
    private var pill: NSPanel?
    private var edges: [NSPanel] = []
    /// The one Tendy, drawn once for each screen, since macOS shows a window on one screen only.
    private var actors: [Actor] = []
    private var face: String?
    /// Where the overlay shows the Tendy, which came out from there and goes back there before it leaves.
    private var home: CGPoint?
    /// When the Tendy stands where it was last sent.
    private var arrives: CFTimeInterval = 0
    private var goesHome = false
    private var monitors: [Any] = []
    private var presses = Presses()
    private var buttonMonitors: [Any] = []
    /// Whether the daemon said to keep the bar's windows out of screen recordings and shares. Until it says so, they show there.
    private var isKeptOut = false

    func run() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        NotificationCenter.default.addObserver(self, selector: #selector(redraw), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        // Lines arrive through the run loop, one after another. The main queue turns as well while this runs.
        Thread.detachNewThread {
            while let line = readLine(strippingNewline: true) {
                if let question = try? JSONDecoder().decode(Question.self, from: Data(line.utf8)) {
                    if question.action == .release {
                        // The driver has just ended, and what was pressed until then may still be on its way here.
                        DispatchQueue.main.asyncAfter(deadline: .now() + STILL_COMING) { MainActor.assumeIsolated { self.release(question.ask) } }
                        continue
                    }
                    if question.action == .arrived {
                        Bar.onMain { self.arrived(question.ask) }
                        continue
                    }
                    // Through the main thread, so an answer means the rows sent before it are drawn. Then off it, so an app that hangs never holds Stop.
                    Bar.onMain {
                        let use = self.uses[question.tendy]
                        DispatchQueue.global(qos: .userInitiated).async { say(Mac.answer(question, use: use)) }
                    }
                    continue
                }
                guard let sent = try? JSONDecoder().decode(Sent.self, from: Data(line.utf8)) else { continue }
                Bar.onMain {
                    if let out = sent.outOfCaptures { self.keepsOut(out) }
                    if let rows = sent.rows { self.show(rows) }
                    if let act = sent.act { self.act(act) }
                }
            }
            exit(0)
        }
        say(Data("{\"kind\":\"ready\"}\n".utf8))
        app.run()
    }

    nonisolated private static func onMain(_ work: @escaping @MainActor () -> Void) {
        CFRunLoopPerformBlock(CFRunLoopGetMain(), CFRunLoopMode.commonModes.rawValue) { MainActor.assumeIsolated(work) }
        CFRunLoopWakeUp(CFRunLoopGetMain())
    }

    private func show(_ next: [Row]) {
        guard next != rows else { return }
        uses.show(next.map(\.tendy))
        rows = next
        redraw()
    }

    private func panel(_ frame: NSRect, _ view: NSView) -> NSPanel {
        barPanel(frame, view, keptOut: isKeptOut)
    }

    private func keepsOut(_ out: Bool) {
        guard out != isKeptOut else { return }
        isKeptOut = out
        var windows: [NSWindow] = edges
        windows += actors.map(\.stage)
        if let pill { windows.append(pill) }
        keepOut(windows, out)
    }

    @objc private func redraw() {
        pill?.orderOut(nil)
        edges.forEach { $0.orderOut(nil) }
        pill = nil
        edges = []
        let front = rows.contains(where: \.front)
        watch(front)
        if !front { goBack() }
        guard !rows.isEmpty, let screen = NSScreen.screens.first else { return }
        if front {
            edges = NSScreen.screens.map { one in
                let edge = panel(one.frame, Edge())
                edge.ignoresMouseEvents = true
                edge.orderFrontRegardless()
                return edge
            }
        }
        let area = screen.visibleFrame
        let view = barLines(rows, available: area.width, target: self, action: #selector(pressed))
        let shown = panel(barFrame(view.fittingSize, on: area), view)
        shown.hasShadow = true
        shown.ignoresMouseEvents = front
        shown.orderFrontRegardless()
        pill = shown
        appear(under: shown.frame)
        NSAccessibility.post(element: shown, notification: .announcementRequested, userInfo: [
            .announcement: rows.map(\.words).joined(separator: ". "),
            .priority: (front ? NSAccessibilityPriorityLevel.high : .low).rawValue
        ])
    }

    /// Where the Tendy comes out from: where the overlay shows it, or else under the bar.
    private func appear(under pill: NSRect) {
        guard let row = rows.first(where: \.front) else { return }
        goesHome = false
        let screens = NSScreen.screens.map(\.frame)
        let from = row.stands.flatMap(onScreen)
        if actors.map(\.stage.frame) == screens, face == row.face, home == from { return }
        vanish()
        actors = screens.compactMap { screen in
            let view = NSView()
            view.wantsLayer = true
            let stage = panel(screen, view)
            stage.ignoresMouseEvents = true
            stage.orderFrontRegardless()
            return Actor(row.face, on: stage, accent: ACCENT)
        }
        face = row.face
        home = from
        arrives = CACurrentMediaTime()
        if let from {
            actors.forEach { $0.appear(standing: from) }
        } else {
            actors.forEach { $0.appear(at: CGPoint(x: pill.midX, y: pill.minY)) }
        }
    }

    /// One that came out of the overlay goes back there and waits to leave, so the overlay shows its own first.
    private func goBack() {
        guard let home else { return vanish() }
        guard !goesHome else { return }
        goesHome = true
        arrives = CACurrentMediaTime() + (actors.map { $0.back(to: home) }.max() ?? 0)
    }

    private func vanish() {
        actors.forEach { $0.leave() }
        actors = []
        home = nil
        goesHome = false
    }

    /// Answers once the Tendy stands where it was last sent.
    private func arrived(_ ask: Int) {
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, arrives - CACurrentMediaTime())) {
            say((try? answerLine(ask, [String: Int]())) ?? noAnswerLine(ask))
        }
    }

    /// A point from the top left of the main screen, as AppKit has it.
    private func onScreen(_ spot: Act.Spot) -> CGPoint? {
        NSScreen.screens.first.map { CGPoint(x: spot.x, y: $0.frame.maxY - spot.y) }
    }

    private func act(_ act: Act) {
        if act.does == .leave { return vanish() }
        let spot = act.at.flatMap(onScreen)
        for actor in actors {
            switch act.does {
            case .click: actor.click(at: spot)
            case .type: actor.type(at: spot)
            case .go: if let spot { actor.go(to: spot) }
            case .leave: break
            }
        }
    }

    /// Lets go of the buttons that no hand holds, where the pointer is. A press of the person's that is heard until now keeps its button. One that comes later is behind the release, so it stays down.
    private func release(_ ask: Int) {
        let ups: [CGMouseButton: CGEventType] = [.left: .leftMouseUp, .right: .rightMouseUp]
        let down = Set(ups.keys.filter { CGEventSource.buttonState(.combinedSessionState, button: $0) })
        let place = CGEvent(source: nil)?.location ?? .zero
        let held = presses.toLetGo(of: down)
        for button in held { CGEvent(mouseEventSource: nil, mouseType: ups[button]!, mouseCursorPosition: place, mouseButton: button)?.post(tap: .cghidEventTap) }
        say((try? answerLine(ask, ["released": held.count])) ?? noAnswerLine(ask))
    }

    /// Hears who presses the mouse buttons, from the first time a Tendy takes over until the bar closes, since a release is asked only after Stop. Only a local monitor hears a press on the bar itself.
    private func hearButtons() {
        guard buttonMonitors.isEmpty else { return }
        let buttons: NSEvent.EventTypeMask = [.leftMouseDown, .leftMouseUp, .rightMouseDown, .rightMouseUp]
        buttonMonitors = [
            NSEvent.addGlobalMonitorForEvents(matching: buttons) { [weak self] in self?.presses.hear($0.cgEvent) },
            NSEvent.addLocalMonitorForEvents(matching: buttons) { [weak self] in self?.presses.hear($0.cgEvent); return $0 }
        ].compactMap { $0 }
    }

    // While a Tendy has the pointer, its own clicks pass through the pill and only the person's hand can press it.
    private func watch(_ front: Bool) {
        guard front == monitors.isEmpty else { return }
        monitors.forEach(NSEvent.removeMonitor)
        monitors = []
        guard front else { return }
        hearButtons()
        let moved: (NSEvent) -> Void = { [weak self] event in
            guard let self, let pill = self.pill else { return }
            pill.ignoresMouseEvents = !(byHand(event.cgEvent) && pill.frame.contains(NSEvent.mouseLocation))
        }
        monitors = [
            NSEvent.addGlobalMonitorForEvents(matching: .mouseMoved, handler: moved),
            NSEvent.addLocalMonitorForEvents(matching: .mouseMoved) { moved($0); return $0 },
            NSEvent.addGlobalMonitorForEvents(matching: .leftMouseDragged) { [weak self] event in
                guard !byHand(event.cgEvent) else { return }
                let pointer = NSEvent.mouseLocation
                self?.actors.forEach { $0.follow(pointer) }
            },
            NSEvent.addGlobalMonitorForEvents(matching: .keyDown) { [weak self] event in
                guard let self, event.keyCode == ESCAPE, byHand(event.cgEvent) else { return }
                self.rows.filter(\.front).forEach { self.stop($0.tendy) }
            }
        ].compactMap { $0 }
    }

    @objc private func pressed(_ sender: NSButton) {
        // The button takes the release of a click on it for itself, so no monitor hears that one.
        presses.up(.left, byHand: true)
        guard let press = sender as? BarPress else { return }
        stop(press.tendy)
    }

    private func stop(_ tendy: String) {
        uses[tendy]?.stop()
        guard let line = try? stopLine(tendy) else { return }
        say(line)
        show(rows.filter { $0.tendy != tendy })
    }
}
