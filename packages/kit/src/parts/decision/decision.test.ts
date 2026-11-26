import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a Decision names the ask it answers", () => {
  expect(said(inStack('Decision("ask-cap")'))).toEqual([])
  expect(said(inStack('Decision("")')).length).toBe(1)
})
