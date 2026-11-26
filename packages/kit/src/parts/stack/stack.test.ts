import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Stack lays out only in the ways the kit draws", () => {
  expect(problemsIn('root = Stack("diagonal", [])').map((problem) => problem.part)).toEqual(["Stack"])
})
