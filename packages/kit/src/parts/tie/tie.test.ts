import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Tie says why and names the garden it points at", () => {
  expect(problemsIn('root = Tie("waits for it to land", "t-reed")')).toEqual([])
  expect(problemsIn('root = Tie("", "t-reed")').map((problem) => problem.part)).toEqual(["Tie"])
  expect(problemsIn('root = Tie("waits for it to land", "")').map((problem) => problem.part)).toEqual(["Tie"])
})
