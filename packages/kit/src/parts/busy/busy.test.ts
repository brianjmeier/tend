import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Busy says what it is waiting on, with up to three lines still to come", () => {
  expect(problemsIn('root = Busy("Reading 340 services", 3)')).toEqual([])
  expect(problemsIn('root = Busy("Reading 340 services", 0)')).toEqual([])
  expect(problemsIn('root = Busy("Reading 340 services", 4)').map((problem) => problem.part)).toEqual(["Busy"])
  expect(problemsIn('root = Busy("", 1)').map((problem) => problem.part)).toEqual(["Busy"])
})
