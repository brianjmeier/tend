/**
 * Rows sit in priority bands inside a plate, Urgent first; a drop takes the
 * band it lands in, between two bands the upper one; the row's own band
 * writes nothing, and an empty plate has no band to land in. ⌘↑ ⌘↓ step
 * one band.
 */

import { describe, expect, test } from "bun:test"

import { bandOfDrop, stepOf, type Banded } from "./priority"

const now: Banded[] = [
  { id: "THE-1", priority: "urgent" },
  { id: "THE-2", priority: "high" },
  { id: "THE-3", priority: "medium" },
  { id: "THE-4", priority: "medium" },
  { id: "THE-5", priority: "none" },
]

describe("the band a drop lands in", () => {
  test("above the first row is the top band, whatever the first row's own band", () => {
    expect(bandOfDrop(now.slice(1), "THE-2", "low")).toBe("urgent")
  })

  test("between two rows of one band is that band", () => {
    expect(bandOfDrop(now, "THE-4", "low")).toBe("medium")
  })

  test("between two bands is the upper one — the band of the row above", () => {
    expect(bandOfDrop(now, "THE-3", "low")).toBe("high")
  })

  test("at the end of the plate is the last row's band", () => {
    expect(bandOfDrop(now, null, "urgent")).toBe("none")
  })

  test("a drop into the row's own band writes nothing", () => {
    expect(bandOfDrop(now, "THE-4", "medium")).toBeNull()
    expect(bandOfDrop(now, null, "none")).toBeNull()
  })

  test("an empty plate has no band: the status moves and the priority stays", () => {
    expect(bandOfDrop([], null, "medium")).toBeNull()
  })
})

describe("stepping a band", () => {
  test("up is towards Urgent, down towards None, and the ends stop", () => {
    expect(stepOf("medium", "up")).toBe("high")
    expect(stepOf("medium", "down")).toBe("low")
    expect(stepOf("urgent", "up")).toBeNull()
    expect(stepOf("none", "down")).toBeNull()
  })
})
