import XCTest

final class PairingTests: XCTestCase {
  private func stage(_ name: StaticString) {
    FileHandle.standardError.write(Data("TEND_PAIR_STAGE \(name)\n".utf8))
  }

  func testRunnerReady() {
    stage("runner-started")
    continueAfterFailure = false
    XCTAssertNil(ProcessInfo.processInfo.environment["TEND_TEST_LINK"].map { _ in true })
    let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    XCTAssertTrue(system.wait(for: .runningForeground, timeout: 20))
    stage("runner-ready")
  }

  func testAcceptOnePairing() throws {
    stage("test-entered")
    continueAfterFailure = false
    let link = try XCTUnwrap(ProcessInfo.processInfo.environment["TEND_TEST_LINK"])
    let app = XCUIApplication(bundleIdentifier: "dev.tend.window")
    let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    addTeardownBlock {
      if system.alerts.firstMatch.exists { self.stage("system-alert") }
      if app.alerts.firstMatch.exists { self.stage("app-alert") }
    }
    stage("activating")
    app.activate()
    stage("app-active")
    let page = app.webViews.firstMatch
    let pairingInput = NSPredicate(format: "placeholderValue BEGINSWITH %@ OR label CONTAINS[c] %@", "tend://pair", "pairing link")
    let field = page.textFields.matching(pairingInput).firstMatch
    XCTAssertTrue(field.waitForExistence(timeout: 20))
    stage("field-found")
    field.tap()
    stage("typing")
    field.typeText(link)
    guard field.value as? String == link else {
      stage("input-mismatch")
      XCTFail("The pairing input did not preserve the supplied link")
      return
    }
    stage("input-verified")
    let submit = app.buttons["Pair"].firstMatch
    XCTAssertTrue(submit.waitForExistence(timeout: 10))
    submit.tap()
    stage("submitted")
    let pair = app.buttons["Pair with the computer"].firstMatch
    XCTAssertTrue(pair.waitForExistence(timeout: 15))
    stage("offer-visible")
    pair.tap()
    stage("confirmed")
    XCTAssertTrue(pair.waitForNonExistence(timeout: 8))
    stage("offer-dismissed")
    let title = NSPredicate(format: "label CONTAINS[c] %@", "Amber Grove")
    let originalGarden = page.descendants(matching: .any).matching(title).firstMatch
    XCTAssertTrue(originalGarden.waitForExistence(timeout: 15))
    stage("original-board")
  }
}
