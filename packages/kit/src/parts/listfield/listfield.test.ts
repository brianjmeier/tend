import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a ListField may start empty", () => {
  expect(problemsIn('root = ListField("Programs", [], ["Claude Code", "Pi"], @Do("programs"))')).toEqual([])
})
