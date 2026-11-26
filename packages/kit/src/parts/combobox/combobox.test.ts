import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Combobox holds the presses to pick from", () => {
  expect(problemsIn('root = Combobox("Program", @Do("close"), [Press("Claude Code", "terminal", @Do("claude code")), Press("Pi", "terminal", @Do("pi"))])')).toEqual([])
})

test("a Combobox holds only Press, and has a name", () => {
  expect(problemsIn('root = Combobox("Program", @Do("close"), [Text("Claude Code")])').map((problem) => problem.part)).toContain("Combobox")
  expect(problemsIn('root = Combobox("", @Do("close"), [Press("Pi", "terminal", @Do("pi"))])').map((problem) => problem.part)).toEqual(["Combobox"])
})
