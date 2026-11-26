import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a ReadField has a name and a value and does nothing", () => {
  expect(problemsIn('root = ReadField("Started from", "The lead template")')).toEqual([])
  expect(problemsIn('root = ReadField("Started from", "")').map((problem) => problem.part)).toEqual(["ReadField"])
})
