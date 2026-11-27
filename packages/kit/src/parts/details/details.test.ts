import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a Details is named by its words and holds nothing", () => {
  expect(said(inStack('Details("About moss")'))).toEqual([])
  expect(said(inStack('Details("")')).length).toBe(1)
})
