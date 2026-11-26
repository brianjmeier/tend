import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Comment is pinned inside its Sketch, in percent", () => {
  expect(problemsIn('root = Comment("The box", 0, 100, [["You", "Here?"]], @Do("box"))')).toEqual([])
  expect(problemsIn('root = Comment("The box", 120, 50, [], @Do("box"))').map((problem) => problem.part)).toEqual(["Comment"])
})
