import XCTest
import CoreGraphics

final class PairingSmoke: XCTestCase {
    func testPairAndRelaunchIntoEmptyHome() throws {
        continueAfterFailure = false
        let environment = ProcessInfo.processInfo.environment
        let identifier = try XCTUnwrap(environment["TEND_QA_BUNDLE_ID"])
        let code = try XCTUnwrap(environment["TEND_QA_PAIR_CODE"])
        let formFactor = try XCTUnwrap(environment["TEND_QA_FORM_FACTOR"])
        XCTAssertTrue(identifier.hasPrefix("dev.tend.qa."))
        XCTAssertTrue(formFactor == "phone" || formFactor == "tablet")
        let app = XCUIApplication(bundleIdentifier: identifier)
        // Match the launcher harness: avoid Tauri/Xcode's stderr mirroring loop.
        app.launchEnvironment["OS_ACTIVITY_DT_MODE"] = "NO"
        app.launch()
        defer { app.terminate() }
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 30))
        XCTAssertEqual(app.frame.width < 700, formFactor == "phone")
        let field = app.textFields["Pairing code"]
        XCTAssertTrue(field.waitForExistence(timeout: 30))
        field.tap()
        field.typeText(code)
        // Pair through the real launcher; no injected credential or dev page bypass.
        assertEmptyHome(app, formFactor: formFactor, phase: "Before relaunch")

        app.terminate()
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 30))
        app.launch()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 30))
        assertEmptyHome(app, formFactor: formFactor, phase: "After relaunch")

        let settings = app.buttons["Settings"].firstMatch
        XCTAssertTrue(settings.isHittable)
        settings.tap()
        // Observe Settings without guessing how WebKit exposes the appearance radios.
        let appearance = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Appearance")).firstMatch
        XCTAssertTrue(appearance.waitForExistence(timeout: 30))
        XCTAssertFalse(app.textFields["Pairing code"].exists)
        let phase = formFactor == "phone" ? "Settings index observation" : "Settings Appearance observation"
        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = "\(phase) after relaunch — \(formFactor)"
        screenshot.lifetime = .keepAlways
        add(screenshot)
        let accessibility = XCTAttachment(string: app.debugDescription)
        accessibility.name = "\(phase) accessibility after relaunch — \(formFactor)"
        accessibility.lifetime = .keepAlways
        add(accessibility)

        if formFactor == "phone" {
            let appearanceRow = app.buttons["Appearance system"].firstMatch
            XCTAssertTrue(appearanceRow.waitForExistence(timeout: 30))
            XCTAssertTrue(appearanceRow.isHittable)
            appearanceRow.tap()
        }
        let appearances = ["Light", "Dark", "System"]
        let controls = appearances.map { app.otherElements[$0].firstMatch }
        for control in controls {
            XCTAssertTrue(control.waitForExistence(timeout: 30))
        }
        for (selected, name) in appearances.enumerated() {
            XCTAssertTrue(controls[selected].isHittable)
            controls[selected].tap()
            let selection = NSPredicate { _, _ in
                controls.enumerated().allSatisfy { index, control in
                    control.exists && String(describing: control.value ?? "") == (index == selected ? "1" : "0")
                }
            }
            let settled = XCTNSPredicateExpectation(predicate: selection, object: app)
            XCTAssertEqual(XCTWaiter.wait(for: [settled], timeout: 30), .completed,
                           "Appearance \(name) must be selected and the other two controls unselected")
            let screenshot = XCTAttachment(screenshot: app.screenshot())
            screenshot.name = "Appearance \(name) selection — \(formFactor)"
            screenshot.lifetime = .keepAlways
            add(screenshot)
            let accessibility = XCTAttachment(string: app.debugDescription)
            accessibility.name = "Appearance \(name) selection accessibility — \(formFactor)"
            accessibility.lifetime = .keepAlways
            add(accessibility)
        }

        let appearanceNonce = try XCTUnwrap(environment["TEND_QA_APPEARANCE_NONCE"])
        let systemSelected = {
            controls.enumerated().allSatisfy { index, control in
                control.exists && String(describing: control.value ?? "") == (index == 2 ? "1" : "0")
            }
        }
        let captureSystemAppearance = { (phase: String) in
            let screenshot = XCTAttachment(screenshot: app.screenshot())
            screenshot.name = "System appearance \(phase) — \(formFactor)"
            screenshot.lifetime = .keepAlways
            self.add(screenshot)
            let accessibility = XCTAttachment(string: app.debugDescription)
            accessibility.name = "System appearance \(phase) accessibility — \(formFactor)"
            accessibility.lifetime = .keepAlways
            self.add(accessibility)
        }
        for (index, name) in ["Light", "Dark", "Light", "Dark"].enumerated() {
            XCTAssertEqual(app.state, .runningForeground)
            let marker = "TEND_QA_APPEARANCE:\(appearanceNonce):\(index):\(name.lowercased())\n"
            FileHandle.standardOutput.write(Data(marker.utf8))
            let expected: [Int] = name == "Dark" ? [28, 28, 31] : [255, 255, 255]
            var sampledSurface: [UInt8]?
            let settled = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
                guard app.state == .runningForeground, systemSelected() else { return false }
                sampledSurface = self.centralSurface(app)
                guard let rgba = sampledSurface, rgba[3] == 255 else { return false }
                // Allow two sRGB levels for screenshot colour conversion, not another palette.
                return zip(rgba.prefix(3), expected).allSatisfy { abs(Int($0.0) - $0.1) <= 2 }
            }, object: app)
            let outcome = XCTWaiter.wait(for: [settled], timeout: 10)
            XCTAssertEqual(outcome, .completed,
                           "System OS \(name) must render surface RGB \(expected); last sRGB RGBA: \(String(describing: sampledSurface))")
            captureSystemAppearance("OS \(name) step \(index + 1)")
        }

    }

    private func centralSurface(_ app: XCUIApplication) -> [UInt8]? {
        guard let image = app.screenshot().image.cgImage,
              let pixel = image.cropping(to: CGRect(x: CGFloat(image.width / 2), y: CGFloat(image.height / 2), width: 1, height: 1)),
              let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        var rgba = [UInt8](repeating: 0, count: 4)
        let rendered = rgba.withUnsafeMutableBytes { bytes -> Bool in
            guard let station = CGContext(data: bytes.baseAddress, width: 1, height: 1,
                                          bitsPerComponent: 8, bytesPerRow: 4, space: space,
                                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue) else { return false }
            station.draw(pixel, in: CGRect(x: 0, y: 0, width: 1, height: 1))
            return true
        }
        return rendered ? rgba : nil
    }

    private func assertEmptyHome(_ app: XCUIApplication, formFactor: String, phase: String) {
        XCTAssertTrue(app.staticTexts["No stations yet"].firstMatch.waitForExistence(timeout: 30))
        XCTAssertFalse(app.textFields["Pairing code"].exists)
        if formFactor == "tablet" {
            let sidebar = app.buttons["Sidebar"].firstMatch
            XCTAssertTrue(sidebar.waitForExistence(timeout: 30))
            XCTAssertTrue(sidebar.isHittable)
            sidebar.tap()
        }
        XCTAssertTrue(app.buttons["Settings"].firstMatch.waitForExistence(timeout: 30))
        // The Inbox left the shell on 2026-09-13 (#173): no entry may come back.
        XCTAssertFalse(app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Inbox")).firstMatch.exists)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "\(phase) — paired empty Home — \(formFactor)"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
