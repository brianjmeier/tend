import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Record says what happened and when, with its references or none", () => {
  expect(problemsIn('root = Record("Currency rounding audit landed on main", "10:42", ["#479"])')).toEqual([])
  expect(problemsIn('root = Record("Started watching", "19:00", [])')).toEqual([])
  expect(problemsIn('root = Record("Started watching", "", [])').map((problem) => problem.part)).toEqual(["Record"])
})
