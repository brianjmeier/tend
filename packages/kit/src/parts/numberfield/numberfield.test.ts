import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a NumberField counts whole numbers in a unit", () => {
  expect(said(inStack('NumberField("Budget", 40, 0, 1000, "dollars", @Do("budget"))'))).toEqual([])
  expect(said(inStack('NumberField("Budget", 40.5, 0, 1000, "dollars", @Do("budget"))'))).toEqual([expect.stringMatching(/^In root, NumberField /)])
  expect(said(inStack('NumberField("Budget", 40, 0, 1000, "", @Do("budget"))'))).toEqual([expect.stringMatching(/^In root, NumberField /)])
})
