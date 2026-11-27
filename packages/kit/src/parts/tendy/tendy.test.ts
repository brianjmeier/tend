import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a Tendy says whether it can be talked to, and nothing else", () => {
  expect(said(inStack('Tendy("on")', 'Tendy("off")'))).toEqual([])
  expect(said(inStack('Tendy("loud")')).length).toBe(1)
})
