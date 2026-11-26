import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Section has a name", () => {
  expect(problemsIn('root = Section("", "stack", [Text("Under no name")])').map((problem) => problem.part)).toEqual(["Section"])
})
