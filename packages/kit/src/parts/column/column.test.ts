import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a Column has a name and holds any part", () => {
  expect(said(inStack('Column("Doing", [Card([Text("A card")]), Text("Loose words")])'))).toEqual([])
  expect(said(inStack('Column("", [])')).map((one) => one.startsWith("In root, Column "))).toEqual([true])
})
