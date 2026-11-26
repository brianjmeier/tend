import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Toast says what happened and the way to take it back", () => {
  expect(problemsIn('root = Toast("Answered: one migration, tonight.", "Take back", "retry", @Do("take back"), @Do("dismiss"))')).toEqual([])
})

test("a Toast with no line, or no word to take it back, is a problem", () => {
  expect(problemsIn('root = Toast("", "Take back", "retry", @Do("take back"), @Do("dismiss"))').map((problem) => problem.part)).toEqual(["Toast"])
  expect(problemsIn('root = Toast("Answered.", "", "retry", @Do("take back"), @Do("dismiss"))').map((problem) => problem.part)).toEqual(["Toast"])
})
