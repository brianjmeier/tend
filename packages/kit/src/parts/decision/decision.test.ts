import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Decision names the ask it answers", () => {
  expect(problemsIn('root = Decision("ask-cap")')).toEqual([])
  expect(problemsIn('root = Decision("")').map((problem) => problem.part)).toEqual(["Decision"])
})
