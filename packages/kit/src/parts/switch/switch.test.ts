import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Switch is on or off", () => {
  expect(problemsIn('root = Switch("Starts work by itself", true, @Do("auto"))')).toEqual([])
  expect(problemsIn('root = Switch("Starts work by itself", "on", @Do("auto"))').map((problem) => problem.part)).toEqual(["Switch"])
})
