import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Text has words", () => {
  expect(problemsIn('root = Text("")').map((problem) => problem.part)).toEqual(["Text"])
})
