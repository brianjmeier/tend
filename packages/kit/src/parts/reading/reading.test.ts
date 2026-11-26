import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Reading has a name, a value and a note, with where it has been or nothing", () => {
  expect(problemsIn('root = Reading("Payment queue", "12 waiting", "Drains in under a minute", [2, 4, 3, 6])')).toEqual([])
  expect(problemsIn('root = Reading("Builders working", "24", "Six per batch", [])')).toEqual([])
  expect(problemsIn('root = Reading("", "24", "Six per batch", [])').map((problem) => problem.part)).toEqual(["Reading"])
})
