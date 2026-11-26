import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a NumberField counts whole numbers in a unit", () => {
  expect(problemsIn('root = NumberField("Budget", 40, 0, 1000, "dollars", @Do("budget"))')).toEqual([])
  expect(problemsIn('root = NumberField("Budget", 40.5, 0, 1000, "dollars", @Do("budget"))').map((problem) => problem.part)).toEqual(["NumberField"])
  expect(problemsIn('root = NumberField("Budget", 40, 0, 1000, "", @Do("budget"))').map((problem) => problem.part)).toEqual(["NumberField"])
})
