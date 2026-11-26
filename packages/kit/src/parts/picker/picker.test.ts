import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a Picker may start with nothing picked", () => {
  expect(said(inStack('Picker("Role", "", ["Builder"], @Do("role"))'))).toEqual([])
})
