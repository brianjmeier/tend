import { describe, expect, test } from "bun:test"

import { back, backTarget, EMPTY_HISTORY, forward, forwardTarget, HISTORY_CAP, parseHistory, visit } from "./history"

describe("a pane's history", () => {
  test("a visit appends and moves the cursor; the same tab twice writes once", () => {
    const one = visit(EMPTY_HISTORY, "workers")
    expect(one).toEqual({ entries: ["workers"], at: 0 })
    expect(visit(one, "workers")).toBe(one)
    const two = visit(one, "s:w1")
    expect(two).toEqual({ entries: ["workers", "s:w1"], at: 1 })
  })

  test("‹ and › walk the trail without writing; the ends refuse", () => {
    const trail = visit(visit(visit(EMPTY_HISTORY, "workers"), "s:w1"), "p:inbox")
    expect(backTarget(trail)).toBe("s:w1")
    expect(forwardTarget(trail)).toBeNull()
    const stepped = back(trail)
    expect(stepped).toEqual({ entries: trail.entries, at: 1 })
    expect(backTarget(stepped)).toBe("workers")
    expect(forwardTarget(stepped)).toBe("p:inbox")
    expect(forward(stepped)).toEqual(trail)
    const start = back(back(stepped))
    expect(start.at).toBe(0)
    expect(back(start)).toBe(start)
    expect(forward(trail)).toBe(trail)
  })

  test("a visit after ‹ drops the forward trail (the browser's rule)", () => {
    const trail = back(visit(visit(EMPTY_HISTORY, "workers"), "s:w1"))
    expect(visit(trail, "p:archive")).toEqual({ entries: ["workers", "p:archive"], at: 1 })
  })

  test("entries that left the board are walked past", () => {
    const trail = visit(visit(visit(EMPTY_HISTORY, "workers"), "s:gone"), "s:w2")
    const standing = (id: string) => id !== "s:gone"
    expect(backTarget(trail, standing)).toBe("workers")
    expect(back(trail, standing).at).toBe(0)
    expect(backTarget(visit(EMPTY_HISTORY, "s:gone"), standing)).toBeNull()
  })

  test("the trail is capped", () => {
    let trail = EMPTY_HISTORY
    for (let index = 0; index < HISTORY_CAP + 10; index += 1) trail = visit(trail, `t${index}`)
    expect(trail.entries.length).toBe(HISTORY_CAP)
    expect(trail.entries[0]).toBe("t10")
    expect(trail.at).toBe(HISTORY_CAP - 1)
  })

  test("a remembered trail is read only when it is one", () => {
    expect(parseHistory({ entries: ["a", "b"], at: 1 })).toEqual({ entries: ["a", "b"], at: 1 })
    expect(parseHistory({ entries: ["a"], at: 3 })).toBeUndefined()
    expect(parseHistory({ entries: ["a", 2], at: 0 })).toBeUndefined()
    expect(parseHistory({ entries: [], at: -1 })).toEqual(EMPTY_HISTORY)
    /* An oversized trail keeps its newest entries and the cursor moves with them. */
    const long = Array.from({ length: HISTORY_CAP + 5 }, (_, index) => `t${index}`)
    expect(parseHistory({ entries: long, at: HISTORY_CAP + 4 })).toEqual({ entries: long.slice(5), at: HISTORY_CAP - 1 })
    expect(parseHistory({ entries: long, at: 2 })).toEqual({ entries: long.slice(5), at: -1 })
    expect(parseHistory(null)).toBeUndefined()
  })
})
