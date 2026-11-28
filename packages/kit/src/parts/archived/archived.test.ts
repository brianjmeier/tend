import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("Archived is drawn under the title it is given, and a title is required", () => {
  expect(said(inStack('Archived("Archive")'))).toEqual([])
  expect(said(inStack("Archived()")).length).toBe(1)
})
