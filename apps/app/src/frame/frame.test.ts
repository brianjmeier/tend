import { expect, test } from "bun:test"

import { problemsIn } from "../../../../packages/kit/src/check"
import { FRAME } from "./frame"

test("Tend's own frame is a description the kit draws whole", () => {
  expect(problemsIn(FRAME)).toEqual([])
})
