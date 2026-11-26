import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("Says is one sentence, and says something", () => {
  expect(problemsIn('root = Says("Two gardens growing.")')).toEqual([])
  expect(problemsIn('root = Says("")').map((problem) => problem.part)).toEqual(["Says"])
})
