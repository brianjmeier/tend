import { describe, expect, test } from "bun:test"

import { EMPTY_SELECTION, pickKey, pruneSelection, selectAll } from "./selection"

/**
 * One gesture vocabulary for every pickable list: plain replaces, ⌘
 * toggles, ⇧ spans from the anchor, and what leaves the order leaves the
 * selection.
 */

const ORDER = ["f0", "f1", "f2", "f3", "f4"]
const keysOf = (state: { keys: ReadonlySet<string> }) => [...state.keys].sort()

describe("pickKey", () => {
  test("a plain press makes the key the whole selection and the anchor", () => {
    const first = pickKey(EMPTY_SELECTION, ORDER, "f1")
    expect(keysOf(first)).toEqual(["f1"])
    expect(first.anchor).toBe("f1")
    const second = pickKey(first, ORDER, "f3")
    expect(keysOf(second)).toEqual(["f3"])
    expect(second.anchor).toBe("f3")
  })

  test("an extending press toggles one key and moves the anchor to it", () => {
    const one = pickKey(EMPTY_SELECTION, ORDER, "f1")
    const two = pickKey(one, ORDER, "f3", { extend: true })
    expect(keysOf(two)).toEqual(["f1", "f3"])
    expect(two.anchor).toBe("f3")
    const back = pickKey(two, ORDER, "f1", { extend: true })
    expect(keysOf(back)).toEqual(["f3"])
    expect(back.anchor).toBe("f1")
  })

  test("a range press spans from the anchor in either direction and keeps the anchor", () => {
    const anchored = pickKey(EMPTY_SELECTION, ORDER, "f3")
    const down = pickKey(anchored, ORDER, "f1", { range: true })
    expect(keysOf(down)).toEqual(["f1", "f2", "f3"])
    expect(down.anchor).toBe("f3")
    const up = pickKey(down, ORDER, "f4", { range: true })
    expect(keysOf(up)).toEqual(["f3", "f4"])
    /* Range with extend adds the run instead of replacing. */
    const both = pickKey(up, ORDER, "f0", { range: true, extend: true })
    expect(keysOf(both)).toEqual(["f0", "f1", "f2", "f3", "f4"])
  })

  test("a range with no anchor is the one key, which becomes the anchor", () => {
    const state = pickKey(EMPTY_SELECTION, ORDER, "f2", { range: true })
    expect(keysOf(state)).toEqual(["f2"])
    expect(state.anchor).toBe("f2")
  })

  test("a key outside the order is not pickable", () => {
    const state = pickKey(EMPTY_SELECTION, ORDER, "nope")
    expect(state).toBe(EMPTY_SELECTION)
  })
})

describe("selectAll and pruneSelection", () => {
  test("all takes the whole order, anchored on its first key", () => {
    const all = selectAll(ORDER)
    expect(keysOf(all)).toEqual(ORDER)
    expect(all.anchor).toBe("f0")
    expect(selectAll([]).anchor).toBeNull()
  })

  test("keys that leave the order leave the selection, and so does an anchor that left", () => {
    const state = pickKey(pickKey(EMPTY_SELECTION, ORDER, "f1"), ORDER, "f4", { extend: true })
    const pruned = pruneSelection(state, ["f0", "f1", "f2"])
    expect(keysOf(pruned)).toEqual(["f1"])
    expect(pruned.anchor).toBeNull()
    /* Nothing left → the same state object, so React sees no change. */
    expect(pruneSelection(state, ORDER)).toBe(state)
  })
})
