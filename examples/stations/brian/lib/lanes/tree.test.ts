import { describe, expect, test } from "bun:test"

import { countOf, flatten, forestOf } from "./tree"

type Row = { id: string; parent: string | null; plate: string }
const row = (id: string, parent: string | null = null, plate = "now"): Row => ({ id, parent, plate })
const kinship = { keyOf: (r: Row) => r.id, parentOf: (r: Row) => r.parent }

describe("rows nested under the row they belong to", () => {
  test("a child sits under its parent, in the rows' order; a child whose parent is not listed is a root of its own", () => {
    const forest = forestOf([row("b", "a"), row("a"), row("c", "a"), row("d", "zz")], kinship)
    expect(forest.map((node) => node.row.id)).toEqual(["a", "d"])
    expect(forest[0]!.children.map((node) => node.row.id)).toEqual(["b", "c"])
    expect(flatten(forest).map((r) => r.id)).toEqual(["a", "b", "c", "d"])
  })

  test("a count answers a question over every row of the forest, nested or not", () => {
    const forest = forestOf([row("a"), row("b", "a", "later"), row("c", "b")], kinship)
    expect(countOf(forest)).toBe(3)
    expect(countOf(forest, (r) => r.plate === "now")).toBe(2)
  })
})
