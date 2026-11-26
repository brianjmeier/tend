import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Tab has a name", () => {
  expect(problemsIn('root = Tabs("Settings", [Tab("", [Text("Under no name")])])').map((problem) => problem.part)).toEqual(["Tab"])
})
