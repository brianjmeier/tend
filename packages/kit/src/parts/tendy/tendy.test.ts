import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a Tendy holds nothing and is told nothing", () => {
  expect(said(inStack("Tendy()"))).toEqual([])
  expect(said(inStack('Tendy("on", "on", [])')).length).toBe(1)
})
