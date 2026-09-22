import { describe, expect, test } from "bun:test"

import { peekMoveAt, peekRestFor, type PeekRests } from "./rail-peek"

const railWidth = 84
const columnWidth = 244

describe("what a pointer on the folded rail asks for", () => {
  test("only the narrow window edge opens the peek", () => {
    expect(peekMoveAt(42, { columnWidth, peeking: false })).toBe("hold")
    expect(peekMoveAt(0, { columnWidth, peeking: false })).toBe("open")
    expect(peekMoveAt(5, { columnWidth, peeking: false })).toBe("open")
    expect(peekMoveAt(6, { columnWidth, peeking: false })).toBe("hold")
  })

  test("past the rail's edge with nothing out it holds", () => {
    expect(peekMoveAt(railWidth, { columnWidth, peeking: false })).toBe("hold")
    expect(peekMoveAt(500, { columnWidth, peeking: false })).toBe("hold")
  })

  test("while out, the rail's own band and the column under the hand hold it", () => {
    expect(peekMoveAt(42, { columnWidth, peeking: true })).toBe("hold")
    expect(peekMoveAt(railWidth, { columnWidth, peeking: true })).toBe("hold")
    expect(peekMoveAt(columnWidth - 1, { columnWidth, peeking: true })).toBe("hold")
  })

  test("past the column's right edge, out gives it back", () => {
    expect(peekMoveAt(columnWidth, { columnWidth, peeking: true })).toBe("close")
    expect(peekMoveAt(900, { columnWidth, peeking: true })).toBe("close")
  })

  test("a pointer outside the window cannot open or hold a peek", () => {
    expect(peekMoveAt(-20, { columnWidth, peeking: false })).toBe("hold")
    expect(peekMoveAt(-20, { columnWidth, peeking: true })).toBe("close")
  })
})

describe("what a move does to the rests already standing", () => {
  const noRests: PeekRests = { open: null, close: null }
  const dwellStanding: PeekRests = { open: 1, close: null }
  const graceStanding: PeekRests = { open: null, close: 1 }

  test("a hand that goes on moving out over the stage is still the hand that left", () => {
    expect(peekRestFor("close", noRests)).toBe("close")
    expect(peekRestFor("close", graceStanding)).toBe("keep")
  })

  test("a hand resting on the rail with a tremor is still resting", () => {
    expect(peekRestFor("open", noRests)).toBe("open")
    expect(peekRestFor("open", dwellStanding)).toBe("keep")
  })

  test("each rest answers for its own move alone", () => {
    expect(peekRestFor("open", graceStanding)).toBe("open")
    expect(peekRestFor("close", dwellStanding)).toBe("close")
  })

  test("a hold with either rest standing drops them both", () => {
    expect(peekRestFor("hold", dwellStanding)).toBe("clear")
    expect(peekRestFor("hold", graceStanding)).toBe("clear")
  })

  test("a hold with nothing standing changes nothing", () => {
    expect(peekRestFor("hold", noRests)).toBe("keep")
  })

  test("a close arms once and every move out after it keeps the rest", () => {
    expect(peekRestFor("close", noRests)).toBe("close")
    const armed: PeekRests = { open: null, close: 1 }
    expect(peekRestFor("close", armed)).toBe("keep")
    expect(peekRestFor("close", armed)).toBe("keep")
    expect(peekRestFor("close", armed)).toBe("keep")
    expect(peekRestFor("close", armed)).toBe("keep")
    expect(peekRestFor("hold", armed)).toBe("clear")
  })
})
