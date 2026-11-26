import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Label has words", () => {
  expect(problemsIn('root = Label("")').map((problem) => problem.part)).toEqual(["Label"])
})
