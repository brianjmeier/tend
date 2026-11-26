import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Card holds any part, a Board too", () => {
  expect(problemsIn('root = Card([Title("Inside"), Board("Work", [Column("Doing", [])])])')).toEqual([])
})
