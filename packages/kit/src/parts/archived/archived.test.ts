import { expect, test } from "bun:test"

import { said, saidShipped } from "../../said"
import { inStack } from "../../test-support/stack"

test("Archived is drawn under the title it is given, and a title is required", () => {
  expect(saidShipped(inStack('Archived("Archive")'))).toEqual([])
  expect(saidShipped(inStack("Archived()")).length).toBe(1)
})
