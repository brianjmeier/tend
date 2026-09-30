import { describe, expect, test } from "bun:test"

import {
  applyCardOrder,
  rememberedCardOrder,
  reorderedKeys,
} from "./card-order"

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
  /* A row the order may not move answers no key: the station placed it, and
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

describe("the standing a region's cards keep", () => {
  const awake = (id: string) => ({ id, alive: true })
  const resting = (id: string) => ({ id, alive: false })

  test("a region met for the first time stands the living before the resting", () => {
    expect(
      rememberedCardOrder(
        [resting("a"), awake("b"), resting("c"), awake("d")],
        undefined,
      ),
    ).toEqual(["b", "d", "a", "c"])
  })

  test("a remembered card never moves for waking or resting", () => {
    const standing = ["a", "b", "c"]
    expect(
      rememberedCardOrder([awake("a"), resting("b"), awake("c")], standing),
    ).toEqual(standing)
    expect(
      rememberedCardOrder([resting("a"), resting("b"), resting("c")], standing),
    ).toEqual(standing)
  })

  test("a newcomer alive joins the end of the living run", () => {
    expect(
      rememberedCardOrder(
        [awake("a"), resting("b"), awake("new")],
        ["a", "b"],
      ),
    ).toEqual(["a", "new", "b"])
    /* Two of them keep the order they were drawn in. */
    expect(
      rememberedCardOrder(
        [awake("a"), resting("b"), awake("first"), awake("second")],
        ["a", "b"],
      ),
    ).toEqual(["a", "first", "second", "b"])
  })

  test("a newcomer at rest lands at the back", () => {
    expect(
      rememberedCardOrder([awake("a"), resting("b"), resting("new")], ["a", "b"]),
    ).toEqual(["a", "b", "new"])
    /* Even when the cards it joins are all awake. */
    expect(
      rememberedCardOrder([awake("a"), awake("b"), resting("new")], ["a", "b"]),
    ).toEqual(["a", "b", "new"])
  })

  test("a card the board no longer holds leaves the standing", () => {
    expect(rememberedCardOrder([awake("b")], ["a", "b", "c"])).toEqual(["b"])
  })

  test("a document that names a card twice still names it once", () => {
    expect(rememberedCardOrder([awake("a"), awake("b")], ["b", "b", "a"])).toEqual(
      ["b", "a"],
    )
  })

  test("the answer, handed back as the memory, is the very same standing", () => {
    const sessions = [resting("a"), awake("b"), awake("c")]
    const once = rememberedCardOrder(sessions, undefined)
    expect(rememberedCardOrder(sessions, once)).toEqual(once)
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
