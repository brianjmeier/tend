import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Terminal has a name over its lines, which may be none yet", () => {
  expect(problemsIn('root = Terminal("Replaying Tuesday", ["$ replay", ""])')).toEqual([])
  expect(problemsIn('root = Terminal("Replaying Tuesday", [])')).toEqual([])
  expect(problemsIn('root = Terminal("", [])').map((problem) => problem.part)).toEqual(["Terminal"])
})
