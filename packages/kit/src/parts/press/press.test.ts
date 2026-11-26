import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Press without its glyph is a problem, and so is a Press without a word", () => {
  expect(problemsIn('root = Stack("stack", [Press("Open")])').map((problem) => problem.part)).toContain("Press")
  expect(problemsIn('root = Stack("stack", [Press("", "plus", @Do("open"))])').map((problem) => problem.part)).toContain("Press")
})
