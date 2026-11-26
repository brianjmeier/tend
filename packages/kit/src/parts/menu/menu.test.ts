import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Menu holds the presses to pick from", () => {
  expect(problemsIn('root = Menu("Program", @Do("close"), [Press("Claude Code", "terminal", @Do("claude code")), Press("Pi", "terminal", @Do("pi"))])')).toEqual([])
})

test("a Menu holds only Press, and has a name", () => {
  expect(problemsIn('root = Menu("Program", @Do("close"), [Text("Claude Code")])').map((problem) => problem.part)).toContain("Menu")
  expect(problemsIn('root = Menu("", @Do("close"), [Press("Pi", "terminal", @Do("pi"))])').map((problem) => problem.part)).toEqual(["Menu"])
})
