import AppKit
import Foundation
import CoreGraphics
import ApplicationServices

// Run with this, the tests' program only waits for its input to close.
let WAIT = "wait"

@main
enum Tests {
    @MainActor
    static func refusedLater(_ words: String, _ attempt: () async throws -> Void) async throws {
        do {
            try await attempt()
        } catch let failure as Failure {
            return worded(failure, words)
        }
        preconditionFailure("Expected a refusal about \(words).")
    }

    static func refused(_ words: String, _ attempt: () throws -> Void) throws {
        do {
            try attempt()
            preconditionFailure("Expected a refusal about \(words).")
        } catch let failure as Failure {
            worded(failure, words)
        }
    }

    static func worded(_ failure: Failure, _ words: String) {
        precondition(failure.reason.contains(words), failure.reason)
        if failure.reason.contains("Accessibility") {
            precondition(!failure.reason.contains("Look again with computer.screen"), failure.reason)
        }
        if ["keyboard focus", "foreground window", "moved or resized", "display bounds"].contains(words) {
            precondition(failure.reason.contains("Look again with computer.screen"), failure.reason)
        }
    }

    static func leaf(_ words: String?, _ children: [Readable]) -> Readable {
        Readable(secure: false, words: words, children: { children })
    }

    static func glance() throws {
        let side = FINGERPRINT_SIDE * 2
        let split = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0,
                              space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        split.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
        split.fill(CGRect(x: 0, y: 0, width: side / 2, height: side))
        split.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
        split.fill(CGRect(x: side / 2, y: 0, width: side / 2, height: side))
        let grey = try greys(split.makeImage()!)
        precondition(grey.count == FINGERPRINT_SIDE * FINGERPRINT_SIDE)
        let half = FINGERPRINT_SIDE / 2
        for row in 0..<FINGERPRINT_SIDE {
            for column in 0..<FINGERPRINT_SIDE where column < half - 1 || column > half {
                let value = grey[row * FINGERPRINT_SIDE + column]
                precondition(column < half ? value < 16 : value > 239, "column \(column) grey \(value)")
            }
        }
        precondition(grey.filter { $0 < 128 }.count == grey.count / 2)

        let secret = Readable(secure: true, words: "hunter2", children: { [leaf("inside the secret", [])] })
        precondition(readText(leaf(nil, [leaf(" title ", []), secret, leaf("body", [])])) == "title\nbody")
        precondition(readText(leaf("same", [leaf("same", []), leaf("same", []), leaf("other", []), leaf("same", [])])) == "same\nother\nsame")
        precondition(readText(leaf("", [leaf("   ", []), leaf(nil, [])])) == "")

        let line = String(repeating: "x", count: 1000)
        let long = readText(leaf(nil, (0..<10).map { leaf("\($0)\(line)", []) }))
        precondition(long.count == TEXT_CAP && long.hasPrefix("0x") && !long.contains("5x"))

        var chain = leaf("depth \(TEXT_DEPTH + 1)", [])
        for depth in stride(from: TEXT_DEPTH, through: 0, by: -1) { chain = leaf("depth \(depth)", [chain]) }
        let deep = readText(chain)
        precondition(deep.hasSuffix("depth \(TEXT_DEPTH)") && !deep.contains("depth \(TEXT_DEPTH + 1)"))

        let wide = readText(leaf(nil, (0..<(TEXT_NODES * 2)).map { leaf("n\($0)", []) }))
        precondition(wide.contains("n\(TEXT_NODES - 2)") && !wide.contains("n\(TEXT_NODES - 1)"))

        let request = try Request(Data(#"{"action":"glance","exclude":["com.example.one","com.example.two"]}"#.utf8))
        let excluded = try request.excluded()
        precondition(request.action == .glance && excluded == ["com.example.one", "com.example.two"])
        precondition(leavesOut(excluded, bundle: "com.example.two", name: "Two", apps: ["Two.app"]))
        precondition(leavesOut(["1Password"], bundle: "com.1password.1password", name: "1Password", apps: []), "An app is left out by its name too")
        for typed in ["Messages", "messages", "Messages.app", "MESSAGES.APP", "com.apple.MobileSMS", "com.apple.mobilesms"] {
            precondition(leavesOut([typed], bundle: "com.apple.MobileSMS", name: "Messages", apps: ["Messages.app"]), "\(typed) leaves Messages out")
        }
        for typed in ["Message", "Messages Helper", "com.apple", ".app", "app"] {
            precondition(!leavesOut([typed], bundle: "com.apple.MobileSMS", name: "Messages", apps: ["Messages.app"]), "\(typed) leaves nothing out")
        }
        precondition(leavesOut(["COM.example.app"], bundle: "com.example.App", name: "Example", apps: ["Example.app"]), "A bundle id that ends in .app is still matched")
        for typed in ["iTerm", "iTerm.app", "iTerm2"] {
            precondition(leavesOut([typed], bundle: "com.googlecode.iterm2", name: "iTerm2", apps: ["iTerm.app"]), "\(typed) leaves iTerm2 out by its running name or its file's")
        }
        for (typed, name) in [("WhatsApp", "\u{200E}WhatsApp"), ("\u{200E}WhatsApp", "WhatsApp")] {
            precondition(leavesOut([typed], bundle: "net.whatsapp.WhatsApp", name: name, apps: []), "A mark nobody sees keeps no app in")
        }
        precondition(!leavesOut(["1Password"], bundle: "com.apple.Terminal", name: "Terminal", apps: ["Terminal.app"]) && !leavesOut([], bundle: "", name: "", apps: []))
        let disk = FileManager.default
        let folder = disk.temporaryDirectory.appendingPathComponent("tend-computer-tests-\(getpid())")
        defer { try? disk.removeItem(at: folder) }
        let steam = folder.appendingPathComponent("Steam.app")
        let nested = steam.appendingPathComponent("Contents/Frameworks/Steam Helper.app")
        try madeUpApp(steam, holding: nested, info: ["CFBundleIdentifier": "com.example.steam"])
        let around = enclosingApps(nested, running: { _ in [] })
        for typed in ["Steam", "steam.app", "com.example.steam", "Steam Helper", "com.example.steam.helper"] {
            precondition(leavesOut([typed], bundle: "com.example.steam.helper", name: "Steam Helper", apps: around), "\(typed) leaves Steam's helper out")
        }
        for typed in ["Stea", "Contents", "Frameworks", "com.example"] {
            precondition(!leavesOut([typed], bundle: "com.example.steam.helper", name: "Steam Helper", apps: around), "\(typed) keeps Steam's helper in")
        }
        precondition(!leavesOut(["Steam Helper"], bundle: "com.example.steam", name: "Steam", apps: enclosingApps(steam, running: { _ in [] })), "A helper left out keeps its app in")
        try insideAnExcludedApp(folder)
        precondition(newlyOpened([7, 9], since: [7]) && !newlyOpened([7], since: [7, 9]) && !newlyOpened([pid_t](), since: []))
        precondition((try? Request(Data(#"{"action":"glance"}"#.utf8)).excluded()) == nil)
        precondition((try? Request(Data(#"{"action":"glance","exclude":"com.example.one"}"#.utf8)).excluded()) == nil)
        precondition((try? request.events(on: View(display: 1, bounds: .zero, application: 1, window: 1, windowBounds: nil))) == nil)
    }

    static func madeUpApp(_ app: URL, holding folder: URL, info: [String: String]) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0)
            .write(to: app.appendingPathComponent("Contents/Info.plist"))
    }

    static func insideAnExcludedApp(_ folder: URL) throws {
        let disk = FileManager.default
        let app = folder.appendingPathComponent("Vault.app")
        let programs = app.appendingPathComponent("Contents/MacOS")
        try madeUpApp(app, holding: programs, info: ["CFBundleIdentifier": "com.example.vault", "CFBundleName": "Vault Pro", "CFBundleDisplayName": "My Vault"])
        let helper = programs.appendingPathComponent("vault-helper")
        try disk.copyItem(at: executable(getpid()), to: helper)
        let process = Process()
        let input = Pipe()
        process.executableURL = helper
        process.arguments = [WAIT]
        process.standardInput = input
        try process.run()
        defer {
            try? input.fileHandleForWriting.close()
            process.waitUntilExit()
        }
        precondition(NSRunningApplication(processIdentifier: process.processIdentifier) == nil, "macOS lists the bare helper as a running app")
        let around = apps(process.processIdentifier)
        for typed in ["Vault", "com.example.vault", "Vault Pro", "My Vault"] {
            precondition(leavesOut([typed], bundle: "", name: "", apps: around), "\(typed) leaves out a process macOS does not list")
        }
        precondition(!leavesOut(["vault-helper", "Contents", "Other"], bundle: "", name: "", apps: around), "Only the apps around a process are matched")
        let named = enclosingApps(helper, running: { $0 == "com.example.vault" ? ["Tresor"] : [] })
        precondition(leavesOut(["Tresor"], bundle: "", name: "", apps: named), "The name the app around it runs under counts")
        var asked: [String] = []
        _ = enclosingApps(app, running: { asked.append($0); return [] })
        precondition(asked.isEmpty, "A listed app is not looked up again by its bundle id")

        precondition(apps(-1) == nil, "Nothing tells whose process this is")
        precondition(leavesOut(["Vault"], bundle: "", name: "", apps: nil), "A process nobody can place is left out while any app is")
        precondition(!leavesOut([], bundle: "", name: "", apps: nil) && !leavesOut([".app", "\u{200E}"], bundle: "", name: "", apps: nil), "With no app left out nothing is")
        for blank in ["", ".app", ".APP", "\u{200E}.app"] {
            precondition(!leavesOut([blank], bundle: "", name: "", apps: []), "An entry that names nothing matches no app")
        }
    }

    @MainActor
    static func oneLook() async throws {
        var read: [pid_t] = []
        let around: [pid_t: [String]] = [1: ["Notes.app"], 2: ["Vault.app"], 3: ["Vault.app"]]
        let look = Look(leavingOut: ["Vault"], apps: { pid in
            read.append(pid)
            return around[pid]
        })
        let notes = App(pid: 1, bundle: "com.example.notes", name: "Notes")
        let vault = App(pid: 2, bundle: "com.example.helper", name: "Helper")
        let before = [notes, vault].filter(look.hides).map(\.pid)
        let after = [notes, vault, App(pid: 3, bundle: "com.example.helper", name: "Helper")].filter(look.hides).map(\.pid)
        precondition(before == [2] && after == [2, 3] && newlyOpened(after, since: before), "An excluded app that opens during a look is still seen")
        precondition(read == [1, 2, 3], "Each app is read once for each look, not \(read)")
        precondition(look.hides(App(pid: 1, bundle: "com.example.notes", name: "Vault")), "What macOS calls an app now still counts")

        var pictures = 0
        let picture = { (front: App, opened: Bool) async throws -> Int? in
            try await look.picture(behind: front, after: { front }) {
                pictures += 1
                return opened ? nil : 1
            }
        }
        let behind = try await picture(vault, false)
        precondition(behind == nil && pictures == 0, "No picture is taken while an excluded app is in front")
        let unknown = try await picture(App(pid: 9, bundle: "", name: ""), false)
        precondition(unknown == nil && pictures == 0, "No picture is taken while nobody can tell what is in front")
        let shown = try await picture(notes, false)
        precondition(shown == 1 && pictures == 1)
        let dropped = try await picture(notes, true)
        precondition(dropped == nil && pictures == 2, "A picture an excluded app opened during is dropped")

        pictures = 0
        let shot = { (front: App, opened: Bool) async throws -> Int in
            try await look.shot(behind: front, after: { front }) {
                pictures += 1
                return opened ? nil : 1
            }
        }
        for front in [vault, App(pid: 9, bundle: "", name: "")] {
            try await refusedLater("is in front") { _ = try await shot(front, false) }
        }
        precondition(pictures == 0, "No shot is taken while an excluded app, or one nobody can place, is in front")
        try await refusedLater("opened or came to the front while") { _ = try await shot(notes, true) }
        let clear = try await shot(notes, false)
        precondition(clear == 1 && pictures == 2)
        let tend = App(pid: 4, bundle: TEND_BUNDLE, name: "Tend")
        let besideTend = try await Look(leavingOut: ["Vault", TEND_BUNDLE], apps: { _ in ["Tend.app"] }).shot(behind: tend, after: { tend }) { 1 }
        precondition(besideTend == 1, "Home still looks while Tend itself is in front")

        for (first, then) in [(notes, vault), (tend, vault), (notes, App(pid: 9, bundle: "", name: ""))] {
            let seen = try await look.picture(behind: first, after: { then }) { 1 }
            precondition(seen == nil, "A picture is dropped when an excluded app came to the front while it was taken")
            try await refusedLater("came to the front") { _ = try await look.shot(behind: first, after: { then }) { 1 } }
        }
    }

    static func listen() throws {
        precondition(sentences("Hey Tendy, what's on my screen? It says build failed. Fix it!") == ["Hey Tendy, what's on my screen?", "It says build failed.", "Fix it!"])
        precondition(sentences("hey tendy what is this") == ["hey tendy what is this"])
        precondition(sentences("  \n ").isEmpty)
        let lines = String(decoding: try heardLines("Open the chat. Stop watching/now \"please\""), as: UTF8.self)
        precondition(lines == #"{"final":true,"kind":"heard","said":"Open the chat."}"# + "\n" + #"{"final":true,"kind":"heard","said":"Stop watching/now \"please\""}"# + "\n", lines)
        let silent = try heardLines(" ")
        precondition(silent.isEmpty)
        try refused("Microphone") { try checkListening(microphone: false, speech: true) }
        try refused("Speech Recognition") { try checkListening(microphone: true, speech: false) }
        try checkListening(microphone: true, speech: true)
        precondition(!Action.listen.holdsLock && !Action.glance.holdsLock && !Action.shot.holdsLock && !Action.allow.holdsLock && Action.screen.holdsLock && Action.click.holdsLock)
        let listening = try Request(Data(#"{"action":"listen"}"#.utf8))
        let unhinted = try listening.hints()
        precondition(listening.action == .listen && unhinted.isEmpty)
        let hinted = try Request(Data(#"{"action":"listen","hints":["hey Tendy","hey Fern"]}"#.utf8)).hints()
        precondition(wakeHints(hinted) == ["Tendy", "hey Tendy", "hey Fern"], "\(hinted)")
        precondition((try? Request(Data(#"{"action":"listen","hints":"hey Fern"}"#.utf8)).hints()) == nil)
        let allowing = try Request(Data(#"{"action":"allow","senses":["hearing","seeing"]}"#.utf8))
        let senses = try allowing.senses()
        precondition(allowing.action == .allow && senses == [.hearing, .seeing])
        precondition((try? Request(Data(#"{"action":"allow"}"#.utf8)).senses()) == nil)
        precondition((try? Request(Data(#"{"action":"allow","senses":["smelling"]}"#.utf8)).senses()) == nil)
        let partial = String(decoding: try hearingLine(" Hey Tendy, what's on "), as: UTF8.self)
        precondition(partial == #"{"final":false,"kind":"heard","said":"Hey Tendy, what's on"}"# + "\n", partial)
        precondition(loudness(0) == 0 && loudness(1) == 1 && loudness(2) == 1)
        precondition(abs(loudness(pow(10, -25.0 / 20)) - 0.5) < 0.0001)
        var meter = Meter(rate: 1000)
        precondition(meter.window == 50)
        let hush = meter.take([Float](repeating: 0, count: 100))
        precondition(hush.ready && hush.levels == [0, 0], "Silent frames still prove the microphone is delivering audio")
        let loud = meter.take([Float](repeating: 0.5, count: 100))
        precondition(!loud.ready && loud.levels.count == 2 && loud.levels[0] > 0 && loud.levels[1] > loud.levels[0], "\(loud)")
        let held = meter.take([Float](repeating: 0.5, count: 50))
        precondition(!held.ready && held.levels.count == 1)
        let fading = meter.take([Float](repeating: 0.0001, count: 50))
        precondition(fading.levels[0] < held.levels[0] && held.levels[0] - fading.levels[0] < loud.levels[0], "release is slower than attack: \(loud) \(held) \(fading)")
        let ear = String(decoding: try earLines((ready: true, levels: [0.25])), as: UTF8.self)
        precondition(ear == #"{"kind":"ready"}"# + "\n" + #"{"kind":"level","level":0.25}"# + "\n", ear)
        let started = String(decoding: try startedLine(), as: UTF8.self)
        precondition(started == #"{"kind":"started"}"# + "\n", started)
        let quiet = try hearingLine("  ")
        precondition(quiet.isEmpty)
        precondition(WAKE_HINTS.contains("Tendy") && WAKE_HINTS.contains("hey Tendy"))
        for action in [Action.glance, .shot, .listen] {
            try refused("Screen Recording") { try action.checkScreen(granted: false, request: { preconditionFailure() }) }
            try action.checkScreen(granted: true, request: { preconditionFailure() })
        }
        try Action.screen.checkScreen(granted: false, request: { true })
        try Action.click.checkScreen(granted: false, request: { true })
        precondition(!usableInput(rate: .infinity, channels: 1))
        precondition(!usableInput(rate: 0, channels: 1))
        precondition(!usableInput(rate: 44100, channels: 0))
        precondition(usableInput(rate: 48000, channels: 2))
        var mic = Microphone(now: 0)
        for second in 1...20 {
            precondition(mic.received(generation: 0, now: Double(second)))
            precondition(mic.poll(now: Double(second)) == .keep)
        }
        precondition(mic.poll(now: 24) == .rebuild)
        precondition(!mic.received(generation: 0, now: 25))
        mic.changed(generation: 0)
        precondition(mic.poll(now: 25) == .keep)
        mic.changed(generation: 1)
        precondition(!mic.received(generation: 1, now: 25))
        precondition(mic.poll(now: 25) == .rebuild)
        for n in 2..<MIC_RESTARTS { precondition(mic.poll(now: Double(n)*4 + 25) == .rebuild) }
        precondition(mic.poll(now: 100) == .stop)
        var switching = Microphone(now: 0)
        for device in 0...MIC_RESTARTS {
            let start = Double(device * 12)
            for second in 1...11 {
                precondition(switching.received(generation: device, now: start + Double(second)))
            }
            switching.changed(generation: device)
            precondition(switching.poll(now: start + 12) == .rebuild)
        }
        var voice = Meter(rate: 1000)
        _ = voice.take(Array(repeating: 0.0002, count: 1500))
        _ = voice.take(Array(repeating: 0.001, count: 150))
        _ = voice.take(Array(repeating: 0, count: 2500))
        precondition(!voice.overlaps(start: 0, end: 1))
        precondition(voice.overlaps(start: 1.3, end: 1.53))
        precondition(voice.overlaps(start: 1.62, end: 1.8))
        precondition(!voice.overlaps(start: 2.5, end: 4))
        var fan = Meter(rate: 1000)
        _ = fan.take(Array(repeating: 0.008, count: 4000))
        precondition(!fan.overlaps(start: 0, end: 4))
        _ = fan.take(Array(repeating: 0, count: 50))
        var soft = Meter(rate: 1000)
        for rms: Float in [0.0011, 0.0009, 0.0012, 0.0013, 0.001, 0.0012] {
            _ = soft.take(Array(repeating: rms, count: 50))
        }
        let fallingNoise = fan.overlaps(start: 3.8, end: 4.05)
        let quietStart = soft.overlaps(start: 0, end: 0.3)
        precondition(!fallingNoise && quietStart, "falling noise: \(fallingNoise), quiet start: \(quietStart)")
        var immediate = Meter(rate: 1000)
        _ = immediate.take(Array(repeating: 0.001, count: 200))
        _ = immediate.take(Array(repeating: 0, count: 500))
        precondition(immediate.overlaps(start: 0, end: 0.2))
        _ = fan.take(Array(repeating: 0.8, count: 50))
        precondition(!fan.overlaps(start: 4, end: 4.1))
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let hidden = String(decoding: try encoder.encode(Hidden()), as: UTF8.self)
        precondition(hidden == #"{"kind":"hidden"}"#, hidden)
        let seenGlance = String(decoding: try encoder.encode(Glance(fingerprint: "AA", app: "Terminal", bundle: "com.apple.Terminal", title: "zsh", text: "")), as: UTF8.self)
        precondition(seenGlance == #"{"app":"Terminal","bundle":"com.apple.Terminal","fingerprint":"AA","kind":"seen","text":"","title":"zsh"}"#, seenGlance)
        let helper = URL(fileURLWithPath: "/opt/tend/tend-computer")
        try fromDaemon(helper: helper, parent: URL(fileURLWithPath: "/opt/tend/tend-daemon"))
        try refused("only runs from the Tend daemon") { try fromDaemon(helper: helper, parent: URL(fileURLWithPath: "/bin/sh")) }
    }

    static func main() async throws {
        if CommandLine.arguments.dropFirst().first == WAIT {
            _ = readLine()
            return
        }
        let helper = URL(fileURLWithPath: CommandLine.arguments[0]).standardizedFileURL
        let daemon = helper.deletingLastPathComponent().appendingPathComponent("tend-daemon")
        let installed = URL(fileURLWithPath: "/Applications/Tend.app/Contents/MacOS/tend-daemon")
        let unseen = Failure("Refused.", missing: .screen).words(daemon: installed, covers: { _, _ in true })
        precondition(unseen.contains("Screen & System Audio Recording, turn on /Applications/Tend.app. If it is already on, remove it"), unseen)
        precondition(!unseen.contains("tend-daemon") && unseen.contains("every try asks macOS afresh"), unseen)
        let unhelpful = Failure("Refused.", missing: .screen).words(daemon: installed, covers: { _, _ in false })
        precondition(unhelpful.contains("Install a signed release") && !unhelpful.contains("turn on"), unhelpful)
        let bare = Failure("Refused.", missing: .accessibility).words(daemon: URL(fileURLWithPath: "/opt/tend/tend-daemon"), covers: Grant.covers)
        precondition(bare.contains("Accessibility, turn on /opt/tend/tend-daemon."), bare)
        precondition(Failure("Refused.").words(daemon: installed, covers: { _, _ in preconditionFailure() }) == "Refused.")
        precondition((try? claim(helper: helper, parent: URL(fileURLWithPath: "/bin/sh"))) == nil)
        precondition((try? claim(helper: helper, parent: URL(fileURLWithPath: "/elsewhere/tend-daemon"))) == nil)
        let lock = try claim(helper: helper, parent: daemon)
        precondition((try? claim(helper: helper, parent: daemon)) == nil)
        try lock.close()
        try claim(helper: helper, parent: daemon).close()
        let view = View(display: 1, bounds: CGRect(x: 0, y: 0, width: 2560, height: 1600), application: 7, window: 10, windowBounds: CGRect(x: 0, y: 0, width: 500, height: 300))
        precondition(view.width == 1280 && view.height == 800)
        let portrait = View(display: 2, bounds: CGRect(x: 0, y: 0, width: 1200, height: 1920), application: 8, window: kCGNullWindowID, windowBounds: nil)
        precondition(portrait.width == 800 && portrait.height == 1280)
        func events(_ action: String, _ fields: [String: Any], on screen: View) throws -> [CGEvent] {
            var value = fields
            value["action"] = action
            value["target"] = try view.target
            let input = try JSONSerialization.data(withJSONObject: value)
            return try Request(input).events(on: screen)
        }
        let click: [String: Any] = ["x": 1279, "y": 799, "count": 2, "button": "right"]
        let double = try events("click", click, on: view)
        precondition(double.map(\.type) == [.mouseMoved, .rightMouseDown, .rightMouseUp, .rightMouseDown, .rightMouseUp])
        precondition(double.last!.getIntegerValueField(.mouseEventClickState) == 2)
        precondition(double.last!.location == CGPoint(x: 2559, y: 1599))
        let other = View(display: 1, bounds: view.bounds, application: 9, window: view.window, windowBounds: view.windowBounds)
        let resized = View(display: 1, bounds: view.bounds, application: 7, window: 10, windowBounds: view.bounds)
        let switched = View(display: 1, bounds: view.bounds, application: 7, window: 11, windowBounds: view.windowBounds)
        try refused("frontmost app") { _ = try events("click", click, on: other) }
        try refused("main display") { _ = try events("click", click, on: portrait) }
        let scaled = View(display: 1, bounds: portrait.bounds, application: 7, window: 10, windowBounds: view.windowBounds)
        try refused("display bounds") { _ = try events("key", ["key": "space", "modifiers": ["command"]], on: scaled) }
        let withoutWindow = try JSONSerialization.data(withJSONObject: [
            "action": "key", "key": "space", "modifiers": ["command"], "target": try portrait.target
        ])
        _ = try Request(withoutWindow).events(on: portrait)
        try refused("foreground window") { _ = try events("click", click, on: switched) }
        try refused("moved or resized") { _ = try events("click", click, on: resized) }
        precondition((try? events("move", ["x": 1280, "y": 0], on: view)) == nil)
        let drag = try events("drag", ["x": 0, "y": 0, "toX": 111, "toY": 100], on: view)
        precondition(drag[1].type == .leftMouseDown && drag[2].type == .leftMouseDragged)
        precondition(drag.last!.type == .leftMouseUp && drag.last!.location == CGPoint(x: 223, y: 201))
        var delivered: [CGEvent] = []
        do {
            try deliver(drag, check: {
                if delivered.count == 4 { throw Failure("Interrupted") }
            }, checkFocus: { preconditionFailure() }, post: { delivered.append($0) })
            preconditionFailure("An interrupted drag must stop.")
        } catch is Failure {
            precondition(delivered.count == 5 && delivered.last!.type == .leftMouseUp)
            precondition(delivered.last!.location == delivered[3].location)
        }
        let scroll = try events("scroll", ["x": 1, "y": 2, "direction": "down", "pixels": 80], on: view)
        precondition(scroll.last!.type == .scrollWheel && scroll.last!.getIntegerValueField(.scrollWheelEventPointDeltaAxis1) < 0)
        let keys = try events("key", ["key": "a", "modifiers": ["command", "shift"]], on: view)
        precondition(keys.map(\.type) == [.keyDown, .keyUp])
        precondition(keys[0].flags.contains([.maskCommand, .maskShift]) && keys[0].getIntegerValueField(.keyboardEventKeycode) == 0)
        let shortcut = try events("key", ["key": "space", "modifiers": ["command"]], on: view)
        var opened: [CGEventType] = []
        try deliver(shortcut, check: {}, checkFocus: {
            try view.checkKeyboardFocus({ .app(opened.isEmpty ? view.application : other.application) }, pause: { preconditionFailure() })
        }, post: { opened.append($0.type) })
        precondition(opened == [.keyDown, .keyUp])
        try refused("keyboard focus") {
            try deliver(shortcut, check: {}, checkFocus: {
                try view.checkKeyboardFocus({ .app(other.application) }, pause: { preconditionFailure() })
            }, post: { _ in preconditionFailure() })
        }

        for finalFocus in [KeyboardFocus.app(other.application), .failed(.application, .cannotComplete)] {
            var enumerated = false
            var posted: [CGEventType] = []
            let reason = finalFocus.isTransient ? "Accessibility" : "keyboard focus"
            try refused(reason) {
                try deliver(shortcut, check: {}, checkFocus: {
                    try view.checkPress(focus: { enumerated ? finalFocus : .app(view.application) }, current: {
                        enumerated = true
                        return view
                    }, pause: { preconditionFailure() })
                }, post: { posted.append($0.type) })
            }
            precondition(enumerated && posted.isEmpty)
        }

        try refused("post input") { try Action.key.checkAccess(canPost: false, trusted: { preconditionFailure() }) }
        for action in [Action.type, .key] {
            try refused("Accessibility") { try action.checkAccess(canPost: true, trusted: { false }) }
        }
        try Action.click.checkAccess(canPost: true, trusted: { preconditionFailure() })
        try Action.key.checkAccess(canPost: true, trusted: { true })

        var pauses = 0
        var recovered: [CGEventType] = []
        try deliver(shortcut, check: {}, checkFocus: {
            try view.checkKeyboardFocus({
                pauses == 0 ? .failed(.application, .cannotComplete) : .app(view.application)
            }, pause: { pauses += 1 })
        }, post: { recovered.append($0.type) })
        precondition(pauses == 1 && recovered == [.keyDown, .keyUp])
        pauses = 0
        try refused("keyboard focus") {
            try deliver(shortcut, check: {}, checkFocus: {
                try view.checkKeyboardFocus({
                    pauses == 0 ? .failed(.application, .noValue) : .app(other.application)
                }, pause: { pauses += 1 })
            }, post: { _ in preconditionFailure() })
        }
        precondition(pauses == 1)
        pauses = 0
        try refused("AXUIElementGetPid") {
            try view.checkKeyboardFocus({ .failed(.pid, .cannotComplete) }, pause: { pauses += 1 })
        }
        precondition(pauses == 2)
        try refused("AXError -25211") {
            try view.checkKeyboardFocus({ .failed(.application, .apiDisabled) }, pause: { preconditionFailure() })
        }
        try refused("AXUIElementCopyAttributeValue") {
            try view.checkKeyboardFocus({ .failed(.application, .attributeUnsupported) }, pause: { preconditionFailure() })
        }
        try refused("invalid") {
            try view.checkKeyboardFocus({ .invalid(.application) }, pause: { preconditionFailure() })
        }

        try refused("AXUIElementGetPid") {
            try view.checkKeyboardFocus({ .invalid(.pid) }, pause: { preconditionFailure() })
        }

        var cancelled: [CGEventType] = []
        do {
            try deliver(keys, check: {
                if !cancelled.isEmpty { throw Failure("Interrupted") }
            }, checkFocus: {}, post: { cancelled.append($0.type) })
            preconditionFailure("The key press must report the interruption.")
        } catch is Failure {
            precondition(cancelled == [.keyDown, .keyUp])
        }
        let text = "This is a long line🌱 and café\n👨‍👩‍👧‍👦"
        let typed = try events("type", ["text": text], on: view)
        var sent: [CGEventType] = []
        do {
            try deliver(typed, check: {}, checkFocus: {
                try view.checkKeyboardFocus({ .app(sent.count < 2 ? view.application : other.application) }, pause: { preconditionFailure() })
            }, post: { sent.append($0.type) })
            preconditionFailure("Typing must stop when the front application changes.")
        } catch is Failure {
            precondition(sent == [.keyDown, .keyUp])
        }
        let chunks = typed.filter { $0.type == .keyDown }.map { event in
            var units = [UniChar](repeating: 0, count: 20)
            var length = 0
            event.keyboardGetUnicodeString(maxStringLength: units.count, actualStringLength: &length, unicodeString: &units)
            return String(decoding: units.prefix(length), as: UTF16.self)
        }
        precondition(chunks.joined() == text && typed.count == chunks.count * 2)
        let context = CGContext(data: nil, width: view.width, height: view.height, bitsPerComponent: 8, bytesPerRow: 0,
                                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        let image = try Snapshot(view, context.makeImage()!)
        precondition(image.image.hasPrefix("/9j/") && image.width == 1280 && image.height == 800)
        let shot = try jpeg(context.makeImage()!)
        precondition(shot.prefix(3) == Data([0xFF, 0xD8, 0xFF]) && shot.count <= JPEG_LIMIT)
        let shooting = try Request(Data(#"{"action":"shot","exclude":["com.example.one"]}"#.utf8))
        let shotExcluded = try shooting.excluded()
        precondition(shooting.action == .shot && shotExcluded == ["com.example.one"])
        precondition((try? shooting.events(on: view)) == nil)
        try glance()
        try await oneLook()
        try listen()
        print("Computer use passed with synthetic pixels and unposted events.")
    }
}
