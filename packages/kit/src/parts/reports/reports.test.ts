import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("Reports are drawn under the title they are given, and a title is required", () => {
  expect(said(inStack('Reports("Health")'))).toEqual([])
  expect(said(inStack("Reports()")).length).toBe(1)
})
