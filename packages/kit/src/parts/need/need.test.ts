import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Need names the ask it shows, and only by name", () => {
  expect(problemsIn('root = Need("ask-cap")')).toEqual([])
  expect(problemsIn('root = Need("")').map((problem) => problem.part)).toEqual(["Need"])
  expect(problemsIn("root = Need(3)").map((problem) => problem.part)).toEqual(["Need"])
})
