import XCTest

final class LauncherSmoke: XCTestCase {
    func testFreshLauncher() throws {
        continueAfterFailure = false
        let identifier = try XCTUnwrap(ProcessInfo.processInfo.environment["TEND_QA_BUNDLE_ID"])
        XCTAssertTrue(identifier.hasPrefix("dev.tend.qa."))
        let app = XCUIApplication(bundleIdentifier: identifier)
        // Tauri forwards stderr to unified logging; Xcode's console mirroring loops it back.
        app.launchEnvironment["OS_ACTIVITY_DT_MODE"] = "NO"
        app.launch()
        defer { app.terminate() }
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 30))
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 30))
        XCTAssertTrue(app.textFields["Pairing code"].waitForExistence(timeout: 30))
        XCTAssertTrue(app.buttons["Scan"].exists)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "Fresh isolated Tend launcher"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
