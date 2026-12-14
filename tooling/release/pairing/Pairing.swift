import XCTest

private func stage(_ name: StaticString) {
  let now = Int(Date().timeIntervalSince1970)
  FileHandle.standardError.write(Data("TEND_PAIR_STAGE \(name) at \(now)\n".utf8))
}

private final class Completion: NSObject, XCTestObservation {
  func testCaseDidFinish(_ testCase: XCTestCase) {
    if testCase.testRun?.hasSucceeded == true { stage("case-passed") }
  }
}

final class PairingTests: XCTestCase {
  override class func setUp() {
    super.setUp()
    XCTestObservationCenter.shared.addTestObserver(Completion())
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
      if system.alerts.firstMatch.exists { stage("system-alert") }
      if app.alerts.firstMatch.exists { stage("app-alert") }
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
