import XCTest

private func stage(_ name: StaticString) {
  let now = Int(Date().timeIntervalSince1970)
  FileHandle.standardError.write(Data("TEND_PAIR_STAGE \(name) at \(now)\n".utf8))
}

private final class Completion: NSObject, XCTestObservation {
  func testCaseDidFinish(_ testCase: XCTestCase) {
    if testCase is PairingTests && testCase.testRun?.hasSucceeded == true { stage("case-passed") }
  }
}

final class PairingTests: XCTestCase {
  override class func setUp() {
    super.setUp()
    XCTestObservationCenter.shared.addTestObserver(Completion())
  }

  override func record(_ issue: XCTIssue) {
    let reason = issue.compactDescription.lowercased()
    if reason.contains("keyboard focus") { stage("keyboard-focus-error") }
    else if reason.contains("synthesize") { stage("synthesis-error") }
    else if reason.contains("keyboard") { stage("keyboard-error") }
    else if reason.contains("element") { stage("element-error") }
    else { stage("automation-error") }
    super.record(issue)
  }

  func testRunnerReady() {
    stage("runner-started")
    continueAfterFailure = false
    XCTAssertNil(ProcessInfo.processInfo.environment["TEND_TEST_LINK"].map { _ in true })
    let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    XCTAssertTrue(system.wait(for: .runningForeground, timeout: 20))
    stage("runner-ready")
  }

  private func fieldCondition(_ field: XCUIElement, _ condition: @escaping (XCUIElement) -> Bool) -> XCTNSPredicateExpectation {
    XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in condition(field) }, object: nil)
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
    let deadline = ProcessInfo.processInfo.systemUptime + 20
    let ready = fieldCondition(field) { $0.exists && $0.isEnabled && $0.isHittable }
    XCTAssertTrue(XCTWaiter.wait(for: [ready], timeout: 20) == .completed)
    stage("field-found")
    let placeholder = field.placeholderValue
    field.tap()
    stage("field-tapped")
    let keyboard = app.keyboards.firstMatch
    let key = keyboard.keys.firstMatch
    var readiness = PairingReadiness.waitingForFocus
    let canType = fieldCondition(field) {
      let focused = $0.exists && $0.hasFocus
      let shown = focused && keyboard.exists && !keyboard.frame.intersection(app.frame).isEmpty
      let enabled = shown && key.exists && key.isEnabled
      readiness = PairingReadiness(focused: focused, keyboard: shown, key: enabled)
      return readiness == .ready
    }
    let left = deadline - ProcessInfo.processInfo.systemUptime
    guard left > 0, XCTWaiter.wait(for: [canType], timeout: left) == .completed,
      ProcessInfo.processInfo.systemUptime <= deadline else {
      switch readiness {
      case .waitingForFocus: stage("focus-missing")
      case .waitingForKeyboard: stage("keyboard-unreported")
      case .waitingForKey: stage("keyboard-no-key")
      case .ready: stage("readiness-expired")
      }
      XCTFail("The pairing field and software keyboard were not ready within the shared deadline")
      return
    }
    stage("focus-ready")
    stage("keyboard-shown")
    stage("typing")
    let input = PairingInput(link, batch: 36)
    var budget = ReadbackBudget()
    var focused = false
    func acknowledged(_ element: XCUIElement) -> Bool {
      let value = element.value as? String
      return input.observe(value == placeholder ? nil : value) != .waiting
    }
    while let part = input.next() {
      if !focused { stage("first-type-started") }
      field.typeText(part)
      if !focused { stage("first-type-returned") }
      if !acknowledged(field) {
        let received = fieldCondition(field, acknowledged)
        let completed = budget.wait(now: { ProcessInfo.processInfo.systemUptime }) { remaining in
          XCTWaiter.wait(for: [received], timeout: remaining) == .completed
        }
        guard completed else {
          stage("input-stalled")
          XCTFail("The pairing field did not acknowledge the latest prefix")
          return
        }
      }
      guard input.state == .accepted else {
        stage("input-mismatch")
        XCTFail("The pairing field changed the supplied text")
        return
      }
      if !focused {
        focused = true
        stage("first-character")
      }
    }
    guard input.complete, field.value as? String == link else {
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
