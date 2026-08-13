import { describe, expect, test } from "bun:test"

import { applyCardOrder, reorderedKeys } from "./card-order"

const itself = (key: string) => key

describe("the order, as a sort", () => {
  const items = ["a", "b", "c"]

  test("no order at all leaves the draw exactly as it stands", () => {
    expect(applyCardOrder(items, itself, undefined)).toBe(items)
    expect(applyCardOrder(items, itself, [])).toBe(items)
  })

  test("the named keys stand first, in the order they were named", () => {
    expect(applyCardOrder(items, itself, ["c", "a", "b"])).toEqual([
      "c",
      "a",
      "b",
    ])
  })

  test("a key the order does not name follows, in the order it was drawn", () => {
    expect(applyCardOrder(["a", "b", "new"], itself, ["b", "a"])).toEqual([
      "b",
      "a",
      "new",
    ])
    expect(applyCardOrder(["new-1", "a", "new-2"], itself, ["a"])).toEqual([
      "a",
      "new-1",
      "new-2",
    ])
  })

  test("an order that changes nothing answers the very same array", () => {
    expect(applyCardOrder(items, itself, ["a", "b", "c"])).toBe(items)
  })
})

describe("the same sort inside a drawn section", () => {
  /* A row the order may not move answers no key: the context placed it, and
     a person dragging their session cards does not get to move it. */
  type Row = { readonly session?: string; readonly object?: string }
  const keyOf = (row: Row) => row.session
  const rows: readonly Row[] = [
    { object: "an object row" },
    { session: "sess-a" },
    { object: "another object row" },
    { session: "sess-b" },
    { session: "sess-c" },
  ]

  test("the session cards swap among the slots they already occupy", () => {
    expect(applyCardOrder(rows, keyOf, ["sess-c", "sess-b", "sess-a"])).toEqual([
      { object: "an object row" },
      { session: "sess-c" },
      { object: "another object row" },
      { session: "sess-b" },
      { session: "sess-a" },
    ])
  })

  test("a session the order does not name follows the ones it does", () => {
    expect(applyCardOrder(rows, keyOf, ["sess-c"])).toEqual([
      { object: "an object row" },
      { session: "sess-c" },
      { object: "another object row" },
      { session: "sess-a" },
      { session: "sess-b" },
    ])
  })

  test("one movable row is nothing to reorder", () => {
    const single: readonly Row[] = [{ object: "row" }, { session: "sess-a" }]
    expect(applyCardOrder(single, keyOf, ["sess-a"])).toBe(single)
  })
})

describe("where a dropped card lands", () => {
  test("it takes the slot of the card it was dropped on", () => {
    expect(reorderedKeys(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"])
    expect(reorderedKeys(["a", "b", "c"], "a", "c")).toEqual(["b", "c", "a"])
  })

  test("a drop on itself, or on a card that is not there, changes nothing", () => {
    expect(reorderedKeys(["a", "b"], "a", "a")).toBeNull()
    expect(reorderedKeys(["a", "b"], "a", "elsewhere")).toBeNull()
    expect(reorderedKeys(["a", "b"], "elsewhere", "a")).toBeNull()
  })
})
