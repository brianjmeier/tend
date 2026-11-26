import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a File has a path, a size, a line, and two things to do", () => {
  expect(problemsIn('root = File("a.sql", "42 lines", "The new table.", @Do("look"), @Do("keep"))')).toEqual([])
  expect(problemsIn('root = File("a.sql", "42 lines", "The new table.", @Do("look"), @OpenUrl("https://example.com"))').map((problem) => problem.part)).toEqual(["File"])
})
