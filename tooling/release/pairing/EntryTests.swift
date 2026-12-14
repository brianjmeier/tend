import XCTest

final class EntryTests: XCTestCase {
  func testTypingNeedsFocusAndAnOnscreenKeyInTheSameObservation() {
    XCTAssertEqual(PairingReadiness(focused: true, keyboard: false, key: false), .waitingForKeyboard)
    XCTAssertEqual(PairingReadiness(focused: false, keyboard: true, key: true), .waitingForFocus)
    XCTAssertEqual(PairingReadiness(focused: true, keyboard: false, key: true), .waitingForKeyboard)
    XCTAssertEqual(PairingReadiness(focused: true, keyboard: true, key: false), .waitingForKey)
    XCTAssertEqual(PairingReadiness(focused: true, keyboard: true, key: true), .ready)
  }

  func testDelayedAndPartialReadbackCannotAdvanceOrDuplicateText() {
    let entry = PairingInput("abcdefghi", batch: 4)
    XCTAssertEqual(entry.next(), "a")
    XCTAssertNil(entry.next())
    XCTAssertEqual(entry.observe(nil), .waiting)
    XCTAssertEqual(entry.observe(""), .waiting)
    XCTAssertEqual(entry.observe("a"), .accepted)
    XCTAssertEqual(entry.next(), "bcde")
    XCTAssertEqual(entry.observe("a"), .waiting)
    XCTAssertEqual(entry.observe("abc"), .waiting)
    XCTAssertNil(entry.next())
    XCTAssertFalse(entry.complete)
    XCTAssertEqual(entry.observe("abcde"), .accepted)
    XCTAssertEqual(entry.next(), "fghi")
    XCTAssertEqual(entry.observe("abcdefghi"), .accepted)
    XCTAssertTrue(entry.complete)
    XCTAssertNil(entry.next())
  }

  func testMutatedOrOverlongReadbackStopsEntryPermanently() {
    for wrong in ["aZ", "abce", "abcde", "bcd"] {
      let entry = PairingInput("abcdef", batch: 3)
      XCTAssertEqual(entry.next(), "a")
      XCTAssertEqual(entry.observe("a"), .accepted)
      XCTAssertEqual(entry.next(), "bcd")
      XCTAssertEqual(entry.observe(wrong), .mismatch)
      XCTAssertEqual(entry.observe("abcd"), .mismatch)
      XCTAssertNil(entry.next())
      XCTAssertFalse(entry.complete)
    }
  }

  func testOnlyPartialReadbackConsumesTheWaitBudget() {
    var seconds = 0.0
    var budget = ReadbackBudget()
    var waits: [Double] = []
    func typeAndWait(_ stall: Double) -> Bool {
      seconds += 30
      return budget.wait(now: { seconds }) { remaining in
        waits.append(remaining)
        seconds += stall
        return stall < remaining
      }
    }
    XCTAssertTrue(typeAndWait(6))
    XCTAssertTrue(typeAndWait(3))
    XCTAssertFalse(typeAndWait(11))
    XCTAssertFalse(typeAndWait(1))
    XCTAssertEqual(waits, [20, 14, 11])
  }

  func testFinalShortBatchAndExactByteComparison() {
    let entry = PairingInput("a12345", batch: 4)
    var typed = ""
    while let part = entry.next() {
      typed += part
      XCTAssertEqual(entry.observe(typed), .accepted)
    }
    XCTAssertEqual(typed, "a12345")
    XCTAssertTrue(entry.complete)
    let changed = PairingInput("é", batch: 4)
    _ = changed.next()
    XCTAssertEqual(changed.observe("e\u{301}"), .mismatch)
  }
}
