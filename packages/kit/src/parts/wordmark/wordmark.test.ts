import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a Wordmark names its words and one of the kit's glyphs, and holds nothing", () => {
  expect(said(inStack('Wordmark("Tend", "leaf")'))).toEqual([])
  expect(said(inStack('Wordmark("", "leaf")')).length).toBe(1)
  expect(said(inStack('Wordmark("Tend", "tulip")')).length).toBe(1)
})
