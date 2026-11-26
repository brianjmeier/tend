import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Hold names its holder, what it holds and why, and both its presses only @Do", () => {
  expect(problemsIn('root = Hold("t-pale-rush", "the migration", "It drops a column.", @Do("lift"), @Do("keep"))')).toEqual([])
  expect(problemsIn('root = Hold("t-pale-rush", "the migration", "", @Do("lift"), @Do("keep"))').map((problem) => problem.part)).toEqual(["Hold"])
  expect(problemsIn('root = Hold("t-pale-rush", "the migration", "It drops a column.", @OpenUrl("https://example.com"), @Do("keep"))').map((problem) => problem.part)).toEqual(["Hold"])
})
