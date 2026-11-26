import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Column has a name and holds any part", () => {
  expect(problemsIn('root = Column("Doing", [Card([Text("A card")]), Text("Loose words")])')).toEqual([])
  expect(problemsIn('root = Column("", [])').map((problem) => problem.part)).toEqual(["Column"])
})
