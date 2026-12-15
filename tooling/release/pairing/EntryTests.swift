import XCTest

final class EntryTests: XCTestCase {
  func testSlowPairingAndTerminalOutcomes() {
    var elapsed = 0.0
    func board(after delay: TimeInterval, refused: Bool = false) -> BoardArrival {
      elapsed = 0
      return waitForBoard(now: { elapsed }, visibleWithin: {
        elapsed += $0
        return elapsed >= delay
      }, refused: { refused })
    }
    XCTAssertEqual(board(after: 25), .visible)
    XCTAssertEqual(board(after: 25, refused: true), .refused)
    XCTAssertLessThan(elapsed, 15)
    XCTAssertEqual(board(after: 120), .timedOut)
    XCTAssertEqual(elapsed, 75)
  }

  private let fixture = "tend://pair?relay=http%3A%2F%2F127.0.0.1%3A12345&route=local&code=ABCDEFG2&seal=test"

  func testOnlyTheExactDisplayedCodeMatches() throws {
    let offer = try XCTUnwrap(PairingInput(fixture))
    XCTAssertTrue(offer.url.absoluteString.utf8.elementsEqual(fixture.utf8))
    XCTAssertTrue(offer.matches(["Code", "ABCDEFG2"]))
    for other in [[], ["ABCDEFG"], ["XABCDEFG2"], ["abcdefg2"], ["ABCDEFG2 "], ["ABCDEFG3"]] {
      XCTAssertFalse(offer.matches(other))
    }
  }

  func testOnlyUnambiguousLocalPairingLinksMayBeOpened() {
    for (before, after) in [
      ("tend:", "https:"), ("//pair?", "//open?"), ("127.0.0.1", "example.com"),
      ("12345", "0"), ("ABCDEFG2", "BAD"), ("&seal=test", ""), ("route=local", "route="),
    ] {
      XCTAssertNil(PairingInput(fixture.replacingOccurrences(of: before, with: after)))
    }
    XCTAssertNil(PairingInput(fixture + "&code=ABCDEFG2"))
  }
}
