import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("an Empty has a title and a sentence", () => {
  expect(problemsIn('root = Empty("Nothing is growing here yet", "Say the word, and I begin.")')).toEqual([])
  expect(problemsIn('root = Empty("Nothing is growing here yet", "")').map((problem) => problem.part)).toEqual(["Empty"])
})
