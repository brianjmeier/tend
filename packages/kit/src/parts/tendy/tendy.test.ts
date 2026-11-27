import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a Tendy says whether it can be talked to and whether it offers Start a Tendy, and nothing else", () => {
  expect(said(inStack('Tendy("on", "on")', 'Tendy("off", "off")'))).toEqual([])
  expect(said(inStack('Tendy("loud", "on")')).length).toBe(1)
  expect(said(inStack('Tendy("on")')).length).toBe(1)
})
