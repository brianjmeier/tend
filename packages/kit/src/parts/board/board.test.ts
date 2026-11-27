import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a Board holds only Columns, and says so for anything else put in it", () => {
  expect(said(inStack('Board("Work", [Column("Doing", []), Card([Text("Loose")])])'))).toEqual(["In root, Board holds only Column, so the Card put in it is left out"])
})
