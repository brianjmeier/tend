import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a Steps takes nothing and holds nothing", () => {
  expect(said(inStack("Steps()"))).toEqual([])
})
