import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Title of the wrong kind is named with the part it belongs to", () => {
  expect(problemsIn('root = Stack("stack", [Title(3), Text("Still here")])').map((problem) => problem.part)).toEqual(["Title"])
})
