import AppKit

// The dark theme's paper, ink, accent, accent-foreground and leaf in apps/app/src/design-system.css.
private let PAPER = NSColor(srgbRed: 16.0 / 255, green: 25.0 / 255, blue: 21.0 / 255, alpha: 0.96)
private let INK = NSColor(srgbRed: 237.0 / 255, green: 246.0 / 255, blue: 239.0 / 255, alpha: 1)
private let ACCENT = NSColor(srgbRed: 135.0 / 255, green: 223.0 / 255, blue: 185.0 / 255, alpha: 1)
private let ON_ACCENT = NSColor(srgbRed: 12.0 / 255, green: 45.0 / 255, blue: 32.0 / 255, alpha: 1)
private let LEAF = NSColor(srgbRed: 191.0 / 255, green: 212.0 / 255, blue: 116.0 / 255, alpha: 1)
private let EDGE: CGFloat = 5

private final class Press: NSButton {
    let tendy: String

    init(_ row: Row, _ target: AnyObject, _ action: Selector) {
        tendy = row.tendy
        super.init(frame: .zero)
        self.target = target
        self.action = action
        isBordered = false
        wantsLayer = true
        layer?.cornerRadius = 9
        layer?.backgroundColor = (row.front ? ACCENT : INK.withAlphaComponent(0.16)).cgColor
        attributedTitle = NSAttributedString(string: row.front ? "\(row.press)  esc" : row.press, attributes: [
            .font: NSFont.systemFont(ofSize: 13, weight: .semibold),
            .foregroundColor: row.front ? ON_ACCENT : INK
        ])
        setAccessibilityLabel(row.press)
    }

    required init?(coder: NSCoder) { nil }
    override var intrinsicContentSize: NSSize { NSSize(width: attributedTitle.size().width + 24, height: 28) }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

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
    private var pill: NSPanel?
    private var edges: [NSPanel] = []
    private var stage: NSPanel?
    private var actor: Actor?
    private var face: String?
    private var monitors: [Any] = []

    func run() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        NotificationCenter.default.addObserver(self, selector: #selector(redraw), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        // The main queue does not turn while this runs inside it, so lines arrive through the run loop.
        Thread.detachNewThread {
            while let line = readLine(strippingNewline: true) {
                guard let sent = try? JSONDecoder().decode(Sent.self, from: Data(line.utf8)) else { continue }
                Bar.onMain {
                    if let rows = sent.rows { self.show(rows) }
                    if let act = sent.act { self.act(act) }
                }
            }
            exit(0)
        }
        FileHandle.standardOutput.write(Data("{\"kind\":\"ready\"}\n".utf8))
        app.run()
    }

    nonisolated private static func onMain(_ work: @escaping @MainActor () -> Void) {
        CFRunLoopPerformBlock(CFRunLoopGetMain(), CFRunLoopMode.commonModes.rawValue) { MainActor.assumeIsolated(work) }
        CFRunLoopWakeUp(CFRunLoopGetMain())
    }

    private func show(_ next: [Row]) {
        guard next != rows else { return }
        rows = next
        redraw()
    }

    private func panel(_ frame: NSRect, _ view: NSView) -> NSPanel {
        let made = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        made.level = .statusBar
        made.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        made.isOpaque = false
        made.backgroundColor = .clear
        made.hidesOnDeactivate = false
        made.contentView = view
        made.setFrame(frame, display: true)
        return made
    }

    @objc private func redraw() {
        pill?.orderOut(nil)
        edges.forEach { $0.orderOut(nil) }
        pill = nil
        edges = []
        let front = rows.contains(where: \.front)
        watch(front)
        if !front { vanish() }
        guard !rows.isEmpty, let screen = NSScreen.screens.first else { return }
        if front {
            edges = NSScreen.screens.map { one in
                let edge = panel(one.frame, Edge())
                edge.ignoresMouseEvents = true
                edge.orderFrontRegardless()
                return edge
            }
        }
        let view = drawn()
        let size = view.fittingSize
        let area = screen.visibleFrame
        let shown = panel(NSRect(x: area.midX - size.width / 2, y: area.maxY - size.height - 10, width: size.width, height: size.height), view)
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

    private func appear(under pill: NSRect) {
        guard let face = rows.first(where: \.front)?.face else { return }
        let whole = NSScreen.screens.map(\.frame).reduce(NSRect.null) { $0.union($1) }
        if let stage, stage.frame == whole, self.face == face { return }
        vanish()
        let view = NSView()
        view.wantsLayer = true
        let made = panel(whole, view)
        made.ignoresMouseEvents = true
        made.orderFrontRegardless()
        stage = made
        actor = Actor(face, on: made, accent: ACCENT)
        self.face = face
        actor?.appear(at: CGPoint(x: pill.midX, y: pill.minY))
    }

    private func vanish() {
        actor?.leave()
        stage?.orderOut(nil)
        actor = nil
        stage = nil
    }

    private func act(_ act: Act) {
        guard let main = NSScreen.screens.first else { return }
        let spot = act.at.map { CGPoint(x: $0.x, y: main.frame.maxY - $0.y) }
        switch act.does {
        case .click: actor?.click(at: spot)
        case .type: actor?.type(at: spot)
        case .go: spot.map { actor?.go(to: $0) }
        }
    }

    private func drawn() -> NSView {
        let lines = rows.map { row -> NSView in
            let dot = NSView()
            dot.wantsLayer = true
            dot.layer?.cornerRadius = 4
            dot.layer?.backgroundColor = (row.front ? ACCENT : LEAF).cgColor
            dot.widthAnchor.constraint(equalToConstant: 8).isActive = true
            dot.heightAnchor.constraint(equalToConstant: 8).isActive = true
            let words = NSTextField(labelWithString: row.words)
            words.font = .systemFont(ofSize: 13, weight: row.front ? .semibold : .regular)
            words.textColor = INK
            words.lineBreakMode = .byTruncatingTail
            words.widthAnchor.constraint(lessThanOrEqualToConstant: 460).isActive = true
            let line = NSStackView(views: [dot, words, NSView(), Press(row, self, #selector(pressed))])
            line.spacing = 10
            return line
        }
        let stack = NSStackView(views: lines)
        stack.orientation = .vertical
        stack.alignment = .width
        stack.spacing = 6
        stack.edgeInsets = NSEdgeInsets(top: 7, left: 14, bottom: 7, right: 7)
        stack.wantsLayer = true
        stack.layer?.backgroundColor = PAPER.cgColor
        stack.layer?.cornerRadius = 14
        stack.layer?.borderWidth = 1
        stack.layer?.borderColor = INK.withAlphaComponent(0.18).cgColor
        return stack
    }

    // While a Tendy has the pointer, its own clicks pass through the pill and only the person's hand can press it.
    private func watch(_ front: Bool) {
        guard front == monitors.isEmpty else { return }
        monitors.forEach(NSEvent.removeMonitor)
        monitors = []
        guard front else { return }
        let moved: (NSEvent) -> Void = { [weak self] event in
            guard let self, let pill = self.pill else { return }
            pill.ignoresMouseEvents = !(byHand(event.cgEvent) && pill.frame.contains(NSEvent.mouseLocation))
        }
        monitors = [
            NSEvent.addGlobalMonitorForEvents(matching: .mouseMoved, handler: moved),
            NSEvent.addLocalMonitorForEvents(matching: .mouseMoved) { moved($0); return $0 },
            NSEvent.addGlobalMonitorForEvents(matching: .leftMouseDragged) { [weak self] event in
                guard !byHand(event.cgEvent) else { return }
                self?.actor?.follow(NSEvent.mouseLocation)
            },
            NSEvent.addGlobalMonitorForEvents(matching: .keyDown) { [weak self] event in
                guard let self, event.keyCode == ESCAPE, byHand(event.cgEvent) else { return }
                self.rows.filter(\.front).forEach { self.stop($0.tendy) }
            }
        ].compactMap { $0 }
    }

    @objc private func pressed(_ sender: NSButton) {
        guard let press = sender as? Press else { return }
        stop(press.tendy)
    }

    private func stop(_ tendy: String) {
        guard let line = try? stopLine(tendy) else { return }
        FileHandle.standardOutput.write(line)
        show(rows.filter { $0.tendy != tendy })
    }
}
