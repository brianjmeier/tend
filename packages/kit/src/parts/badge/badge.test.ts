import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Badge takes only the tones the kit draws", () => {
  expect(problemsIn('root = Badge("Late", "red")').map((problem) => problem.part)).toEqual(["Badge"])
})
