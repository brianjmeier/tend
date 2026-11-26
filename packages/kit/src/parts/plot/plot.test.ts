import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Plot names its Tendy and holds nothing but Ties", () => {
  expect(problemsIn('root = Plot("t-moss", [])')).toEqual([])
  expect(problemsIn('root = Plot("", [])').map((problem) => problem.part)).toEqual(["Plot"])
  expect(problemsIn('root = Plot("t-moss", [Text("Loose")])').map((problem) => problem.message)).toEqual(["holds only Tie, so the Text put in it is left out"])
})
