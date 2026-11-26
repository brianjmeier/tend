import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("Machines are shown as a line or as a list, and nothing else", () => {
  expect(said(inStack('Machines("line")', 'Machines("list")'))).toEqual([])
  expect(said(inStack('Machines("grid")')).length).toBe(1)
})
