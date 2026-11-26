import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("Machines are shown as a line or as a list, and nothing else", () => {
  expect(problemsIn('root = Machines("line")')).toEqual([])
  expect(problemsIn('root = Machines("list")')).toEqual([])
  expect(problemsIn('root = Machines("grid")').map((problem) => problem.part)).toEqual(["Machines"])
})
