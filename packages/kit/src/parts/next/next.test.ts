import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a Next is named by its word and holds nothing", () => {
  expect(said(inStack('Next("Next that needs you")'))).toEqual([])
  expect(said(inStack('Next("")')).length).toBe(1)
})
