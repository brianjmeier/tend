import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a Decision names the ask it answers", () => {
  expect(said(inStack('Decision("ask-cap")'))).toEqual([])
  expect(said(inStack('Decision("")')).length).toBe(1)
})
