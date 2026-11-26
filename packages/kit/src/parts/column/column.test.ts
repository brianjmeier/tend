import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a Column has a name and holds any part", () => {
  expect(said(inStack('Column("Doing", [Card([Text("A card")]), Text("Loose words")])'))).toEqual([])
  expect(said(inStack('Column("", [])')).map((one) => one.split(":")[0])).toEqual(["root Column"])
})
