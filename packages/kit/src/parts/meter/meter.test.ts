import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Meter counts whole steps toward at least one", () => {
  expect(problemsIn('root = Meter("11 of 12 checks green", 11, 12)')).toEqual([])
  expect(problemsIn('root = Meter("Nothing to count", 0, 0)').map((problem) => problem.part)).toEqual(["Meter"])
  expect(problemsIn('root = Meter("Back to front", -1, 12)').map((problem) => problem.part)).toEqual(["Meter"])
  expect(problemsIn('root = Meter("Half a check", 1.5, 12)').map((problem) => problem.part)).toEqual(["Meter"])
})
