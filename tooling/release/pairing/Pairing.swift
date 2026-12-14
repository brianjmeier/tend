import XCTest

final class PairingTests: XCTestCase {
  func testAcceptOnePairing() throws {
    let link = try XCTUnwrap(ProcessInfo.processInfo.environment["TEND_TEST_LINK"])
    let app = XCUIApplication(bundleIdentifier: "dev.tend.window")
    continueAfterFailure = false
    app.activate()
    let page = app.webViews.firstMatch
    let pairingInput = NSPredicate(format: "placeholderValue BEGINSWITH %@ OR label CONTAINS[c] %@", "tend://pair", "pairing link")
    let field = page.textFields.matching(pairingInput).firstMatch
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
    let title = NSPredicate(format: "label CONTAINS[c] %@", "Amber Grove")
    let originalGarden = page.descendants(matching: .any).matching(title).firstMatch
    XCTAssertTrue(originalGarden.waitForExistence(timeout: 15))
  }
}
