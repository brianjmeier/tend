import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a Tendy says whether it can be talked to, whether it offers Start a Tendy, and what it holds", () => {
  expect(said(inStack('Tendy("on", "on", [Next("Tend")])', 'Tendy("off", "off", [])'))).toEqual([])
  expect(said(inStack('Tendy("loud", "on", [])')).length).toBe(1)
  expect(said(inStack('Tendy("on", "on")')).length).toBe(1)
})
