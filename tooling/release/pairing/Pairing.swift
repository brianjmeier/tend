import XCTest

private func stage(_ name: StaticString) {
  let now = Int(Date().timeIntervalSince1970)
  FileHandle.standardError.write(Data("TEND_PAIR_STAGE \(name) at \(now)\n".utf8))
}

private func assertNoSystemAlert(_ system: XCUIApplication) {
  guard !system.alerts.firstMatch.exists else {
    stage("system-alert")
    XCTFail("A system dialog interrupted the upgrade check")
    return
  }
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
    if reason.contains("synthesize") { stage("synthesis-error") }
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
    assertNoSystemAlert(system)
    stage("runner-ready")
  }

  func testAcceptOnePairing() throws {
    stage("test-entered")
    continueAfterFailure = false
    let link = try XCTUnwrap(ProcessInfo.processInfo.environment["TEND_TEST_LINK"])
    let offer = try XCTUnwrap(PairingInput(link))
    stage("link-verified")
    // Host readiness alone does not exercise the simulator's network path.
    let config = URLSessionConfiguration.ephemeral
    config.waitsForConnectivity = true
    config.timeoutIntervalForResource = 20
    let session = URLSession(configuration: config)
    defer { session.invalidateAndCancel() }
    let ready = expectation(description: "The simulator can reach the temporary relay")
    session.dataTask(with: offer.health) { data, response, error in
      defer { ready.fulfill() }
      guard error == nil, (response as? HTTPURLResponse)?.statusCode == 200,
        response?.url == offer.health, let data, PairingInput.ready(data)
      else {
        stage("relay-unavailable")
        XCTFail("The simulator could not verify the temporary relay")
        return
      }
      stage("relay-ready")
    }.resume()
    wait(for: [ready], timeout: 25)
    let app = XCUIApplication(bundleIdentifier: "dev.tend.window")
    let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    func assertNoAlerts() {
      assertNoSystemAlert(system)
      guard !app.alerts.firstMatch.exists else {
        stage("app-alert")
        XCTFail("An app dialog interrupted pairing")
        return
      }
    }
    addTeardownBlock { assertNoAlerts() }
    assertNoAlerts()
    stage("activating")
    app.activate()
    stage("app-active")
    guard #available(iOS 16.4, *) else {
      XCTFail("System URL delivery requires an iOS 16.4 or newer test runtime")
      return
    }
    XCTAssertTrue(app.state == .runningForeground)
    assertNoAlerts()
    func inBackground() -> XCTNSPredicateExpectation {
      XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
        app.state == .runningBackground || app.state == .runningBackgroundSuspended
      }, object: nil)
    }
    XCUIDevice.shared.press(.home)
    XCTAssertTrue(XCTWaiter.wait(for: [inBackground()], timeout: 30) == .completed)
    stage("app-backgrounded")
    assertNoSystemAlert(system)
    XCUIDevice.shared.system.open(offer.url)
    stage("link-returned")
    let deadline = ProcessInfo.processInfo.systemUptime + 15
    var remaining: TimeInterval { max(0, deadline - ProcessInfo.processInfo.systemUptime) }
    XCTAssertTrue(app.wait(for: .runningForeground, timeout: remaining))
    stage("link-foreground")
    assertNoAlerts()

    // The original client drains queued URLs on focus. Its first focus can
    // precede the native open event, so exercise one resume after delivery.
    XCUIDevice.shared.press(.home)
    XCTAssertTrue(XCTWaiter.wait(for: [inBackground()], timeout: remaining) == .completed)
    assertNoSystemAlert(system)
    app.activate()
    XCTAssertTrue(remaining > 0 && app.wait(for: .runningForeground, timeout: remaining))
    stage("offer-resumed")
    assertNoAlerts()
    let page = app.webViews.firstMatch
    let pair = app.buttons["Pair with the computer"].firstMatch
    XCTAssertTrue(remaining > 0 && pair.waitForExistence(timeout: remaining))
    XCTAssertTrue(ProcessInfo.processInfo.systemUptime <= deadline)
    stage("offer-visible")
    // iOS drops a tap while the offer still slides in, and leaves the offer as it
    // was. One that was taken removes the button at once, so it is never repeated.
    var isTaken = false
    for attempt in 1...3 where !isTaken {
      guard app.state == .runningForeground,
        offer.matches(page.staticTexts.allElementsBoundByAccessibilityElement.map { $0.label })
      else {
        stage("code-mismatch")
        XCTFail("Tend did not display the expected pairing code")
        return
      }
      stage("code-confirmed")
      assertNoAlerts()
      XCTAssertTrue(pair.isHittable)
      if attempt > 1 { stage("tap-repeated") }
      pair.tap()
      stage("confirmed")
      isTaken = pair.waitForNonExistence(timeout: 10)
    }
    XCTAssertTrue(isTaken)
    stage("offer-dismissed")
    let title = NSPredicate(format: "label CONTAINS[c] %@", "Amber Grove")
    let originalGarden = page.descendants(matching: .any).matching(title).firstMatch
    let retry = app.buttons["Pair"].firstMatch
    switch waitForBoard(visibleWithin: { originalGarden.waitForExistence(timeout: $0) }, refused: {
      // The manual form stays disabled while pairing and disappears on success.
      retry.exists && retry.isEnabled
    }) {
    case .visible:
      stage("original-board")
    case .refused:
      stage("pair-refused")
      let reason = page.staticTexts.allElementsBoundByAccessibilityElement.map { $0.label }.joined()
      print("TEND_PAIR_REASON \(reason)")
      if reason.contains("cannot reach the relay") { stage("dial-failed") }
      else if reason.contains("not seal") || reason.contains("closed before") { stage("seal-failed") }
      else if reason.contains("not on it") { stage("route-away") }
      else if reason.contains("refused the pairing") { stage("code-refused") }
      XCTFail("Pairing returned to the manual form")
    case .timedOut:
      stage("board-timeout")
      XCTFail("The original board did not appear")
    }
  }
}
