import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a Card holds any part, a Board too", () => {
  expect(said(inStack('Card([Title("Inside"), Board("Work", [Column("Doing", [])])])'))).toEqual([])
})
