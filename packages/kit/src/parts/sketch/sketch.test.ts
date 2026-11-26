import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Sketch holds only Comments", () => {
  expect(problemsIn('root = Sketch("One question", [Comment("The box", 50, 50, [], @Do("box"))])')).toEqual([])
  expect(problemsIn('root = Sketch("One question", [Text("A note")])').map((problem) => problem.message)).toEqual(["holds only Comment, so the Text put in it is left out"])
})
