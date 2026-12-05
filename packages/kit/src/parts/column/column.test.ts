import { expect, test } from "bun:test"

import { merged } from "../../merge"
import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a Column has a name and holds any part", () => {
  expect(said(inStack('Column("Doing", [Card([Text("A card")]), Text("Loose words")], "plain")'))).toEqual([])
  expect(said(inStack('Column("", [], "plain")')).map((one) => one.startsWith("In root, Column "))).toEqual([true])
})

test("a Board kept from before Columns took a tone is refused at its next write with the signature naming the tone, and taken once each Column says one", () => {
  const kept = ['root = Stack("stack", [work, note])', 'work = Board("Work", [doing])', 'doing = Column("Doing", [Text("A card")])', 'note = Text("Old")'].join("\n")
  const unrelated = merged(kept, 'note = Text("New")')
  const toned = merged(kept, 'doing = Column("Doing", [Text("A card")], "plain")')
  expect([unrelated.kind === "refused" && unrelated.reasons.some((reason) => reason.includes('tone*: "plain"|"waits"')), toned.kind]).toEqual([true, "described"])
})
