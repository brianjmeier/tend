import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a ListField may start empty", () => {
  expect(said(inStack('ListField("Programs", [], ["Claude Code", "Pi"], @Do("programs"))'))).toEqual([])
})
