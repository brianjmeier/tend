import XCTest

final class PairingTests: XCTestCase {
  func testAcceptOnePairing() throws {
    let link = try XCTUnwrap(ProcessInfo.processInfo.environment["TEND_TEST_LINK"])
    let app = XCUIApplication(bundleIdentifier: "dev.tend.window")
    continueAfterFailure = false
    app.activate()
    let field = app.textFields.firstMatch
    XCTAssertTrue(field.waitForExistence(timeout: 20))
    field.tap()
    field.typeText(link)
    let submit = app.buttons["Pair"].firstMatch
    XCTAssertTrue(submit.waitForExistence(timeout: 10))
    submit.tap()
    let pair = app.buttons["Pair with the computer"].firstMatch
    XCTAssertTrue(pair.waitForExistence(timeout: 15))
    pair.tap()
    XCTAssertTrue(pair.waitForNonExistence(timeout: 8))
    XCTAssertTrue(field.waitForNonExistence(timeout: 15))
  }
}
