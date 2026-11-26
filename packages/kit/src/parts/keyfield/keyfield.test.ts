import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a KeyField names its keys", () => {
  expect(problemsIn('root = KeyField("Jump", "⌘K", @Do("jump"))')).toEqual([])
  expect(problemsIn('root = KeyField("Jump", "", @Do("jump"))').map((problem) => problem.part)).toEqual(["KeyField"])
})
