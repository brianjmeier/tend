import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Sheet holds any part and says what closing it does", () => {
  expect(problemsIn('root = Sheet("Invoice totals", @Do("close"), [Title("Which ledger?"), Press("Keep it", "check", @Do("keep"))])')).toEqual([])
})

test("a Sheet has a name, and closing it does only @Do", () => {
  expect(problemsIn('root = Sheet("", @Do("close"), [Text("Inside")])').map((problem) => problem.part)).toEqual(["Sheet"])
  expect(problemsIn('root = Sheet("Invoice totals", @ToAssistant("hi"), [Text("Inside")])').map((problem) => problem.part)).toEqual(["Sheet"])
})
