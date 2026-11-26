import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Picker may start with nothing picked", () => {
  expect(problemsIn('root = Picker("Role", "", ["Builder"], @Do("role"))')).toEqual([])
})
