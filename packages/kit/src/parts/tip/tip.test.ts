import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Tip names a glyph the kit has", () => {
  expect(problemsIn('root = Tip("Billing rewrite", "leaf")')).toEqual([])
  expect(problemsIn('root = Tip("Billing rewrite", "sprout")').map((problem) => problem.part)).toEqual(["Tip"])
  expect(problemsIn('root = Tip("", "leaf")').map((problem) => problem.part)).toEqual(["Tip"])
})
