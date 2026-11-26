import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Board holds only Columns", () => {
  expect(problemsIn('root = Board("Work", [Card([Text("Loose")])])').map((problem) => problem.part)).toContain("Board")
})
