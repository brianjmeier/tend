import AppKit

/// The drawings native/computer/acting/draw.py makes, by their place in its list.
enum Sheet {
    static let columns = 5
    static let rows = 2
    static let standing = 0, blinking = 1, reaching = 2, pointing = 3, pressing = 4, settling = 5
    static let typing = [6, 7, 8, 7, 6, 7, 8, 7, 9, 7, 8, 7]

    /// One cell as a layer reads it, from the bottom left.
    static func cell(_ index: Int) -> CGRect {
        let (across, down) = (CGFloat(columns), CGFloat(rows))
        return CGRect(x: CGFloat(index % columns) / across, y: 1 - CGFloat(index / columns + 1) / down, width: 1 / across, height: 1 / down)
    }
}

/// How a Tendy stands by a spot: its raised hand just short of it, and on the other side near the right edge.
struct Stance: Equatable {
    static let size = CGSize(width: 90, height: 96)
    // The raised hand in a drawing, from its top left, as shares of its size.
    static let hand = CGPoint(x: 0.17, y: 0.33)
    static let short: CGFloat = 14
    let feet: CGPoint
    let mirrored: Bool

    init(by spot: CGPoint, in screen: CGRect) {
        let size = Stance.size
        let reach = (0.5 - Stance.hand.x) * size.width + Stance.short
        mirrored = spot.x + reach + size.width / 2 > screen.maxX
        let x = mirrored ? spot.x - reach : spot.x + reach
        let y = spot.y - Stance.short - (1 - Stance.hand.y) * size.height
        feet = CGPoint(x: min(max(x, screen.minX + size.width / 2), screen.maxX - size.width / 2),
                       y: min(max(y, screen.minY), screen.maxY - size.height))
    }

    /// Standing on that point, as the overlay draws it.
    init(standing feet: CGPoint) {
        self.feet = feet
        mirrored = false
    }
}

private let GLIDE = 0.12
private let GOES_BACK = 0.35
private let TYPES_FOR = 0.9

/// A point of all screens, as a panel that covers one of them has it. Outside that panel nothing of it shows.
func inside(_ stage: CGRect, _ spot: CGPoint) -> CGPoint { CGPoint(x: spot.x - stage.minX, y: spot.y - stage.minY) }

// The dark theme's paper, ink, accent, accent-foreground and leaf in apps/app/src/design-system.css.
let PAPER = NSColor(srgbRed: 16.0 / 255, green: 25.0 / 255, blue: 21.0 / 255, alpha: 0.96)
let INK = NSColor(srgbRed: 237.0 / 255, green: 246.0 / 255, blue: 239.0 / 255, alpha: 1)
let ACCENT: NSColor = NSColor(srgbRed: 135.0 / 255, green: 223.0 / 255, blue: 185.0 / 255, alpha: 1)
let ON_ACCENT = NSColor(srgbRed: 12.0 / 255, green: 45.0 / 255, blue: 32.0 / 255, alpha: 1)
let LEAF = NSColor(srgbRed: 191.0 / 255, green: 212.0 / 255, blue: 116.0 / 255, alpha: 1)

/// How wide a line of the bar is, words and press together, whatever they say, so the bar and its press stand on one spot. Beside Take it back the words get about 460 points, beside Stop a little more, and longer words end in "…".
private let BAR_LINE: CGFloat = 612

/// Stop or Take it back on a line of the bar, for the Tendy of that line.
final class BarPress: NSButton {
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

/// The bar's lines, one for each Tendy, each as wide as any other whatever it says, with its press at the trailing end and the words in the rest.
@MainActor
func barLines(_ rows: [Row], available: CGFloat, target: AnyObject, action: Selector) -> NSView {
    let insets = NSEdgeInsets(top: 7, left: 14, bottom: 7, right: 7)
    // Reserve a ten-point margin on each side, even on a narrow display.
    let width = min(BAR_LINE, available - insets.left - insets.right - 20)
    let lines = rows.map { (row: Row) -> NSView in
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
        words.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        words.setContentHuggingPriority(.defaultLow, for: .horizontal)
        words.setAccessibilityLabel(row.words)
        let press = BarPress(row, target, action)
        press.setContentCompressionResistancePriority(.required, for: .horizontal)
        press.setContentHuggingPriority(.required, for: .horizontal)
        let line = NSStackView(views: [dot, words, press])
        line.distribution = .fill
        line.spacing = 10
        line.widthAnchor.constraint(equalToConstant: width).isActive = true
        return line
    }
    let stack = NSStackView(views: lines)
    stack.orientation = .vertical
    stack.alignment = .width
    stack.spacing = 6
    stack.edgeInsets = insets
    stack.wantsLayer = true
    stack.layer?.backgroundColor = PAPER.cgColor
    stack.layer?.cornerRadius = 14
    stack.layer?.borderWidth = 1
    stack.layer?.borderColor = INK.withAlphaComponent(0.18).cgColor
    return stack
}

/// Where the bar stands: in the middle of the top of the screen, just under what macOS keeps there.
func barFrame(_ size: NSSize, on area: NSRect) -> NSRect {
    NSRect(x: area.midX - size.width / 2, y: area.maxY - size.height - 10, width: size.width, height: size.height)
}

/// A window of the bar, over every app and space, kept out of screen recordings and shares while the person keeps Tend out of them.
@MainActor
func barPanel(_ frame: NSRect, _ view: NSView, keptOut: Bool) -> NSPanel {
    let made = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    made.level = .statusBar
    made.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
    made.isOpaque = false
    made.backgroundColor = .clear
    made.hidesOnDeactivate = false
    made.contentView = view
    made.setFrame(frame, display: true)
    keepOut([made], keptOut)
    return made
}

/// Keeps these windows out of screen recordings and shares, or lets them show there.
@MainActor
func keepOut(_ windows: [NSWindow], _ out: Bool) {
    for window in windows { window.sharingType = out ? .none : .readOnly }
}

/// The Tendy that has this Mac, as one screen shows it: it flies to what it acts on, jabs at it or types, and breathes in between.
/// Each screen has one and all are told the same, so it flies from one screen into the next.
@MainActor
final class Actor {
    let stage: NSPanel
    private let place = CALayer()
    private let body = CALayer()
    private let pulse = CALayer()
    private var isMirrored = false
    private var still: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }

    /// With no drawings of that face there is nothing to show, and the panel goes.
    init?(_ face: String, on stage: NSPanel, accent: NSColor) {
        let faces = Bundle.main.bundleURL.appendingPathComponent("Contents/Resources/faces")
        guard let sheet = NSImage(contentsOf: faces.appendingPathComponent("\(face).webp"))?.cgImage(forProposedRect: nil, context: nil, hints: nil),
              let root = stage.contentView?.layer else {
            stage.orderOut(nil)
            return nil
        }
        self.stage = stage
        body.contents = sheet
        body.contentsRect = Sheet.cell(Sheet.standing)
        // It stands on its feet, so a squash and a lean keep them planted.
        body.anchorPoint = CGPoint(x: 0.5, y: 0.09)
        body.bounds.size = Stance.size
        pulse.bounds.size = CGSize(width: 40, height: 40)
        pulse.cornerRadius = 20
        pulse.borderWidth = 3
        pulse.borderColor = accent.cgColor
        pulse.opacity = 0
        place.addSublayer(body)
        root.addSublayer(pulse)
        root.addSublayer(place)
        live()
    }

    func appear(at spot: CGPoint) { stand(by: spot, over: 0) }

    /// Stands where the overlay draws it, in its place.
    func appear(standing feet: CGPoint) { take(Stance(standing: feet), over: 0) }

    /// Goes back to where the overlay draws it, and says how long that takes.
    func back(to feet: CGPoint) -> Double { take(Stance(standing: feet), over: GOES_BACK) }

    func follow(_ spot: CGPoint) { stand(by: spot, over: 0) }

    func go(to spot: CGPoint) { stand(by: spot, over: GLIDE) }

    func click(at spot: CGPoint?) {
        let arrives = spot.map { stand(by: $0, over: GLIDE) } ?? 0
        guard !still else { return ring(at: spot, after: 0) }
        play([(Sheet.reaching, arrives), (Sheet.pointing, 0.04), (Sheet.pressing, 0.11), (Sheet.settling, 0.09), (Sheet.standing, 0.05)])
        let toward: CGFloat = isMirrored ? 1 : -1
        let whole = arrives + 0.34
        let at = { (seconds: Double) in NSNumber(value: (arrives + seconds) / whole) }
        let lunge = CAKeyframeAnimation(keyPath: "position")
        lunge.values = [CGPoint.zero, CGPoint(x: -4 * toward, y: -3), CGPoint(x: Stance.short * toward, y: Stance.short), CGPoint(x: Stance.short * toward, y: Stance.short), CGPoint(x: -2 * toward, y: 0), .zero].map { NSValue(point: $0) }
        lunge.keyTimes = [0, at(0), at(0.05), at(0.13), at(0.22), 1]
        let squash = CAKeyframeAnimation(keyPath: "transform.scale.y")
        squash.values = [1, 0.94, 1.1, 0.84, 1.07, 1]
        squash.keyTimes = [0, at(0), at(0.05), at(0.11), at(0.22), 1]
        let widen = CAKeyframeAnimation(keyPath: "transform.scale.x")
        widen.values = [1, 1.04, 0.94, 1.12, 0.97, 1]
        widen.keyTimes = squash.keyTimes
        for (key, move) in [("lunge", lunge), ("squash", squash), ("widen", widen)] {
            move.duration = whole
            move.isAdditive = key == "lunge"
            body.add(move, forKey: key)
        }
        ring(at: spot, after: arrives + 0.05)
    }

    func type(at spot: CGPoint?) {
        let arrives = spot.map { stand(by: $0, over: GLIDE) } ?? 0
        guard !still else { return }
        let beat = 0.045
        let beats = Int(TYPES_FOR / beat)
        play([(Sheet.reaching, arrives)] + (0..<beats).map { (Sheet.typing[$0 % Sheet.typing.count], beat) })
        let bob = CAKeyframeAnimation(keyPath: "transform.scale.y")
        bob.values = [1, 0.955, 1]
        bob.duration = beat * 2
        bob.repeatDuration = TYPES_FOR
        bob.beginTime = CACurrentMediaTime() + arrives
        body.add(bob, forKey: "squash")
        let sway = CAKeyframeAnimation(keyPath: "transform.rotation.z")
        sway.values = [0, 0.035, 0, -0.035, 0]
        sway.duration = beat * 4
        sway.repeatDuration = TYPES_FOR
        sway.beginTime = CACurrentMediaTime() + arrives
        body.add(sway, forKey: "lean")
    }

    func leave() {
        place.removeFromSuperlayer()
        pulse.removeFromSuperlayer()
        stage.orderOut(nil)
    }

    /// Goes to stand by the spot, and says how long that takes.
    @discardableResult
    private func stand(by spot: CGPoint, over seconds: Double) -> Double {
        let screen = NSScreen.screens.first { $0.frame.contains(spot) }?.frame ?? NSScreen.screens.first?.frame ?? stage.frame
        return take(Stance(by: spot, in: screen), over: seconds)
    }

    @discardableResult
    private func take(_ stance: Stance, over seconds: Double) -> Double {
        let to = inside(stage.frame, CGPoint(x: stance.feet.x, y: stance.feet.y + Stance.size.height * 0.09))
        let from = place.presentation()?.position ?? place.position
        isMirrored = stance.mirrored
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        place.position = to
        place.transform = CATransform3DMakeScale(stance.mirrored ? -1 : 1, 1, 1)
        CATransaction.commit()
        place.removeAnimation(forKey: "glide")
        let far = hypot(to.x - from.x, to.y - from.y)
        guard seconds > 0, !still, far > 4 else { return 0 }
        let glide = CABasicAnimation(keyPath: "position")
        glide.fromValue = NSValue(point: from)
        glide.duration = seconds
        glide.timingFunction = CAMediaTimingFunction(controlPoints: 0.23, 1, 0.32, 1)
        place.add(glide, forKey: "glide")
        // It leans the way it flies, then swings upright.
        let lean = CAKeyframeAnimation(keyPath: "transform.rotation.z")
        let tilt = min(far / 500, 1) * 0.42 * (to.x > from.x ? -1 : 1) * (isMirrored ? -1 : 1)
        lean.values = [tilt, tilt * 0.7, -tilt * 0.25, 0]
        lean.keyTimes = [0, 0.35, 0.7, 1]
        lean.duration = seconds + 0.14
        body.add(lean, forKey: "lean")
        return seconds
    }

    private func play(_ frames: [(cell: Int, seconds: Double)]) {
        let whole = frames.reduce(0) { $0 + $1.seconds }
        var starts: [NSNumber] = []
        var at = 0.0
        for frame in frames {
            starts.append(NSNumber(value: at / whole))
            at += frame.seconds
        }
        let cells = CAKeyframeAnimation(keyPath: "contentsRect")
        cells.values = frames.map { NSValue(rect: Sheet.cell($0.cell)) }
        cells.keyTimes = starts + [1]
        cells.calculationMode = .discrete
        cells.duration = whole
        body.add(cells, forKey: "act")
    }

    /// Breathing, and a blink now and then, under whatever else it does.
    private func live() {
        guard !still else { return }
        let breath = CABasicAnimation(keyPath: "transform.scale.y")
        breath.fromValue = 0
        breath.toValue = 0.035
        breath.isAdditive = true
        breath.duration = 0.7
        breath.autoreverses = true
        breath.repeatCount = .infinity
        breath.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
        place.add(breath, forKey: "breath")
        let blink = CAKeyframeAnimation(keyPath: "contentsRect")
        blink.values = [Sheet.standing, Sheet.blinking, Sheet.standing].map { NSValue(rect: Sheet.cell($0)) }
        blink.keyTimes = [0, 0.93, 0.98, 1]
        blink.calculationMode = .discrete
        blink.duration = 2.4
        blink.repeatCount = .infinity
        body.add(blink, forKey: "blink")
    }

    private func ring(at spot: CGPoint?, after seconds: Double) {
        guard let spot else { return }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        pulse.position = inside(stage.frame, spot)
        CATransaction.commit()
        let fade = CABasicAnimation(keyPath: "opacity")
        fade.fromValue = 1
        fade.toValue = 0
        let grow = CABasicAnimation(keyPath: "transform.scale")
        grow.fromValue = still ? 1 : 0.25
        grow.toValue = 1
        let press = CAAnimationGroup()
        press.animations = [fade, grow]
        press.duration = 0.3
        press.beginTime = CACurrentMediaTime() + seconds
        press.timingFunction = CAMediaTimingFunction(name: .easeOut)
        pulse.add(press, forKey: "press")
    }
}
