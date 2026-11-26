import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a Sketch holds only Comments", () => {
  expect(said(inStack('Sketch("One question", [Comment("The box", 50, 50, [], @Do("box"))])'))).toEqual([])
  expect(said(inStack('Sketch("One question", [Text("A note")])'))).toEqual(["In root, Sketch holds only Comment, so the Text put in it is left out"])
})
