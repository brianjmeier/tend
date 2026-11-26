import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("Says is one sentence, and says something", () => {
  expect(said(inStack('Says("Two gardens growing.")'))).toEqual([])
  expect(said(inStack('Says("")')).length).toBe(1)
})
