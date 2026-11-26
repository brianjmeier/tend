import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Piece names its work and its Tendy, may have no reference and no checks, and holds Ties and Holds", () => {
  expect(problemsIn('root = Piece("Rate limiter", "t-reed", "Carrying it to main.", "#482", 11, 12, [Tie("waits for it", "t-moss")])')).toEqual([])
  expect(problemsIn('root = Piece("Rate limiter", "t-reed", "Written.", "", 0, 0, [])')).toEqual([])
  expect(problemsIn('root = Piece("Rate limiter", "t-reed", "Written.", "", -1, 0, [])').map((problem) => problem.part)).toEqual(["Piece"])
  expect(problemsIn('root = Piece("Rate limiter", "t-reed", "Written.", "", 0, 0, [Text("Loose")])').map((problem) => problem.message)).toEqual(["holds only Tie, Hold, so the Text put in it is left out"])
})
