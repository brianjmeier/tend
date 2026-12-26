import AppKit
import Carbon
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

        let request = try Request(Data(#"{"action":"glance","exclude":["com.example.one","com.example.two"],"allowed":[{"bundle":"com.example.notes","team":"HARBOUR"}]}"#.utf8))
        let allowed = try request.allowed()
        precondition(allowed == [Signed(bundle: "com.example.notes", team: "HARBOUR")])
        precondition((try? Request(Data(#"{"action":"glance","exclude":[]}"#.utf8)).allowed()) == nil, "Without a list nothing is assumed")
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
        precondition((try? Request(Data(#"{"action":"glance"}"#.utf8)).excluded()) == nil)
        precondition((try? Request(Data(#"{"action":"glance","exclude":"com.example.one"}"#.utf8)).excluded()) == nil)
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
        let notes = Signed(bundle: "com.example.notes", team: "HARBOUR"), mail = Signed(bundle: "com.example.mail", team: "HARBOUR")
        func who(_ app: Signed, tend: Bool = false, left: Bool = false, service: Bool = false) -> Identity {
            Identity(Maker(bundle: app.bundle, team: app.team, developer: "Harbour Ltd", store: false), name: app.bundle, tend: tend, left: left, service: service)
        }
        var read: [pid_t] = []
        var over: [pid_t: Over] = [:]
        var around: [pid_t: Identity] = [1: who(notes), 2: who(mail), 3: who(notes, left: true), 4: who(notes, tend: true), 5: who(notes, service: true),
                                         6: who(Signed(bundle: notes.bundle, team: "OTHERS")), 7: who(Signed(bundle: notes.bundle, team: ""))]
        func look(_ allowed: Set<Signed>) -> Look {
            Look(allowing: allowed, who: { read.append($0); return around[$0] ?? who(Signed(bundle: "", team: "")) }, over: { over[$0] ?? .none })
        }
        let one = look([notes])
        precondition((1...8).filter { one.shows($0) } == [1], "Only the app that was allowed, by whoever signed it, and never one that is left out, Tend itself or macOS's own panels")
        precondition(one.shows(1) && read == Array(1...8), "Who made an app is read once for each look, not \(read)")
        precondition(!look([Signed(bundle: "", team: "")]).shows(8) && !look([]).shows(1), "An app nobody signed is never shown")
        for state in [Over.up, .unsure] {
            over[1] = state
            precondition(!look([notes]).shows(1), "Nothing of an app with a file panel up is shown, or when that cannot be told")
        }
        over[1] = nil

        let windows: [(window: Int, pid: pid_t)] = [(10, 1), (11, 2), (12, 9), (13, 1)]
        precondition(one.shown(windows) == [10, 13], "A banner, the Dock and any window of another app are never named")
        var pictures = 0
        func pictured(_ allowed: Set<Signed>, now: [(window: Int, pid: pid_t)]? = nil, meanwhile: () -> Void = {}) async throws -> Picture<Int>? {
            try await look(allowed).picture(of: windows, again: { (look(allowed), now ?? windows) }) { named in
                pictures += 1
                meanwhile()
                return named.count
            }
        }
        let taken = try await pictured([notes, mail])
        precondition(taken?.image == 3 && taken?.of == [notes, mail])
        let none = try await pictured([])
        precondition(none == nil && pictures == 1, "No picture is taken when no window may be in it")
        let panel = try await pictured([notes], meanwhile: { over[1] = .up })
        precondition(panel == nil, "A picture is dropped when a file panel came up while it was taken")
        over[1] = nil
        let replaced = try await pictured([notes], now: [(10, 2), (13, 1)])
        precondition(replaced == nil, "A picture is dropped when a window in it is another app's by now")
        let closed = try await pictured([notes], now: [(13, 1)])
        precondition(closed?.image == 2, "A window that closed meanwhile was the allowed app's own")

        precondition(front(1, one) == .shown && front(2, one) == .named(mail.bundle) && front(3, one) == .hidden && front(4, one) == .hidden && front(5, one) == .hidden)
        over[1] = .up
        precondition(front(1, look([notes])) == .hidden && front(8, one) == .hidden)
        around = [:]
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
        let seenGlance = String(decoding: try encoder.encode(Glance(fingerprint: "AA", app: "Terminal", title: "zsh", text: "", of: [Signed(bundle: "com.apple.Terminal", team: "apple")], pid: 70)), as: UTF8.self)
        precondition(seenGlance == #"{"app":"Terminal","fingerprint":"AA","kind":"seen","of":[{"bundle":"com.apple.Terminal","team":"apple"}],"pid":70,"text":"","title":"zsh"}"#, seenGlance)
        let helper = URL(fileURLWithPath: "/opt/tend/tend-computer")
        try fromDaemon(helper: helper, parent: URL(fileURLWithPath: "/opt/tend/tend-daemon"))
        try refused("only runs from the Tend daemon") { try fromDaemon(helper: helper, parent: URL(fileURLWithPath: "/bin/sh")) }
    }

    static func windows() throws {
        let host = CGRect(x: 0, y: 0, width: 400, height: 300), sheet = CGRect(x: 50, y: 20, width: 200, height: 100)
        let aside = CGRect(x: 390, y: 290, width: 200, height: 100)
        func stops(_ rows: [Pane]) -> Bool { panelStops(rows, over: host, of: 4) }
        let panel = "/System/Library/Panels.xpc/Contents/MacOS/Panels"
        func pane(_ pid: pid_t, _ layer: Int, _ bounds: CGRect?, _ program: String = "/Applications/Notes.app/Contents/MacOS/Notes") -> Pane {
            Pane(number: UInt32(pid), pid: pid, layer: layer, bounds: bounds, program: program)
        }
        let mine = pane(4, 0, host), other = pane(5, 0, aside)
        precondition(stops([pane(9, 0, sheet, panel), mine, other]))
        precondition(!stops([pane(9, 0, aside, panel), other, mine]), "another app's panel at the edge of the window")
        precondition(stops([pane(9, 0, host, panel), other, mine]), "it covers the whole window")
        precondition(stops([pane(9, 8, aside, panel), mine, other]) && stops([pane(9, 0, nil, panel), other, mine]))
        precondition(!stops([mine, pane(9, 0, sheet, panel), other]), "it lies behind the window")
        // As Chrome has it: the panel's window is its own, and Apple's program draws in one that macOS does not list as shown.
        let service = "/System/Library/Frameworks/AppKit.framework/Versions/C/XPCServices/com.apple.appkit.xpc.openAndSavePanelService.xpc/Contents/MacOS/com.apple.appkit.xpc.openAndSavePanelService"
        func shown(_ number: UInt32, _ pid: pid_t, _ bounds: CGRect, _ program: String = "") -> Pane { Pane(number: number, pid: pid, layer: 0, bounds: bounds, program: program) }
        let (page, own) = (shown(1, 4, host), shown(2, 4, sheet))
        precondition(filePanels([page, own], drawnBy: [page, own, shown(3, 9, sheet, service)]) == [2], "the window of the app it draws in")
        precondition(filePanels([page, own], drawnBy: [page, own, shown(3, 9, aside, service)]).isEmpty, "a drawing without a window of the app is one that was closed")
        precondition(filePanels([page, own], drawnBy: [page, own, shown(3, 9, sheet, panel)]).isEmpty)
        // An app is asked what lies at a place first, which can take it a while.
        func around(opens: Bool) -> Around {
            var (now, drawn) = ([page], [Pane]())
            return Around(1, of: 4, asks: { if opens { (now, drawn) = ([own, page], [shown(3, 9, sheet, service)]) } },
                          shown: { now }, frame: { host }, every: { now + drawn }, marks: { [] })
        }
        precondition(around(opens: false).panel == .none && around(opens: true).panel == .up, "a panel that opens meanwhile counts")
        func over(_ marks: [String]?, panels: Set<UInt32> = [], isShown: Bool = true) -> Over { overApp(panels: panels, marks: marks, isShown: isShown) }
        precondition(over(["open-panel"]) == .up && over(["", "save-panel"]) == .up && over([], panels: [2]) == .up)
        precondition(over([]) == .none && over(["", "alert", "my-open-panel-settings"]) == .none, "an ordinary dialog stays usable")
        precondition(over(nil) == .unsure && over([], isShown: false) == .unsure && over(nil, panels: [2]) == .up)
        precondition(drawings([mine, pane(7, 25, host, "/opt/tend/tend-computer"), pane(8, 3, host, "/opt/tend/cua-driver")]) == [7, 8], "only Tend's own drawings let a pointer through")
        precondition(drawings([pane(6, 25, host, "/Applications/Tend.app/Contents/MacOS/tend-window")]).isEmpty, "Tend's window and Home's overlay stop a pointer, so no Tendy presses a card there")
        let (one, two) = (CGRect(x: 0, y: 0, width: 400, height: 300), CGRect(x: 40, y: 40, width: 400, height: 300))
        func told(_ windows: [(CGRect, String?)], at frame: CGRect?, _ title: String?) -> Int? {
            only(windows.indices.map { ($0, windows[$0].0, windows[$0].1) }, at: frame, titled: title)
        }
        precondition(told([(one, "A"), (two, "B")], at: one, nil) == 0 && told([(one, "A"), (two, "B")], at: nil, "A") == nil)
        precondition(told([(one, "A"), (one, "B")], at: one, "B") == 1, "two windows in one place are told apart by their titles")
        precondition(told([(one, "A"), (one, "A")], at: one, "A") == nil && told([(one, "A"), (one, "B")], at: one, nil) == nil && told([(two, "A")], at: one, "A") == nil)
        precondition(isServiceProgram("/System/Library/Frameworks/AppKit.framework/XPCServices/com.apple.appkit.xpc.openAndSavePanelService.xpc/Contents/MacOS/com.apple.appkit.xpc.openAndSavePanelService"))
        precondition(!isServiceProgram("/Applications/Notes.app/Contents/MacOS/Notes"))
        precondition(near(one, one.offsetBy(dx: 1, dy: -1)) && !near(one, two))
        let folder = URL(fileURLWithPath: "/Applications/Tend Beta.app/Contents/MacOS")
        precondition(isTends(program: folder.appendingPathComponent("tend-window"), beside: folder) && !isTends(program: nil, beside: folder) && !isTends(program: URL(fileURLWithPath: "/Applications/Notes.app/Contents/MacOS/Notes"), beside: folder))
        let line = try answerLine(9, Standing(pid: 4, app: Identity(.nobody, name: "Notes", tend: false, left: true, service: false), secure: .left, panel: .unsure, pointer: Pointer(front: true, lands: false, home: true), isTold: false, isThere: false, row: false, field: .same, persons: true, keys: .over, keyboard: .has, cursor: .moved(FieldName(role: "AXTextField", name: "Digit 2", isSecure: true)), holds: "Porto"))
        let read = try JSONSerialization.jsonObject(with: line) as? [String: Any]
        let said = read?["said"] as? [String: Any]
        precondition(read?["ask"] as? Int == 9 && said?["pid"] as? Int == 4 && said?["secure"] as? String == "left" && said?["panel"] as? String == "unsure" && (said?["app"] as? [String: Any])?["left"] as? Bool == true && said?["field"] as? String == "same" && said?["holds"] as? String == "Porto" && said?["keys"] as? String == "over" && said?["row"] as? Bool == false && line.last == 0x0A)
        let pointer: [String: Bool]? = said?["pointer"] as? [String: Bool]
        precondition(pointer == ["front": true, "lands": false, "home": true])
        precondition(said?["isTold"] as? Bool == false && said?["isThere"] as? Bool == false)
        let moved = said?["cursor"] as? [String: Any]
        precondition(moved?["is"] as? String == "moved" && moved?["role"] as? String == "AXTextField" && moved?["name"] as? String == "Digit 2" && moved?["isPassword"] as? Bool == true)
        let looked = try question(#"{"ask":3,"action":"window","window":7,"exclude":[],"field":{"role":"AXTextField","name":"Town","x":10,"y":20.5}}"#).field()
        precondition(looked == Question.Looked(role: "AXTextField", name: "Town", x: 10, y: 20.5))
        let unasked = try question(#"{"ask":3,"action":"window","window":7,"exclude":[]}"#)
        let (field, reads, asks, row) = (try unasked.field(), try unasked.reads(), try unasked.asks(), try unasked.row())
        precondition(field == nil && !reads && !asks && row == nil)
        let twice = try question(#"{"ask":3,"action":"window","window":7,"points":[{"x":10,"y":20}],"asks":true,"row":{"role":"AXRow","name":"Lisbon","x":10,"y":20}}"#)
        let (first, shows) = (try twice.asks(), try twice.row())
        precondition(first && shows == Question.Looked(role: "AXRow", name: "Lisbon", x: 10, y: 20))
        let alsoRead = try question(#"{"ask":3,"action":"window","window":7,"exclude":[],"reads":true}"#).reads()
        precondition(alsoRead)
        precondition(heldText("Porto") == "Porto" && heldText(NSNumber(value: 0.5)) == "0.5" && heldText(nil) == nil && heldText(["Porto"]) == nil)
        let none = try JSONSerialization.jsonObject(with: noAnswerLine(9)) as? [String: Any]
        precondition(none?["ask"] as? Int == 9 && none?["said"] == nil)
        let nameless = try question(#"{"ask":1,"action":"window","exclude":[]}"#)
        precondition((try? nameless.window()) == nil && (try? nameless.pid()) == nil && (try? nameless.app()) == nil)
        let named = try question(#"{"ask":1,"action":"menus","pid":70}"#).pid()
        precondition(named == 70)
    }

    /// Whether what stands at a field's place is still the field a look showed.
    static func asLooked() {
        func field(_ name: String, _ role: String = "AXTextField", secure: Bool = false) -> FieldName { FieldName(role: role, name: name, isSecure: secure) }
        func now(_ there: FieldName?...) -> FieldNow { FieldNow(looked: field("Town"), there: there) }
        precondition(now(field("Town")) == .same && now(field("Row"), field("Town")) == .same)
        precondition(now(field("Street")) == .renamed && now(field("")) == .renamed)
        precondition(now(field("Town", "AXComboBox")) == .changed && now() == .changed)
        precondition(now(field("Town", secure: true)) == .secure && now(field("Street"), field("Password", secure: true)) == .secure)
        precondition(now(field("Town"), field("Password", secure: true)) == .secure, "a password field at the place is looked for first")
        precondition(now(field("Town"), nil) == .unread && now(field("Street"), nil) == .unread && now(nil) == .unread && now(nil, field("Password", secure: true)) == .secure)
        precondition(FieldNow(looked: field(""), there: [field("")]) == .same)
        func read(_ says: [FieldName.Words: String], failing: FieldName.Words? = nil) -> [FieldName?] {
            FieldName.of(field("Town")) { which in
                if which == failing { throw Failure("not read") }
                return says[which]
            }
        }
        precondition(read([.role: "AXTextField", .title: "  ", .description: " Town\n", .placeholder: "Street"]) == [field("Town")])
        precondition(read([.role: "AXTextField", .label: "Town"]) == [field("Town")] && read([.role: "AXTextField"]) == [field("")])
        precondition(read([.role: "AXButton", .title: "Town"]) == [] && read([.role: "AXGroup", .subrole: "AXSecureTextField"]) == [field("", "AXGroup", secure: true)])
        for one in [FieldName.Words.role, .subrole, .title] {
            precondition(read([.role: "AXTextField", .subrole: "", .title: "Town"], failing: one) == [nil], "a failed reading is not an empty one")
        }
        let secure = "AXSecureTextField"
        for one in [FieldName.Words.title, .description, .label, .placeholder] {
            precondition(read([.role: "AXTextField", .subrole: secure], failing: one) == [field("", secure: true)], "its name cannot be read, and it takes a password all the same")
        }
        precondition(read([.role: secure, .title: "Key"], failing: .subrole) == [field("Key", secure, secure: true)], "its role says so by itself")
        precondition(read([.subrole: secure, .title: "Key"], failing: .role) == [field("Key", "", secure: true)], "its subrole says so by itself")
        /// A part by macOS's answers for it, where every other attribute is unsupported.
        func answered(_ role: String, _ answers: [FieldName.Words: AXError], like wanted: FieldName) -> [FieldName?] {
            FieldName.of(wanted) { which in
                if which == .role { return role }
                return try said(answers[which] ?? .attributeUnsupported, nil as String?, for: which)
            }
        }
        // As TextEdit's text answered on a Mac.
        precondition(answered("AXTextArea", [.description: .failure], like: field("", "AXTextArea")) == [field("", "AXTextArea")])
        // As Chrome's fields did.
        precondition(answered("AXTextField", [.subrole: .noValue, .label: .noValue, .placeholder: .noValue], like: field("")) == [field("")])
        for error in [AXError.failure, .cannotComplete, .invalidUIElement, .apiDisabled] {
            precondition(answered("AXTextField", [.subrole: error], like: field("")) == [nil], "what kind it is has to be known")
        }
        for error in [AXError.cannotComplete, .invalidUIElement] {
            precondition(answered("AXTextField", [.title: error], like: field("")) == [nil])
        }
        for which in [FieldName.Words.title, .label, .placeholder] {
            precondition(answered("AXTextField", [which: .failure], like: field("")) == [nil], "only the description is known to answer so")
        }
        for role in ["AXGroup", "AXWindow", "AXButton"] {
            precondition(answered(role, [.subrole: .failure], like: field("")) == [], "\(role) takes no text")
        }
        for role in ["AXTextArea", "AXComboBox", "AXUnknown", ""] {
            precondition(answered(role, [.subrole: .failure], like: field("")) == [nil], "\(role) may take text")
        }

        final class Part {
            let name: String, frame: CGRect?, inside: [Part]
            init(_ name: String, _ frame: CGRect?, _ inside: [Part] = []) { (self.name, self.frame, self.inside) = (name, frame, inside) }
        }
        func box(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) -> CGRect { CGRect(x: x, y: y, width: w, height: h) }
        let window = Part("window", box(0, 0, 400, 300), [
            Part("list", box(0, 200, 400, 100), [Part("row", box(0, 0, 400, 300))]),
            Part("popover", box(380, 290, 200, 100), [Part("Note", box(420, 320, 100, 20))]),
            Part("bare", nil, [Part("flat", .zero, [Part("Town", box(20, 40, 100, 20)), Part("Street", box(20, 80, 100, 20))])]),
        ])
        func search(_ place: CGPoint, most: Int = 100, failing: String? = nil) -> (names: [String], isWhole: Bool) {
            func read(_ part: Part) throws -> Part {
                if part.name == failing { throw Failure("not read") }
                return part
            }
            let (parts, isWhole) = partsAt(place, everywhere: false, from: [window], most: most, children: { (one: Part) in one.inside }, frame: { (one: Part) in try read(one).frame })
            return (parts.map(\.name), isWhole)
        }
        func names(_ place: CGPoint) -> [String] { search(place).names }
        precondition(names(CGPoint(x: 70, y: 50)) == ["window", "Town"], "\(names(CGPoint(x: 70, y: 50)))")
        precondition(names(CGPoint(x: 70, y: 90)) == ["window", "Street"] && names(CGPoint(x: 900, y: 90)) == [])
        precondition(names(CGPoint(x: 450, y: 330)) == ["popover", "Note"], "it hangs over the edge of its window")
        let middle = CGPoint(x: 70, y: 50)
        precondition(search(middle).isWhole && search(middle, most: 100).names == ["window", "Town"])
        precondition(!search(middle, most: 1).isWhole, "a search that ends early is told apart from one that found nothing")
        precondition(!search(middle, failing: "Street").isWhole && !search(middle, failing: "window").isWhole)

        // A list of 100 points in which rows lie further down, over a field of the window itself.
        let list = Part("window", box(0, 0, 400, 300), [
            Part("list", box(0, 0, 400, 100), [Part("rows", box(0, 0, 400, 900), [
                Part("Town", box(20, 40, 100, 20)), Part("Harbour", box(20, 240, 100, 20)), Part("Street", box(20, 640, 100, 20)),
                Part("Village", box(20, 740, 100, 20)), Part("Key", box(20, 740, 100, 20)),
            ])]),
            Part("Country", box(20, 240, 100, 20)),
        ])
        /// The fields of that window, where one part cannot be read or tells no children.
        func fields(most: Int = 100, unread: String? = nil, childless: String? = nil) -> Fields<Part> {
            Fields(windows: [list], most: most, shown: { _ in [] }, children: { (part: Part) in
                if part.name == childless { throw Failure("not read") }
                return part.inside
            }, frame: { (part: Part) in
                if part.name == unread { throw Failure("not read") }
                return part.frame
            }, read: { (one: Part) -> [FieldName?] in one.inside.isEmpty ? [field(one.name, secure: one.name == "Key")] : [] })
        }
        func standing(_ name: String, _ y: CGFloat, everywhere: Bool = true, in all: Fields<Part>? = nil) -> (is: FieldNow, part: Part?) {
            (all ?? fields()).now(field(name), at: CGPoint(x: 70, y: y), everywhere: everywhere)
        }
        func stands(_ name: String, _ y: CGFloat, everywhere: Bool = true, in all: Fields<Part>? = nil) -> FieldNow { standing(name, y, everywhere: everywhere, in: all).is }
        precondition(stands("Town", 50) == .same && stands("Country", 250) == .same)
        precondition(stands("Street", 650) == .same, "it is scrolled out of sight, past the edge of its window")
        precondition(stands("Harbour", 250) == .same, "it is scrolled out of sight, and another field shows at its place")
        precondition(stands("Harbour", 650) == .renamed && stands("Street", 700) == .changed, "place and name count there too")
        precondition(standing("Town", 50).part?.name == "Town" && standing("Street", 650).part?.name == "Street" && standing("Harbour", 650).part == nil, "the field itself comes with it, and nothing else does")
        precondition(stands("Village", 750) == .secure, "a password field at the place of the one looked for counts there too")
        precondition(stands("Street", 650, in: fields(most: 7)) == .unread && stands("Street", 650, in: fields(most: 8)) == .same, "a window that cannot be searched whole is told apart")
        precondition(stands("Street", 650, in: fields(unread: "Harbour")) == .unread, "any part that cannot be read may be the one that counts")
        precondition(stands("Street", 650, in: fields(childless: "rows")) == .unread && stands("Street", 650, in: fields(childless: "list")) == .unread)
        precondition(stands("Village", 750, in: fields(unread: "Harbour")) == .secure, "a password field that was read counts first")
        precondition(stands("Town", 50, in: fields(unread: "Country")) == .unread && stands("Country", 250, in: fields(childless: "list")) == .same, "what lies elsewhere need not be read for one that shows")
        precondition(stands("Street", 650, everywhere: false) == .changed && stands("Harbour", 250, everywhere: false) == .renamed && stands("Town", 50, everywhere: false) == .same)

        // The field a text has begun in, wherever it is now.
        func since(_ looked: String, _ part: Part?, in all: Fields<Part>? = nil) -> FieldNow? { (all ?? fields()).since(field(looked), part!) }
        let rows = list.inside[0].inside[0].inside
        func row(_ name: String) -> Part? { rows.first { $0.name == name } }
        precondition(since("Street", row("Street")) == .same && since("Town", row("Street")) == .renamed, "it may lie anywhere, and its name may count letters")
        precondition(since("Key", row("Key")) == .secure && since("Town", row("Town"), in: fields(unread: "Town")) == nil)
        precondition(since("Town", list.inside[0]) == .changed, "one of another kind")
        precondition(since("Town", Part("Town", nil)) == nil, "one that is there no more")
        // Two texts at once, each in a window of its own, by the numbers of their fields.
        var begun = Begun<Int>()
        let (town, village) = (Question.Looked(role: "AXTextField", name: "Town", x: 1, y: 1), Question.Looked(role: "AXTextField", name: "Village", x: 1, y: 1))
        begun.begins(7, town, in: 1)
        begun.begins(9, village, in: 2)
        func further(_ window: UInt32, _ looked: Question.Looked, since: FieldNow?, now: (is: FieldNow, part: Int?) = (.changed, nil)) -> (is: FieldNow, part: Int?) {
            begun.stands(window, looked, since: { $0 == (window == 7 ? 1 : 2) ? since : .changed }, now: { now })
        }
        precondition(further(7, town, since: .renamed) == (.renamed, 1) && further(9, village, since: .same) == (.same, 2) && further(7, town, since: .same) == (.same, 1), "neither loses its field to the other")
        precondition(further(7, town, since: nil, now: (.same, 5)) == (.same, 5), "drawn anew under the same name")
        precondition(further(7, town, since: nil, now: (.renamed, nil)) == (.changed, nil) && further(7, village, since: .same, now: (.renamed, nil)) == (.changed, nil), "another one in its place")
        begun.begins(7, town, in: nil)
        precondition(further(7, town, since: .same) == (.changed, nil), "none was found when the text began")
        let shows = Fields(windows: [list], most: 100, shown: { _ in [row("Key")!] }, children: { (one: Part) in one.inside }, frame: { (one: Part) in one.frame },
                           read: { (one: Part) -> [FieldName?] in one.inside.isEmpty ? [field(one.name, secure: one.name == "Key")] : [] })
        precondition(since("Town", row("Town"), in: shows) == .secure, "a password field that shows where it is now")
    }

    /// A request can be waiting for an app on a worker while Stop is pressed in the bar.
    static func stoppedWindows() throws {
        var uses = WindowUses()
        uses.show(["one", "two"])
        let asking = try question(#"{"ask":7,"action":"window","tendy":"one","window":9,"raise":true}"#)
        let one = uses[asking.tendy]!, two = uses["two"]!
        var actions: [String] = []
        let took = takesKeyboard(use: one, has: {
            uses.show(["two"])
            return false
        }, gives: { actions.append("focus") }, waits: { actions.append("wait") })
        precondition(!took && actions.isEmpty, "the field answered only after Stop")
        precondition(uses[asking.tendy] == nil, "a queued request for a stopped Tendy has no window to act in")
        uses.show(["one", "two"])
        one.raise({ actions.append("old window") }, front: { actions.append("old app") })
        precondition(actions.isEmpty, "a new turn must not revive the old request")
        two.raise({ actions.append("other window") }, front: { actions.append("other app") })
        precondition(actions == ["other window", "other app"], "another Tendy keeps its own turn")
        let fresh = uses[asking.tendy]!
        fresh.raise({ actions.append("new window"); uses.show(["two"]) }, front: { actions.append("new app") })
        precondition(actions.last == "new window", "a Stop while raising the window must prevent activating its app")
    }

    static func keyboard() throws {
        try stoppedWindows()
        /// A field that has the keyboard after it was asked about so many times since it was given it.
        func takes(after readings: Int?, has: Bool = false) -> (is: Bool, given: Int) {
            var (given, read) = (0, 0)
            let took = takesKeyboard(use: WindowUse(), has: {
                guard given > 0 else { return has }
                read += 1
                return readings.map { read > $0 } ?? false
            }, gives: { given += 1 }, waits: {})
            return (took, given)
        }
        precondition(takes(after: 0) == (true, 1) && takes(after: 5) == (true, 1), "a page can take a moment")
        precondition(takes(after: nil) == (false, 1), "one that never has it does not take it")
        precondition(takes(after: nil, has: true) == (true, 0), "one that has it is left alone")
        /// What comes of it, and how often anything was done to give it the keyboard.
        func focused(_ field: FieldNow = .same, isChrome: Bool = true, isFront: Bool = false, isSecure: Bool = false, isPersons: Bool = false, takes: Bool = true, keeps: Bool = true,
                     again: FieldNow = .same) -> (field: FieldNow, keyboard: Focused.Keyboard, given: Int) {
            var (given, isAsked) = (0, false)
            let one = Focused(field, use: WindowUse(), isChrome: isChrome, isFront: { isFront }, isSecure: { isSecure }, isPersons: { isPersons }, has: { given > 0 && takes && (keeps || !isAsked) }, gives: { given += 1 }, waits: {},
                              again: { isAsked = true; return again })
            return (one.field, one.keyboard, given)
        }
        for isFront in [true, false] { precondition(focused(isFront: isFront) == (.same, .has, 1), "a page of Chrome, wherever its window is") }
        precondition(focused(isChrome: false) == (.same, .front, 0) && focused(isChrome: false, isFront: true) == (.same, .has, 1), "an app that comes to the front for it")
        precondition(focused(.changed) == (.changed, .none, 0) && focused(.secure) == (.secure, .none, 0), "nothing moves for another field")
        precondition(focused(takes: false) == (.same, .none, 1))
        precondition(focused(isSecure: true) == (.same, .none, 0) && focused(isPersons: true) == (.same, .none, 0), "nothing moves once the person types there, or a password anywhere")
        precondition(focused(isChrome: false, isSecure: true) == (.same, .front, 0), "its window comes to the front first")
        precondition(focused(again: .secure) == (.secure, .has, 1) && focused(again: .changed) == (.changed, .has, 1), "a page can change a field once it has the keyboard")
        precondition(focused(keeps: false) == (.same, .none, 1), "a page can take the keyboard on to another field")
        // A date is typed into a part of its field, so what holds the keyboard may lie inside it.
        let around = [3: 2, 2: 1, 1: 0]
        func holds(_ part: Int, _ focused: Int?) -> Bool { isInside(part, focused, same: { (a: Int, b: Int) in a == b }, around: { (one: Int) in around[one] }) }
        precondition(holds(3, 3) && holds(1, 3) && !holds(3, 1) && !holds(4, 3) && !holds(3, nil))
        precondition(!isInside(-1, 0, same: { (a: Int, b: Int) in a == b }, around: { (one: Int) in one + 1 }), "it ends in a page that goes round")
        // Of an app 41 and another one, 50.
        func persons(named: pid_t, front: pid_t, top: pid_t?) -> Bool { mayBeTypedIn(41, named: named, front: front, top: top) }
        precondition(persons(named: 41, front: 41, top: 41) && !persons(named: 50, front: 50, top: 50) && !persons(named: 0, front: 50, top: 50))
        precondition(persons(named: 0, front: 41, top: 41) && persons(named: 0, front: -1, top: nil), "in doubt it may")
        precondition(persons(named: 50, front: 41, top: 41) && persons(named: 50, front: 41, top: 50) && persons(named: 50, front: 50, top: 41), "while the person writes in Home's chat, the app beneath stays theirs")
        precondition(Keys(of: 41, named: 41, front: 41) == .here && Keys(of: 41, named: 41, front: 50) == .here)
        precondition(Keys(of: 41, named: 60, front: 41) == .over && Keys(of: 41, named: 60, front: 50) == .over, "a panel over the app in front has them, whichever app that is")
        precondition(Keys(of: 41, named: 50, front: 50) == .away && Keys(of: 41, named: 50, front: -1) == .away, "the person went to another app, such as to the desktop")
        precondition(Keys(of: 41, named: 0, front: 41) == .unknown && Keys(of: 41, named: 0, front: 50) == .unknown)
        func gives(_ keys: Keys, _ step: Question.Step, persons: Bool = true) -> Bool { !isInTheWay(persons: persons, keys, step) }
        for keys in [Keys.here, .over, .unknown, .away] {
            precondition(!gives(keys, .behind) && gives(keys, .behind, persons: false) && gives(keys, .over, persons: false))
            precondition(gives(keys, .over) == (keys == .here), "whoever may have them is asked first")
            for step in [Question.Step.asked, .raised] { precondition(gives(keys, step) == [.here, .unknown].contains(keys), "\(keys) \(step)") }
        }
        // Where the cursor is before a letter goes in.
        let street = FieldName(role: "AXTextField", name: "Street", isSecure: false)
        precondition(TextCursor(isIn: true, now: street, isSeen: true) == .there && TextCursor(isIn: true, now: street, isSeen: false) == .there)
        precondition(TextCursor(isIn: false, now: street, isSeen: true) == .moved(street))
        precondition(TextCursor(isIn: false, now: street, isSeen: false) == .plain, "a page nobody sees says late where its cursor is")
        precondition(TextCursor(isIn: nil, now: street, isSeen: true) == .plain, "no field to hold it against")
        let password = FieldName(role: "AXTextField", name: "Password", isSecure: true)
        for isIn in [true, false, nil] as [Bool?] {
            for isSeen in [true, false] {
                precondition(TextCursor(isIn: isIn, now: password, isSeen: isSeen) == .moved(password), "a password field, also one inside the row that is typed into")
                precondition(TextCursor(isIn: isIn, now: nil, isSeen: isSeen) == .unread, "what has the cursor cannot be read")
            }
        }
        precondition((try? JSONEncoder().encode(TextCursor.unread)) == Data(#"{"is":"unread"}"#.utf8))
        // What has the cursor, by what its app answers for it.
        func holder(_ role: String?, _ subrole: String?, name: String? = "Street", failing: [FieldName.Words] = []) -> FieldName? {
            FieldName.withCursor { which in
                if failing.contains(which) { throw Failure("no answer") }
                return which == .role ? role : which == .subrole ? subrole : which == .title ? name : nil
            }
        }
        precondition(holder("AXTextField", nil) == street && holder("AXTextField", nil, failing: [.title]) == FieldName(role: "AXTextField", name: "", isSecure: false), "its name is only for the Tendy")
        precondition(holder("AXTextField", "AXSecureTextField", name: "Password") == password && holder("AXSecureTextField", nil, failing: [.subrole])?.isSecure == true && holder(nil, "AXSecureTextField", failing: [.role])?.isSecure == true)
        precondition(holder("AXTextField", nil, failing: [.subrole]) == nil && holder("AXWebArea", nil, failing: [.role]) == nil, "its kind cannot be read")
        for role in [nil, "", "  ", "AXUnknown"] as [String?] {
            precondition(holder(role, nil) == nil, "a missing or unknown role cannot rule out a password")
        }
        var roleReads = 0
        _ = FieldName.withCursor { which in
            guard which == .role else { return nil }
            roleReads += 1
            return "AXTextField"
        }
        precondition(roleReads == 1, "do not mix two readings of the role")
        // A letter shows, and its page takes the cursor on, between the first and the second reading.
        var page = (text: "4", cursor: TextCursor.there)
        func reads<Value>(_ value: Value) -> Value { page = ("48", .moved(password)); return value }
        let typed = Typed(holds: { reads(page.text) }, cursor: { reads(page.cursor) })
        precondition(typed.cursor == .moved(password) || typed.holds == "4", "a text that has changed never comes with a cursor from before")
        func pane(_ number: UInt32, _ x: CGFloat, _ width: CGFloat, layer: Int = 0, _ program: String = "/Applications/Notes.app/Contents/MacOS/Notes") -> Pane {
            Pane(number: number, pid: 1, layer: layer, bounds: CGRect(x: x, y: 0, width: width, height: 300), program: program)
        }
        let target = pane(7, 0, 400)
        precondition(shows(7, in: [target]) && shows(7, in: [pane(1, 0, 390), target]) && shows(7, in: [target, pane(1, 0, 400)]))
        precondition(!shows(7, in: [pane(1, 0, 400), target]) && !shows(7, in: [pane(1, 0, 200), pane(2, 200, 200), target]), "one window or two together cover all of it")
        precondition(!shows(7, in: [pane(1, 0, 400)]), "it is on another space, or minimised")
        precondition(shows(7, in: [pane(1, 0, 400, layer: 25), pane(2, 0, 400, "/opt/tend/cua-driver"), target]), "what lies over everything lets it show")
        // Whether a row still shows at its middle: what the app shows there, with what holds it.
        let row = FieldName(role: "AXRow", name: "Lisbon", isSecure: false)
        typealias Part = (name: FieldName?, frame: CGRect?)
        let whole = CGRect(x: 0, y: 90, width: 400, height: 20)
        func isOpen(_ shown: [Part]) -> Bool { showsRow(row, at: CGPoint(x: 200, y: 100), shown, read: { (one: Part) in [one.name] }, frame: { (one: Part) in one.frame }) }
        let (words, lisbon) = (Part(FieldName(role: "AXStaticText", name: "Lisbon", isSecure: false), whole), Part(row, whole))
        precondition(isOpen([lisbon]) && isOpen([words, lisbon]), "it is there itself, or holds what is")
        let header = Part(FieldName(role: "AXHeading", name: "Cities", isSecure: false), CGRect(x: 0, y: 80, width: 400, height: 40))
        precondition(!isOpen([header]) && !isOpen([words]) && !isOpen([]), "something else lies over it")
        precondition(!isOpen([Part(row, whole.offsetBy(dx: 0, dy: 8))]) && !isOpen([Part(row, nil)]) && !isOpen([Part(nil, whole)]), "it has moved, or cannot be read")
        let copy = URL(fileURLWithPath: "/Users/me/Applications/Notes.app")
        let app = URL(fileURLWithPath: "/Applications/Notes.app")
        precondition(isRunning(app, nil, as: app, "") && isRunning(copy, "com.apple.Notes", as: app, "com.apple.Notes"), "a second copy of an app is that app")
        precondition(!isRunning(copy, "com.apple.Mail", as: app, "com.apple.Notes") && !isRunning(copy, "", as: app, "") && !isRunning(nil, nil, as: app, "com.apple.Notes"))
        let asked = try question(#"{"ask":3,"action":"window","window":7,"gives":"raised","field":{"role":"AXTextField","name":"Town","x":10,"y":20}}"#)
        let plain = try question(#"{"ask":3,"action":"window","window":7}"#)
        let (step, none, isSure) = (try asked.gives(), try plain.gives(), try asked.sure())
        precondition(step == .raised && none == nil && !isSure)
    }

    /// Plays a page that is asked what lies at a place. It answers at once, and says what it found itself only later, in the order it was asked, once it is not busy.
    final class PlayedPage {
        let checks = PageChecks()
        struct Box: Equatable { let name: String, frame: CGRect }
        /// The boxes from the front to the back, and which of them are told as what holds them.
        var boxes: [Box]
        let plain: Set<String>
        private(set) var clock = 0
        private(set) var asks = 0
        private var found: Box?
        private var asked: [(place: CGPoint, due: Int)] = []
        private var free = 0
        private let blocks: () -> Int
        /// Whether it works on something else between two of the questions as well.
        private let isOneByOne: Bool

        init(_ boxes: [Box], plain: Set<String> = [], found: String? = nil, isOneByOne: Bool = false, blocks: @escaping () -> Int) {
            (self.boxes, self.plain, self.isOneByOne, self.blocks) = (boxes, plain, isOneByOne, blocks)
            self.found = boxes.first { $0.name == found }
        }
        /// What the page itself finds there.
        func truth(_ place: CGPoint) -> Box {
            let top = boxes.first { $0.frame.contains(place) }!
            return plain.contains(top.name) ? boxes.last! : top
        }
        func passes(_ ms: Int) {
            clock += ms
            while let next = asked.first, next.due <= clock { found = truth(next.place); asked.removeFirst() }
        }
        func ask(_ place: CGPoint) -> Box {
            asks += 1
            // A page that is busy now looks once it is done with that.
            if free <= clock || isOneByOne { free = max(free, clock) + blocks() }
            asked.append((place, free))
            passes(1)
            if let found, found.frame.contains(place) { return found }
            return boxes.first { !plain.contains($0.name) && $0.frame.contains(place) }!
        }
    }

    /// What lies at a place goes by the page's own word, whatever is answered before it.
    static func pagesWords() {
        typealias Box = PlayedPage.Box
        func box(_ name: String, _ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ height: CGFloat) -> Box { Box(name: name, frame: CGRect(x: x, y: y, width: width, height: height)) }
        let page = box("page", 0, 0, 900, 600), row = box("row", 8, 40, 884, 24), other = box("other", 8, 280, 884, 24)
        let banner = box("banner", 0, 30, 900, 44)
        let place = CGPoint(x: 450, y: 52)
        let corners = [CGPoint(x: 897, y: 597), CGPoint(x: 3, y: 597), CGPoint(x: 897, y: 3), CGPoint(x: 3, y: 3)]
        /// How long a page is busy each time, by numbers that look random and are the same in each run.
        func busy(_ least: Int, _ most: Int, seed: Int) -> () -> Int {
            var state = UInt64(seed * 7919 + 1)
            return { state = state &* 6364136223846793005 &+ 1442695040888963407; return least + Int(state >> 33) % (most - least + 1) }
        }
        func word(_ played: PlayedPage, isWeb: Bool? = true, target: CGPoint? = nil, pid: pid_t = 1) -> Box? {
            let spot = target ?? place
            return pagesWord(at: spot, for: pid, checks: played.checks, others: { (_: Box) in corners },
                             ask: { (at: CGPoint) -> Box? in played.ask(at) }, isWeb: { (_: Box) in isWeb },
                             isPage: { (one: Box) in one == page }, spans: { (one: Box) in one.frame.contains(spot) },
                             same: { (a: Box, b: Box) in a == b }, now: { played.clock }, waits: { (ms: Int) in played.passes(ms) })
        }
        for (least, most, isOneByOne) in [(5, 20, false), (80, 80, false), (30, 300, false), (1, 10, true), (10, 60, true)] {
            for seed in 1...60 {
                // Its page found another row last.
                let covered = PlayedPage([banner, row, other, page], plain: ["banner"], found: "other", isOneByOne: isOneByOne, blocks: busy(least, most, seed: seed))
                precondition(word(covered)?.name != "row", "the page's own word counts, busy for \(least) to \(most) ms, \(seed)")
                let open = PlayedPage([row, other, page], found: ["other", "page", "row"][seed % 3], isOneByOne: isOneByOne, blocks: busy(least, most, seed: seed))
                let openWord = word(open)
                // A page that is that slow may not say it in time, and then nothing is known.
                if openWord == nil { precondition(isOneByOne && most > 10, "a row in plain sight is told in time, \(seed)") } else { precondition(openWord?.name == "row", "a row in plain sight, busy for \(least) to \(most) ms, \(seed)") }
                let said = PlayedPage([box("heading", 0, 30, 900, 44), row, other, page], found: "row", isOneByOne: isOneByOne, blocks: busy(least, most, seed: seed))
                precondition(word(said)?.name != "row", "the page's own word counts over what it found last, \(seed)")
            }
        }
        // A second frame can answer later than the document. At that point
        // Chrome returns the row by geometry alone if the cached sidebar is
        // outside the target. Same window, same label and same midpoint.
        let sidebar = box("sidebar", 895, 100, 5, 300)
        let targetName = FieldName(role: "AXButton", name: "Send", isSecure: false)
        func lateSidebar(silent: Bool) -> Bool {
            var time = 0, cached: Box?
            var pending: [(due: Int, box: Box)] = []
            func ask(_ at: CGPoint) -> Box? {
                pending.sort { $0.due < $1.due }
                while let first = pending.first, first.due <= time {
                    cached = first.box
                    pending.removeFirst()
                }
                let side = sidebar.frame.contains(at)
                let estimate = side ? sidebar : (at == place ? row : page)
                let answer = cached.flatMap { $0.frame.contains(at) ? $0 : nil } ?? estimate
                if at != place || !silent {
                    let later = side || at == place
                    pending.append((time + (later ? 701 : 1), side ? sidebar : (at == place ? banner : page)))
                }
                time += 1
                return answer
            }
            let hit = pagesWord(at: place, for: 1, checks: PageChecks(),
                others: { (_: Box) in otherPlaces(in: page.frame, around: row.frame) },
                ask: ask, isWeb: { (_: Box) in true }, isPage: { (one: Box) in one == page },
                spans: { (one: Box) in one.frame.contains(place) }, same: { (a: Box, b: Box) in a == b },
                now: { time }, waits: { (ms: Int) in time += ms })
            guard let hit else { return false }
            return showsRow(targetName, at: place, [hit],
                read: { (one: Box) -> [FieldName?] in one == row ? [targetName] : [] },
                frame: { (one: Box) -> CGRect? in one.frame })
        }
        precondition(!lateSidebar(silent: true), "a delayed sidebar is no evidence that the target answered")
        precondition(!lateSidebar(silent: false), "a delayed sidebar cannot hide a banner")

        var turns = 0
        let oneStall = PlayedPage([row, page]) {
            turns += 1
            return turns == 2 ? 650 : 10
        }
        precondition(word(oneStall) == row, "a busy turn should not hide the comparison")
        // An unavailable edge reading on a cold window is not an answer.
        // All subsequent observations must still agree on the same target.
        func coldEdge(_ missing: Set<Int>, blocked: Bool) -> (Box?, Int) {
            let app = PlayedPage(blocked ? [banner, row, page] : [row, page], plain: ["banner"], blocks: { 20 })
            var edges = 0
            let result = pagesWord(at: place, for: 1, checks: app.checks, others: { (_: Box) in corners },
                                   ask: { (at: CGPoint) -> Box? in
                                       let part = app.ask(at)
                                       guard at != place else { return part }
                                       edges += 1
                                       return missing.contains(edges) ? nil : part
                                   }, isWeb: { (_: Box) in true }, isPage: { (one: Box) in one == page },
                                   spans: { (one: Box) in one.frame.contains(place) }, same: { (a: Box, b: Box) in a == b },
                                   now: { app.clock }, waits: { app.passes($0) })
            return (result, edges)
        }
        for missing in [1, 2] {
            precondition(coldEdge([missing], blocked: false).0 == row, "one unavailable comparison on a clear page")
            precondition(coldEdge([missing], blocked: true).0 != row, "a missing comparison cannot stand in for a hit")
        }
        let noEdge = coldEdge([1, 2, 3], blocked: false)
        precondition(noEdge.0 == nil && noEdge.1 == 2, "only one missing edge reading is repeated")
        // Covered Chrome can still give the geometry estimate immediately
        // after a second edge probe, even after an idle renderer's first one.
        var elapsed = 0, due = Int.max
        let throttled = pagesWord(at: place, for: 1, checks: PageChecks(),
            others: { (_: Box) in corners }, ask: { (at: CGPoint) -> Box? in
                if at != place { due = elapsed + 250; return page }
                if elapsed >= due { due = Int.max; return page }
                return row
            }, isWeb: { (_: Box) in true }, isPage: { (one: Box) in one == page },
            spans: { (one: Box) in one.frame.contains(place) }, same: { (a: Box, b: Box) in a == b },
            now: { elapsed }, waits: { (ms: Int) in elapsed += ms }, covered: true)
        precondition(throttled == row, "a covered window needs time to publish its comparison")
        // In a covered renderer the first target may need two turns. The
        // immediate edge check can share the target's turn and publish nothing.
        func coalescedEdge(_ changed: Bool) -> Box? {
            var ms = 0, lastTarget = -1_000, edgeAt = Int.max, returns = 0
            func ask(_ at: CGPoint) -> Box? {
                if at != place {
                    if ms - lastTarget >= 100 { edgeAt = ms + 250 }
                    return page
                }
                lastTarget = ms
                if ms >= edgeAt {
                    if ms - edgeAt < 800 { return page }
                    edgeAt = Int.max
                    returns += 1
                }
                return changed && returns == 2 ? banner : row
            }
            return pagesWord(at: place, for: 1, checks: PageChecks(),
                others: { (_: Box) in corners }, ask: ask, isWeb: { (_: Box) in true }, isPage: { (one: Box) in one == page },
                spans: { (one: Box) in one.frame.contains(place) }, same: { (a: Box, b: Box) in a == b },
                now: { ms }, waits: { (delay: Int) in ms += delay }, covered: true)
        }
        precondition(coalescedEdge(false) == row, "the last edge must be asked after the covered target's turn")
        precondition(coalescedEdge(true) != row, "a coalesced edge cannot confirm a target under a banner")
        // The last comparison read can still displace the target when
        // its reply arrives just before the driver does its own hit test.
        func atLastEdge(serial: Bool, covered: Bool, blocks: @escaping () -> Int) -> (changed: Bool, hit: Bool) {
            let fresh = PlayedPage([row, page], isOneByOne: serial, blocks: blocks)
            var edge = 0, changed = false
            let result = pagesWord(at: place, for: 1, checks: fresh.checks, others: { (_: Box) in corners },
                                   ask: { (at: CGPoint) -> Box? in
                                       if at != place { edge += 1 }
                                       if edge >= 3 && at == place && !changed {
                                           changed = true
                                           fresh.boxes = [banner, row, page]
                                       }
                                       return fresh.ask(at)
                                   }, isWeb: { (_: Box) in true }, isPage: { (one: Box) in one == page },
                                   spans: { (one: Box) in one.frame.contains(place) }, same: { (a: Box, b: Box) in a == b },
                                   now: { fresh.clock }, waits: { fresh.passes($0) }, covered: covered)
            precondition(fresh.clock <= WORD_WITHIN_MS + 1 && fresh.asks <= 11, "both comparisons share the same deadline and probe budget")
            return (changed, result == row)
        }
        for serial in [false, true] {
            for cost in stride(from: 5, through: 3_200, by: 5) {
                let result = atLastEdge(serial: serial, covered: false, blocks: { cost })
                precondition(!result.hit, "a banner appeared while the edge was pending at \(cost) ms")
            }
            // A fast renderer can stall only after the target was confirmed.
            // Exercise the transition itself, not a refusal before the edge.
            for covered in [false, true] {
                for stall in [5, 6] {
                    var turn = 0
                    let result = atLastEdge(serial: serial, covered: covered) {
                        turn += 1
                        return turn == stall ? 1_500 : 5
                    }
                    precondition(result.changed && !result.hit, "a stale target survived a sudden stall on turn \(stall), covered \(covered), serial \(serial)")
                }
            }
        }
        // A different request can arrive while an old comparison is still
        // draining. It must wait without probing, then check its own target.
        let interrupted = PlayedPage([row, page], blocks: { 20 })
        let outstanding = interrupted.checks.begin(9, at: 0)!
        interrupted.checks.end(9, at: 0, web: true, confirmed: false, turn: outstanding, unresolved: true)
        interrupted.passes(2_200)
        let stopped = WindowUse()
        let allowed = interrupted.checks.settled(9, use: stopped, now: { interrupted.clock }, waits: {
            interrupted.passes($0)
            stopped.stop()
        })
        precondition(!allowed && interrupted.clock < 2_400 && interrupted.asks == 0, "Stop interrupts the pause without disturbing the page")
        let continuing = WindowUse()
        precondition(interrupted.checks.settled(9, use: continuing, now: { interrupted.clock }, waits: interrupted.passes))
        precondition(interrupted.clock == 10_000 && interrupted.asks == 0, "a new check waits only for the remaining quiet time")
        precondition(word(interrupted, pid: 9) == row, "a clear request after the pause gets its own confirmation")

        let nested = PageChecks()
        let inner = nested.begin(8, at: 0)!
        nested.end(8, at: 0, web: true, confirmed: true, turn: inner, unresolved: true)
        precondition(nested.begin(8, at: 9_999) == nil, "a reply from another frame may still be overdue")
        precondition(nested.begin(8, at: 10_000)?.delay == 0)
        let unanswered = PageChecks()
        let first = unanswered.begin(7, at: 0)!
        unanswered.end(7, at: 0, web: true, confirmed: false, turn: first)
        let retry = unanswered.begin(7, at: 3_600)!
        precondition(retry.delay == 0 && retry.retry, "an idle interval does not lose a recent failed check")
        unanswered.end(7, at: 3_600, web: true, confirmed: false, turn: retry)
        precondition(unanswered.begin(7, at: 10_000) == nil)
        precondition(unanswered.begin(7, at: 13_600)?.delay == 0, "an early retry does not extend the quiet interval")

        // Simulate two checks in the same window. The second starts with requests
        // from the first still waiting to be answered, including the driver's hit test.
        let previous = CGPoint(x: 450, y: 292)
        for duration in [20, 40, 60, 80, 120, 200, 260, 300, 550, 900, 1_500, 2_500] {
            let queued = PlayedPage([banner, row, other, page], plain: ["banner"], isOneByOne: true, blocks: { duration })
            _ = word(queued, target: previous)
            queued.passes(40)
            _ = queued.ask(previous)
            precondition(word(queued) != row, "pending probes from the previous click confirmed a covered row at \(duration) ms")
        }
        // Each answer takes one turn of the page. Polling too often leaves the
        // next click waiting behind the previous click's unanswered requests.
        for duration in [180, 260, 300, 380, 550] {
            let busy = PlayedPage([row, other, page], isOneByOne: true, blocks: { duration })
            precondition(word(busy) == row, "the first click on a busy page at \(duration) ms")
            busy.passes(40)
            _ = busy.ask(place)
            precondition(word(busy, target: previous) == other, "a second clear target at \(duration) ms")
        }
        // A busy renderer can still be answering the first few clicks by the
        // time a banner appears. Keep the same queue across the whole sequence.
        for duration in [180, 450, 550, 900, 1_300, 2_200] {
            let repeated = PlayedPage([row, other, page], plain: ["banner"], isOneByOne: true, blocks: { duration })
            for index in 0..<20 {
                let blocked = index % 3 == 1
                repeated.boxes = blocked ? [banner, row, other, page] : [row, other, page]
                let target = blocked || index.isMultiple(of: 2) ? place : previous
                let answer = word(repeated, target: target)
                let hit = answer == (target == place ? row : other)
                precondition(!blocked || !hit, "a banner caught click \(index) at \(duration) ms")
                if !blocked && duration <= 550 { precondition(hit, "clear click \(index) at \(duration) ms was refused") }
                if hit {
                    repeated.passes(35)
                    _ = repeated.ask(target)
                }
                repeated.passes(125)
            }
        }
        // Repeated retries on an unresponsive page must not restart a stream of
        // probes. The next attempt after an idle interval has to prove its own hit.
        let jammed = PlayedPage([page], blocks: { 20 })
        precondition(word(jammed) == nil && word(jammed) == nil)
        let asked = jammed.asks
        for _ in 0..<4 {
            jammed.passes(2_000)
            precondition(word(jammed) == nil)
        }
        precondition(jammed.asks == asked, "a stream of retries must leave the browser alone")
        jammed.boxes = [row, page]
        precondition(word(jammed, pid: 2) == row, "another app can still answer")
        jammed.passes(2_000)
        precondition(word(jammed) == row, "the busy app recovers after a fixed quiet interval")

        // The comparison comes promptly, but the first answer about the target
        // after that comes too late. The extra time is only for reaching the comparison.
        var calls = 0
        let stale = PlayedPage([row, page], isOneByOne: true) {
            calls += 1
            return calls == 4 ? 1_700 : 10
        }
        precondition(word(stale) == nil, "a delayed target answer cannot use up the remaining five seconds")
        let places = otherPlaces(in: page.frame, around: row.frame)
        precondition(places.count == 4 && places.allSatisfy { (one: CGPoint) in page.frame.contains(one) && !row.frame.contains(one) })
        precondition(otherPlaces(in: CGRect(x: 0, y: 0, width: 4, height: 4), around: nil).isEmpty)
        func calm() -> Int { 10 }
        // The first four corners of a real page may all be in the header or footer.
        // The side margins still expose the page without exhausting the probe budget.
        let header = box("header", 0, 0, 900, 32)
        let footer = box("footer", 0, 490, 900, 110)
        let framed = PlayedPage([header, footer, row, page], blocks: calm)
        let reached = pagesWord(at: place, for: 1, checks: framed.checks, others: { (_: Box) in places },
                                ask: { (at: CGPoint) -> Box? in framed.ask(at) }, isWeb: { (_: Box) in true },
                                isPage: { (one: Box) in one == page }, spans: { (one: Box) in one.frame.contains(place) },
                                same: { (a: Box, b: Box) in a == b }, now: { framed.clock }, waits: { (ms: Int) in framed.passes(ms) })
        precondition(reached == row, "a header and footer leave the button clear")
        let beside = PlayedPage([box("sidebar", 894, 0, 6, 600), row, page], blocks: calm)
        precondition(word(beside) == nil, "do not use a second edge with the first still answering")
        beside.passes(10_000)
        precondition(word(beside) == row, "a fresh check may try another side")
        let filled = [row, other] + corners.enumerated().map { at, spot in box("tile \(at)", spot.x - 3, spot.y - 3, 6, 6) } + [page]
        precondition(word(PlayedPage(filled, found: "other", blocks: calm)) == nil, "nothing at the other places spans this one, so nobody knows whose word it is")
        let list = box("list", 0, 0, 900, 600)
        precondition(word(PlayedPage([row, other, list, page], found: "other", blocks: calm))?.name == "row", "a part that spans both places does as well as the page itself")
        precondition(word(PlayedPage([banner, row, other, list, page], plain: ["banner"], found: "other", blocks: calm))?.name == "page")
        let drawing = box("drawing", 0, 0, 900, 600)
        let frozen = PlayedPage([banner, drawing, page], plain: ["banner"], found: "drawing", blocks: { 5_000 })
        precondition(word(frozen) == nil, "a cached drawing fills the page while a banner covers the click")
        precondition(word(PlayedPage([other, page], found: "other", blocks: calm)) == nil, "an unchanged bare page proves nothing about the target")
        let silent = PlayedPage([row, other, page], found: "other", blocks: { 5_000 })
        precondition(word(silent) == nil, "the page says nothing")
        let late = PlayedPage([banner, row, other, page], plain: ["banner"], found: "other", blocks: { 1_400 })
        precondition(word(late) == nil, "the page at a second place is not an answer about the click")
        precondition(late.clock <= WORD_WITHIN_MS + 20, "the whole check has one deadline, including its last reading")
        let unread = PlayedPage([banner, row, page], plain: ["banner"], blocks: calm)
        precondition(word(unread, isWeb: nil) == nil, "a failed browser check cannot authorize a cached hit")
        for _ in 0..<5 { precondition(word(unread, isWeb: nil) == nil) }
        precondition(unread.asks == 2, "unreadable first answers must not bypass the quiet interval")
        let native = PlayedPage([row, page], blocks: calm)
        precondition(word(native, isWeb: false)?.name == "row" && native.asks == 1, "a native part is asked for once")
        precondition(word(native, isWeb: false) == row && native.clock < 100, "native controls need no browser delay")
    }

    /// Whom macOS keeps the keys for, as it does while a password is typed.
    static func keysKept() {
        func kept(by holder: pid_t?, _ cursor: Cursor?, isOn: Bool = true) -> Secure { Secure(isOn: isOn, holder: holder, app: 7, cursor: cursor) }
        let page = Cursor(role: "AXWebArea", isEmpty: false)
        precondition(kept(by: 7, page) == .left, "the page took its cursor out of the password field, and the app keeps them on")
        precondition(kept(by: nil, nil, isOn: false) == .off && kept(by: 7, page, isOn: false) == .off)
        precondition(kept(by: 8, page) == .on && kept(by: nil, page) == .on, "another program takes a password, or nobody knows which")
        precondition(kept(by: 7, nil) == .on, "nobody can tell where the cursor is")
        precondition(kept(by: 7, Cursor(role: "AXWebArea", isEmpty: true)) == .on, "a page that shows nothing of itself may have the cursor in a password field")
        for role in ["AXTextField", "AXTextArea", "AXWindow", "AXGroup", ""] {
            precondition(kept(by: 7, Cursor(role: role, isEmpty: false)) == .on, "a terminal takes a password in a plain text area, so \(role) may be one")
        }
    }

    static func question(_ line: String) throws -> Question {
        try JSONDecoder().decode(Question.self, from: Data(line.utf8))
    }

    static func replacedApp() throws {
        let folder = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let app = folder.appendingPathComponent("Shop.app")
        try FileManager.default.createDirectory(at: app.appendingPathComponent("Contents"), withIntermediateDirectories: true)
        for name in ["Notes", "Vault"] {
            try (["CFBundleName": name] as NSDictionary).write(to: app.appendingPathComponent("Contents/Info.plist"))
            precondition(appInfo(app)["CFBundleName"] as? String == name, "an app replaced while the bar runs is read again")
        }
    }

    /// What a signature proves is read from this Mac's own programs, never from what they call themselves.
    static func makers() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("tend-computer-makers-\(getpid())")
        defer { try? FileManager.default.removeItem(at: folder) }
        precondition(Maker.of(app: URL(fileURLWithPath: "/System/Applications/Calculator.app")) == Maker(bundle: "com.apple.calculator", team: Maker.APPLE, developer: "Apple", store: false))
        precondition(Maker.of(running: getpid()) == .nobody, "a program signed by nobody has no maker")
        let copy = folder.appendingPathComponent("Calculator.app")
        try madeUpApp(copy, holding: copy.appendingPathComponent("Contents/MacOS"), info: ["CFBundleIdentifier": "com.apple.calculator", "CFBundleName": "Calculator"])
        precondition(Maker.of(app: copy) == .nobody, "a copy with the same name and bundle id has no maker")
        precondition(Maker(bundle: "a.b", team: "AB12CD34EF", certificate: "Developer ID Application: Harbour Cafe Ltd (AB12CD34EF)") == Maker(bundle: "a.b", team: "AB12CD34EF", developer: "Harbour Cafe Ltd", store: false))
        precondition(Maker(bundle: "a.b", team: "AB12CD34EF", certificate: "Apple Mac OS Application Signing") == Maker(bundle: "a.b", team: "AB12CD34EF", developer: "team AB12CD34EF", store: true), "Apple's certificate for the App Store names no developer")
        precondition(!Maker(bundle: "a.b", team: "AB12CD34EF", certificate: "Harbour Cafe Ltd").store)
        precondition(Maker.rule("a.b", team: "T").contains("leaf[subject.OU] = \"T\""))
        // From front to back: the bar's own window, a note that floats above every app, a window that covers half, and the one asked about.
        let order: [(window: UInt32, at: CGRect)] = [
            (9, CGRect(x: 0, y: 0, width: 400, height: 20)), (8, CGRect(x: 300, y: 0, width: 100, height: 100)),
            (2, CGRect(x: 150, y: 0, width: 100, height: 100)), (1, CGRect(x: 100, y: 0, width: 300, height: 100)),
        ]
        func caught(_ inside: [CGPoint], _ frame: CGRect? = CGRect(x: 100, y: 0, width: 300, height: 100)) -> UInt32? {
            catcher(of: inside, in: 1, at: frame, ours: [9]) { (point: CGPoint, below: UInt32) -> UInt32 in
                let from = below == 0 ? 0 : order.firstIndex { $0.window == below }! + 1
                return order[from...].first { $0.at.contains(point) }?.window ?? 0
            }
        }
        func reaches(_ inside: [CGPoint], _ frame: CGRect? = CGRect(x: 100, y: 0, width: 300, height: 100)) -> Bool { caught(inside, frame) == nil }
        let (free, covered, noted) = (CGPoint(x: 10, y: 50), CGPoint(x: 60, y: 50), CGPoint(x: 210, y: 50))
        precondition(reaches([free]) && !reaches([covered]) && !reaches([free, covered]), "both ends of a drag count")
        precondition(!reaches([noted]), "a window of any layer counts when it takes the pointer")
        precondition(reaches([CGPoint(x: 10, y: 10)]), "the bar's own window lets it through")
        precondition(!reaches([free], CGRect(x: 160, y: 0, width: 300, height: 100)) && !reaches([free], nil), "a point goes with its window")
        let named: [UInt32?] = [caught([free, noted]), caught([covered]), caught([free], nil)]
        precondition(named == [8, 2, 0], "it is named, or 0 when nobody can tell")
        let tends = URL(fileURLWithPath: "/Applications/Tend Beta.app/Contents/MacOS")
        func pane(_ number: UInt32, _ layer: Int, _ program: String) -> Pane { Pane(number: number, pid: 5, layer: layer, bounds: nil, program: program) }
        let program: String = tends.path + "/tend-window"
        let floating: [Pane] = [pane(8, 3, program), pane(2, 0, program), pane(6, 101, program), pane(7, 3, "/Applications/Notes.app/Contents/MacOS/Notes")]
        let asked: [UInt32] = [8, 2, 6, 7, 0]
        let homes: [Bool] = asked.map { (one: UInt32) -> Bool in isHomes(one, among: floating, beside: tends) }
        precondition(homes == [true, false, false, false, false], "only Tend's window that floats is Home's, not Tend's own, a menu of it or another app's note")
        let sent = try question(#"{"ask":4,"action":"window","window":7,"exclude":["Diary"],"raise":true}"#)
        let (window, raises, excluded) = (try sent.window(), try sent.raise(), try sent.excluded())
        precondition(window == 7 && raises && excluded == ["Diary"])
        let bare = try question(#"{"ask":5,"action":"owners","windows":[7,9],"exclude":[]}"#)
        let (windows, stays, points) = (try bare.windows(), try !bare.raise(), try bare.points())
        precondition(windows == [7, 9] && stays && points == nil)
    }

    /// A browser that updates itself runs on while another file lies where it was started from.
    static func replacedWhileRunning() throws {
        let disk = FileManager.default
        let folder = disk.temporaryDirectory.appendingPathComponent("tend-computer-replaced-\(getpid())")
        defer { try? disk.removeItem(at: folder) }
        try disk.createDirectory(at: folder, withIntermediateDirectories: true)
        let (place, next) = (folder.appendingPathComponent("program"), folder.appendingPathComponent("next"))
        /// One of Apple's programs for one kind of processor, each signed for itself, which makes two versions of one app.
        func half(_ program: URL, _ processor: String) throws -> URL {
            let to = folder.appendingPathComponent("\(program.lastPathComponent)-\(processor)")
            let thin = try Process.run(URL(fileURLWithPath: "/usr/bin/lipo"), arguments: [program.path, "-thin", processor, "-output", to.path])
            thin.waitUntilExit()
            precondition(thin.terminationStatus == 0, "This Mac's \(program.path) has no \(processor) half, which this test needs as another version of it. Nothing was found wrong with Tend: the test has to get two versions of a signed program another way.")
            return to
        }
        func written(_ name: String, _ bytes: Data) throws -> URL {
            let to = folder.appendingPathComponent(name)
            try bytes.write(to: to)
            return to
        }
        /// Whose a program is once that file lies in its place, or none. macOS ends a copy of its own programs after a moment, so each question gets a new one, and an answer counts while that still runs.
        func asked(_ program: URL, then file: URL?) throws -> Maker {
            for _ in 1...20 {
                for one in [place, next] { try? disk.removeItem(at: one) }
                try disk.copyItem(at: program, to: place)
                if let file { try disk.copyItem(at: file, to: next) }
                let running = try Process.run(place, arguments: ["60"])
                defer { running.terminate() }
                if file == nil { try disk.removeItem(at: place) } else { precondition(rename(next.path, place.path) == 0) }
                let maker = Maker.of(running: running.processIdentifier)
                var info = proc_bsdinfo()
                if proc_pidinfo(running.processIdentifier, PROC_PIDTBSDINFO, 0, &info, Int32(MemoryLayout<proc_bsdinfo>.size)) > 0 { return maker }
            }
            preconditionFailure("macOS ended every copy of \(program.path) before Tend could ask whose it is. Nothing was found wrong with Tend: the test needs a signed program that may run from another place.")
        }
        let (both, own) = (URL(fileURLWithPath: "/bin/sleep"), try executable(getpid()))
        let (one, other) = (try half(both, "arm64e"), try half(both, "x86_64"))
        let sleep = Maker(bundle: "com.apple.sleep", team: Maker.APPLE, developer: "Apple", store: false)
        for (program, file, what) in [(one, one, "the same file"), (one, other, "another version"), (both, other, "another version, in a file that is laid out another way")] {
            let maker = try asked(program, then: file)
            precondition(maker == sleep, "\(what) of the app leaves it that app, not \(maker)")
        }
        func codesign(_ arguments: String...) throws {
            let signs = try Process.run(URL(fileURLWithPath: "/usr/bin/codesign"), arguments: arguments)
            signs.waitUntilExit()
            precondition(signs.terminationStatus == 0)
        }
        let bare = try written("bare", Data(contentsOf: own))
        try codesign("--remove-signature", bare.path)
        let files: [(URL?, String)] = [(try half(URL(fileURLWithPath: "/bin/cat"), "arm64e"), "another app"), (own, "a program no developer signed"), (bare, "a program without a signature"),
                                       (try written("words", Data("words".utf8)), "no program"), (nil, "nothing")]
        for (file, what) in files {
            let maker = try asked(one, then: file)
            precondition(maker == .replaced, "with \(what) in its place nobody can tell whose the program is, not \(maker)")
        }
        // The hashes of its pages come after its name, and the signature covers them.
        var forged = try Data(contentsOf: other)
        forged[forged.range(of: Data("com.apple.sleep".utf8))!.upperBound + 40] ^= 1
        let forgery = try written("forged", forged)
        for program in [one, both] {
            let maker = try asked(program, then: forgery)
            precondition(maker == .replaced, "a signature that does not hold names nobody, not \(maker)")
        }
        // In the middle of an update the program can be the old one while its bundle says something else.
        let contents = folder.appendingPathComponent("Program.bundle/Contents")
        let (program, plist) = (contents.appendingPathComponent("MacOS/program"), contents.appendingPathComponent("Info.plist"))
        func says(_ version: String) throws {
            try PropertyListSerialization.data(fromPropertyList: ["CFBundleExecutable": "program", "CFBundleIdentifier": "tests.program", "CFBundleVersion": version], format: .xml, options: 0).write(to: plist)
        }
        try disk.createDirectory(at: program.deletingLastPathComponent(), withIntermediateDirectories: true)
        try disk.copyItem(at: own, to: program)
        try says("1")
        try codesign("--sign", "-", "--force", contents.deletingLastPathComponent().path)
        let bundled = Process()
        (bundled.executableURL, bundled.arguments, bundled.standardInput) = (program, [WAIT], Pipe())
        try bundled.run()
        defer { bundled.terminate() }
        let before = Maker.of(running: bundled.processIdentifier)
        try says("2")
        let after = Maker.of(running: bundled.processIdentifier)
        precondition(before == .nobody && after == .replaced, "an app is another one once its Info.plist is, not \(before) and then \(after)")
        precondition(Identity(.replaced, name: "Notes", tend: false, left: false, service: false).replaced && !Identity(.nobody, name: "Notes", tend: false, left: false, service: false).replaced)
        let bun = Maker.of(running: getppid())
        precondition(!bun.team.isEmpty, "This test needs to be started by Bun as its developer signed it, which `bun run test computer` does, and it was started by \((try? executable(getppid()).path) ?? "a program nobody can name"). Nothing was found wrong with Tend.")
        func others(_ bundle: String, _ team: String, store: Bool = false) -> Maker { Maker(bundle: bundle, team: team, developer: "", store: store) }
        precondition(Maker.runs(getppid(), as: bun))
        for wrong in [others(bun.bundle, "AB12CD34EF"), others("a.b", bun.team), others(bun.bundle, Maker.APPLE), others(bun.bundle, bun.team, store: true)] {
            precondition(!Maker.runs(getppid(), as: wrong), "\(wrong)")
        }
        precondition(!Maker.runs(getpid(), as: others("tests", bun.team)), "a program nobody signed is nobody's")
    }

    static func bar() throws {
        let sent = #"{"rows":[{"tendy":"a","words":"Perilla is using your computer: sorting slides","press":"Take it back","front":true,"face":"role-2","stands":null},{"tendy":"h","words":"Home is using your computer: filing","press":"Take it back","front":true,"face":"home","stands":{"x":1356,"y":960}}]}"#
        let rows = try JSONDecoder().decode(Sent.self, from: Data(sent.utf8)).rows
        precondition(rows == [Row(tendy: "a", words: "Perilla is using your computer: sorting slides", press: "Take it back", front: true, face: "role-2", stands: nil),
                              Row(tendy: "h", words: "Home is using your computer: filing", press: "Take it back", front: true, face: "home", stands: Act.Spot(x: 1356, y: 960))])
        let acts = try [#"{"act":{"does":"click","at":{"x":12.5,"y":40}}}"#, #"{"act":{"does":"type","at":null}}"#, #"{"act":{"does":"go","at":null}}"#, #"{"act":{"does":"leave","at":null}}"#].map {
            try JSONDecoder().decode(Sent.self, from: Data($0.utf8)).act
        }
        precondition(acts == [Act(does: .click, at: Act.Spot(x: 12.5, y: 40)), Act(does: .type, at: nil), Act(does: .go, at: nil), Act(does: .leave, at: nil)])
        let arrived = try JSONDecoder().decode(Question.self, from: Data(#"{"ask":3,"action":"arrived"}"#.utf8))
        precondition(arrived.ask == 3 && arrived.action == .arrived)
        // Out of the overlay it stands just as the overlay draws it, with its feet on the point given.
        let standing = Stance(standing: CGPoint(x: 1356, y: 140))
        precondition(standing.feet == CGPoint(x: 1356, y: 140) && !standing.mirrored)
        precondition(Sheet.cell(Sheet.standing).maxY == 1 && Sheet.cell(9).minY == 0 && Sheet.cell(9).maxX == 1)
        let screen = CGRect(x: 0, y: 0, width: 1000, height: 800)
        for spot in [CGPoint(x: 100, y: 400), CGPoint(x: 990, y: 400)] {
            let stance = Stance(by: spot, in: screen)
            let hand = stance.feet.x + (stance.mirrored ? 1 : -1) * (0.5 - Stance.hand.x) * Stance.size.width
            precondition(stance.mirrored == (spot.x > 500) && abs(abs(hand - spot.x) - Stance.short) < 0.001)
        }
        precondition(Stance(by: CGPoint(x: 400, y: 3), in: screen).feet.y == 0)
        // One screen left of the main one and lower: each panel has a point in its own place, and only its own screen shows it.
        let (first, second) = (CGRect(x: 0, y: 0, width: 1000, height: 800), CGRect(x: -600, y: -200, width: 600, height: 400))
        let there = CGPoint(x: -100, y: 50)
        precondition(inside(second, there) == CGPoint(x: 500, y: 250) && inside(first, there) == there)
        precondition([first, second].filter { CGRect(origin: .zero, size: $0.size).contains(inside($0, there)) } == [second])
        let line = try JSONDecoder().decode([String: String].self, from: stopLine("a"))
        let ends = try stopLine("a").last
        precondition(line == ["kind": "stop", "tendy": "a"] && ends == 0x0A)
        precondition(ESCAPE == UInt16(kVK_Escape))
        let press = CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(ESCAPE), keyDown: true)!
        press.setIntegerValueField(.eventSourceUnixProcessID, value: 0)
        precondition(byHand(press))
        press.setIntegerValueField(.eventSourceUnixProcessID, value: 41)
        precondition(!byHand(press) && !byHand(nil))
        try presses()
    }

    /// The bar's windows, kept out of screen recordings and shares only once a line says so. None of them is ever shown here.
    @MainActor
    static func barWindows() throws {
        let decoder = JSONDecoder()
        let told: [Bool?] = try [#"{"rows":[],"outOfCaptures":true}"#, #"{"act":{"does":"go","at":null},"outOfCaptures":false}"#, #"{"rows":[]}"#].map { (line: String) -> Bool? in
            try decoder.decode(Sent.self, from: Data(line.utf8)).outOfCaptures
        }
        precondition(told == [true, false, nil], "\(told)")
        let frame = NSRect(x: 0, y: 0, width: 40, height: 40)
        let kept = barPanel(frame, NSView(), keptOut: true)
        let shown = barPanel(frame, NSView(), keptOut: false)
        precondition(kept.sharingType == .none && shown.sharingType == .readOnly && !kept.isVisible && !shown.isVisible)
        let stage = barPanel(frame, NSView(), keptOut: false)
        keepOut([stage], true)
        precondition(stage.sharingType == .none)
        keepOut([stage], false)
        precondition(stage.sharingType == .readOnly)
    }

    /// The bar's lines, laid out and never shown: one width, whatever they say and however many, with each press at one trailing spot.
    @MainActor
    static func barLinesHold() {
        let much = "Perilla is using your computer: " + String(repeating: "moving every slide of the quarterly deck into order ", count: 4)
        func row(_ tendy: String, _ words: String, front: Bool) -> Row {
            Row(tendy: tendy, words: words, press: front ? "Take it back" : "Stop", front: front, face: "role-2", stands: nil)
        }
        /// The bar's size, and where each press stands from the bar's top left corner.
        func laid(_ rows: [Row], available: CGFloat = 1024) -> (size: NSSize, presses: [NSRect], words: [NSTextField]) {
            let view = barLines(rows, available: available, target: NSObject(), action: #selector(NSObject.copy))
            view.setFrameSize(view.fittingSize)
            view.layoutSubtreeIfNeeded()
            func all(_ root: NSView) -> [NSView] { [root] + root.subviews.flatMap { (one: NSView) -> [NSView] in all(one) } }
            let found = all(view)
            let presses = found.compactMap { (one: NSView) -> NSRect? in
                guard one is BarPress else { return nil }
                let at = one.convert(one.bounds, to: view)
                return NSRect(x: at.minX, y: view.isFlipped ? at.minY : view.bounds.maxY - at.maxY, width: at.width, height: at.height)
            }
            let words = found.compactMap { (one: NSView) -> NSTextField? in one as? NSTextField }
            return (view.fittingSize, presses, words)
        }
        let stop = laid([row("a", "Perilla is looking at Notes", front: false)])
        let stopCut = laid([row("a", much, front: false)])
        let take = laid([row("a", "Perilla is using your computer: sorting", front: true)])
        let takeCut = laid([row("a", much, front: true)])
        let two = laid([row("a", "Perilla is looking at Notes", front: false), row("b", much, front: false)])
        let bars = [stop, stopCut, take, takeCut, two]
        precondition(Set(bars.map { (one: (size: NSSize, presses: [NSRect], words: [NSTextField])) -> CGFloat in one.size.width }).count == 1, "\(bars.map(\.size))")
        let stopAt = stop.presses[0]
        precondition([stopCut.presses[0], two.presses[0], two.presses[1]].allSatisfy { (one: NSRect) -> Bool in one.maxX == stopAt.maxX && one.width == stopAt.width }, "\(two.presses)")
        precondition(stopCut.presses[0].minY == stopAt.minY && two.presses[0].minY == stopAt.minY)
        let takeAt = take.presses[0]
        precondition(takeCut.presses[0] == takeAt && takeAt.maxX == stopAt.maxX && takeAt.minX < stopAt.minX && takeAt.minY == stopAt.minY, "\(takeAt) \(stopAt)")
        // The usable frame can be narrower than the screen, for example on a portrait display.
        let narrow = laid([row("a", much, front: false)], available: 480)
        let narrowTake = laid([row("a", "Sorting", front: true)], available: 480)
        precondition(narrow.size.width <= 480 && narrow.size.width == narrowTake.size.width, "the whole bar stays within the visible frame")
        precondition(narrow.presses[0].maxX == narrowTake.presses[0].maxX && narrowTake.presses[0].width == takeAt.width, "only the words give up space")
        let beside = { (bar: (size: NSSize, presses: [NSRect], words: [NSTextField])) -> CGFloat in bar.words[0].frame.width }
        precondition(abs(beside(take) - 460) < 2 && beside(stop) > beside(take), "\(beside(take)) \(beside(stop))")
        let cut = takeCut.words[0]
        precondition(cut.stringValue == much && cut.lineBreakMode == .byTruncatingTail && cut.accessibilityLabel() == much && cut.attributedStringValue.size().width > cut.frame.width)
        let area = NSRect(x: -200, y: 0, width: 1024, height: 640)
        let placed = barFrame(stop.size, on: area)
        precondition(placed.midX == area.midX && placed.maxY == area.maxY - 10 && barFrame(two.size, on: area).maxY == placed.maxY && barFrame(takeCut.size, on: area).minX == placed.minX)
    }

    /// Who pressed what, in order, from events that are made and never posted.
    static func presses() throws {
        func kept(_ heard: [(CGEventType, pid: Int64)], down: Set<CGMouseButton>) -> Set<CGMouseButton> {
            var presses = Presses()
            for (type, pid) in heard {
                let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: .zero, mouseButton: .left)!
                event.setIntegerValueField(.eventSourceUnixProcessID, value: pid)
                presses.hear(event)
            }
            return presses.toLetGo(of: down)
        }
        let (hand, driver): (Int64, Int64) = (0, 41)
        precondition(kept([(.leftMouseDown, driver)], down: [.left]) == [.left], "the driver held it")
        precondition(kept([(.leftMouseDown, driver)], down: []) == [], "it is up already")
        precondition(kept([(.leftMouseDown, driver), (.leftMouseUp, driver), (.leftMouseDown, hand)], down: [.left]) == [], "the person pressed after the driver was gone")
        precondition(kept([(.leftMouseDown, driver), (.leftMouseDown, hand)], down: [.left]) == [], "the person pressed while the driver held it")
        precondition(kept([(.leftMouseDown, driver), (.leftMouseDown, hand), (.leftMouseUp, hand)], down: [.left]) == [.left], "the person let go, the driver never did")
        precondition(kept([(.leftMouseDown, hand), (.leftMouseUp, driver)], down: [.left]) == [], "the driver's release is not the person's")
        precondition(kept([(.leftMouseDown, driver), (.rightMouseDown, hand)], down: [.left, .right]) == [.left], "each button by itself")
        precondition(kept([(.leftMouseDown, hand), (.rightMouseDown, driver)], down: [.left, .right]) == [.right])
        precondition(kept([], down: [.left, .right]) == [.left, .right], "nothing heard")
        var onTheBar = Presses()
        onTheBar.hear(CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: .zero, mouseButton: .left).map { $0.setIntegerValueField(.eventSourceUnixProcessID, value: hand); return $0 })
        precondition(onTheBar.toLetGo(of: [.left]) == [], "the person holds a button of the bar")
        onTheBar.up(.left, byHand: true)
        precondition(onTheBar.toLetGo(of: [.left]) == [.left], "they pressed it, and what is still down is the driver's")
        precondition(kept([(.mouseMoved, hand), (.leftMouseDragged, hand)], down: [.left]) == [.left], "a move is no press")
    }

    @MainActor
    static func main() async throws {
        if CommandLine.arguments.dropFirst().first == WAIT {
            _ = readLine()
            return
        }
        let helper = URL(fileURLWithPath: CommandLine.arguments[0]).standardizedFileURL
        let daemon = helper.deletingLastPathComponent().appendingPathComponent("tend-daemon")
        let installed = URL(fileURLWithPath: "/Applications/Tend.app/Contents/MacOS/tend-daemon")
        let unseen = Failure("Refused.", missing: [.screen]).words(daemon: installed, covers: { _, _ in true })
        precondition(unseen.contains("Screen & System Audio Recording, turn on /Applications/Tend.app. If it is already on, remove it"), unseen)
        precondition(!unseen.contains("tend-daemon") && unseen.contains("every try asks macOS afresh"), unseen)
        let unhelpful = Failure("Refused.", missing: [.screen]).words(daemon: installed, covers: { _, _ in false })
        precondition(unhelpful.contains("Install a signed release") && !unhelpful.contains("turn on"), unhelpful)
        let bare = Failure("Refused.", missing: [.accessibility]).words(daemon: URL(fileURLWithPath: "/opt/tend/tend-daemon"), covers: Grant.covers)
        precondition(bare.contains("Accessibility, turn on /opt/tend/tend-daemon."), bare)
        let both = Failure.refused([.screen, .accessibility]).words(daemon: installed, covers: { _, _ in true })
        precondition(both.contains("has not allowed Tend Screen & System Audio Recording and Accessibility. Only the person can") && both.contains("Screen & System Audio Recording and Accessibility, turn on /Applications/Tend.app."), both)
        func may(_ screen: Bool, _ accessibility: Bool) -> Allowed { Allowed(screen: screen, accessibility: accessibility, microphone: false, speech: false) }
        try may(true, true).orRefuses()
        try refused("has not allowed Tend Accessibility.") { try may(true, false).orRefuses() }
        try refused("has not allowed Tend Screen & System Audio Recording.") { try may(false, true).orRefuses() }
        try refused("Screen & System Audio Recording and Accessibility") { try may(false, false).orRefuses() }
        let asking = try Request(Data(#"{"action":"grants"}"#.utf8))
        precondition(asking.action == .grants)
        precondition(Failure("Refused.").words(daemon: installed, covers: { _, _ in preconditionFailure() }) == "Refused.")
        try refused("Tend daemon") { try fromDaemon(helper: helper, parent: URL(fileURLWithPath: "/bin/sh")) }
        try refused("Tend daemon") { try fromDaemon(helper: helper, parent: URL(fileURLWithPath: "/elsewhere/tend-daemon")) }
        try fromDaemon(helper: helper, parent: daemon)
        let view = View(display: 1, bounds: CGRect(x: 0, y: 0, width: 2560, height: 1600), application: 7, window: 10)
        precondition(view.width == 1280 && view.height == 800)
        let portrait = View(display: 2, bounds: CGRect(x: 0, y: 0, width: 1200, height: 1920), application: 8, window: kCGNullWindowID)
        precondition(portrait.width == 800 && portrait.height == 1280)
        try bar()
        try barWindows()
        barLinesHold()
        try replacedApp()
        try makers()
        keysKept()
        pagesWords()
        try replacedWhileRunning()
        try windows()
        asLooked()
        try keyboard()
        let context = CGContext(data: nil, width: view.width, height: view.height, bitsPerComponent: 8, bytesPerRow: 0,
                                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        let shot = try jpeg(context.makeImage()!)
        precondition(shot.prefix(3) == Data([0xFF, 0xD8, 0xFF]) && shot.count <= JPEG_LIMIT)
        let shooting = try Request(Data(#"{"action":"shot","exclude":["com.example.one"]}"#.utf8))
        let shotExcluded = try shooting.excluded()
        precondition(shooting.action == .shot && shotExcluded == ["com.example.one"])
        try glance()
        try await oneLook()
        try listen()
        print("The Mac helper passed with synthetic pixels and unposted events.")
    }
}
