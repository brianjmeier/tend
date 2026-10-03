import { describe, expect, test } from "bun:test"

import { cutByDrag, cutByPlus, emptyTimeAt, hasLength, movedBy, NO_SPAN, onTheRail, resizedBy, resizedTo, underThePointer } from "./cutting"

const utc = (iso: string): number => Date.parse(iso)
const at = (time: string): number => Date.parse(`2026-09-21T${time}:00-03:00`)
const RAIL = { start: at("09:00"), end: at("17:00"), hours: 8 }
const HOUR_PX = 64
const BLOCKS = [{ start: at("09:00"), end: at("11:30") }, { start: at("13:00"), end: at("15:00") }]

describe("a rail that begins at now between hour marks", () => {
  const rail = { start: at("16:40"), end: at("20:00") }

  test("dragging and + snap to clock quarters, not quarters measured from the rail's start", () => {
    expect(underThePointer(0, rail, HOUR_PX)).toBe(at("16:40"))
    expect(onTheRail(0, rail, HOUR_PX)).toBe(at("16:45"))
    expect(onTheRail(20, rail, HOUR_PX)).toBe(at("17:00"))
    expect(cutByPlus([], rail, at("16:40"))).toEqual({ start: at("16:45"), end: at("17:45") })
  })

  test("moving and resizing stay inside the same visible range while keeping quarter-hour edges", () => {
    const block = { start: at("18:30"), end: at("19:00") }
    expect(movedBy(block, at("18:35"), at("16:10"), rail)).toEqual({ start: at("16:40"), end: at("17:10") })
    expect(resizedBy(block, "end", at("18:35"), at("19:20"), rail)).toEqual({ start: at("18:30"), end: at("19:45") })
  })
})

describe("where a pointer stands on the rail", () => {
  test("a distance down the lane is the instant that far after the rail's start, to the quarter hour", () => {
    expect(onTheRail(0, RAIL, HOUR_PX)).toBe(at("09:00"))
    expect(onTheRail(64 * 2.5, RAIL, HOUR_PX)).toBe(at("11:30"))
    expect(onTheRail(64 * 2 + 20, RAIL, HOUR_PX)).toBe(at("11:15"))
    expect(onTheRail(64 * 2 + 5, RAIL, HOUR_PX)).toBe(at("11:00"))
  })

  test("the exact instant under the pointer is not rounded, so a press just before a block stays on the empty time before it", () => {
    expect(underThePointer(64 * 2 + 20, RAIL, HOUR_PX)).toBe(at("11:18") + 45 * 1000)
  })

  test("nothing above the rail's top or below its foot", () => {
    expect(onTheRail(-40, RAIL, HOUR_PX)).toBe(at("09:00"))
    expect(onTheRail(64 * 9, RAIL, HOUR_PX)).toBe(at("17:00"))
  })
})

describe("empty time", () => {
  test("the empty span an instant stands in runs from the block before it to the block after it", () => {
    expect(emptyTimeAt(at("12:10"), BLOCKS, RAIL)).toEqual({ start: at("11:30"), end: at("13:00") })
    expect(emptyTimeAt(at("16:00"), BLOCKS, RAIL)).toEqual({ start: at("15:00"), end: at("17:00") })
  })

  test("an instant on a block stands in no empty time", () => {
    expect(emptyTimeAt(at("10:00"), BLOCKS, RAIL)).toBe(NO_SPAN)
    expect(hasLength(NO_SPAN)).toBe(false)
  })

  test("a bare day is empty from the rail's start to its end", () => {
    expect(emptyTimeAt(at("10:00"), [], RAIL)).toEqual({ start: at("09:00"), end: at("17:00") })
  })
})

describe("a drag across empty time", () => {
  const empty = { start: at("11:30"), end: at("13:00") }

  test("cuts from where it started to where it was dropped, either way up", () => {
    expect(cutByDrag(at("11:45"), at("12:30"), empty)).toEqual({ start: at("11:45"), end: at("12:30") })
    expect(cutByDrag(at("12:30"), at("11:45"), empty)).toEqual({ start: at("11:45"), end: at("12:30") })
  })

  test("stops at the blocks either side of the empty time it started in", () => {
    expect(cutByDrag(at("12:00"), at("14:00"), empty)).toEqual({ start: at("12:00"), end: at("13:00") })
    expect(cutByDrag(at("12:00"), at("10:00"), empty)).toEqual({ start: at("11:30"), end: at("12:00") })
  })

  test("a drag that has not crossed a quarter hour still cuts one", () => {
    expect(cutByDrag(at("12:00"), at("12:00"), empty)).toEqual({ start: at("12:00"), end: at("12:15") })
    expect(cutByDrag(at("13:00"), at("13:00"), empty)).toEqual({ start: at("12:45"), end: at("13:00") })
  })
})

describe("+ on my lane", () => {
  test("cuts an hour at the first empty time from now, on the quarter hour", () => {
    expect(cutByPlus(BLOCKS, RAIL, at("11:32"))).toEqual({ start: at("11:45"), end: at("12:45") })
  })

  test("an hour that would run into a block stops at it", () => {
    expect(cutByPlus(BLOCKS, RAIL, at("12:20"))).toEqual({ start: at("12:30"), end: at("13:00") })
  })

  test("from inside a block it waits for the block's end", () => {
    expect(cutByPlus(BLOCKS, RAIL, at("10:12"))).toEqual({ start: at("11:30"), end: at("12:30") })
  })

  test("before the working hours it starts at the rail's start", () => {
    expect(cutByPlus([], RAIL, utc("2026-09-21T10:00:00Z"))).toEqual({ start: at("09:00"), end: at("10:00") })
  })

  test("a day with no empty time left cuts nothing", () => {
    expect(cutByPlus(BLOCKS, RAIL, at("16:50"))).toBe(NO_SPAN)
    expect(cutByPlus([{ start: at("09:00"), end: at("17:00") }], RAIL, at("10:00"))).toBe(NO_SPAN)
  })
})

describe("a block carried by the pointer", () => {
  const block = { start: at("13:00"), end: at("15:00") }

  test("moves start and end together by how far the pointer went, the start on the quarter hour", () => {
    expect(movedBy(block, at("13:40"), at("14:47"), RAIL)).toEqual({ start: at("14:00"), end: at("16:00") })
    expect(movedBy(block, at("14:10"), at("12:50"), RAIL)).toEqual({ start: at("11:45"), end: at("13:45") })
  })

  test("stays on the rail: a block on the rail is held to its edges, its length kept", () => {
    expect(movedBy(block, at("13:30"), at("16:50"), RAIL)).toEqual({ start: at("15:00"), end: at("17:00") })
    expect(movedBy(block, at("13:30"), at("09:05"), RAIL)).toEqual({ start: at("09:00"), end: at("11:00") })
  })

  test("a block that runs past the rail moves by the same quarters, both edges, held to nothing", () => {
    expect(movedBy({ start: at("16:00"), end: at("18:00") }, at("16:20"), at("15:20"), RAIL)).toEqual({ start: at("15:00"), end: at("17:00") })
    expect(movedBy({ start: at("16:00"), end: at("18:00") }, at("16:20"), at("16:50"), RAIL)).toEqual({ start: at("16:30"), end: at("18:30") })
  })
})

describe("a block's edge carried by the pointer", () => {
  const block = { start: at("13:00"), end: at("15:00") }

  test("moves that edge alone to where it was dropped", () => {
    expect(resizedTo(block, "start", at("12:15"))).toEqual({ start: at("12:15"), end: at("15:00") })
    expect(resizedTo(block, "end", at("16:30"))).toEqual({ start: at("13:00"), end: at("16:30") })
  })

  test("never past the other edge: a block keeps a quarter hour", () => {
    expect(resizedTo(block, "start", at("16:00"))).toEqual({ start: at("14:45"), end: at("15:00") })
    expect(resizedTo(block, "end", at("12:00"))).toEqual({ start: at("13:00"), end: at("13:15") })
  })

  test("an edge picked up anywhere moves by the pointer's travel, to the quarter hour: a row in a group holds its edges away from their hours", () => {
    expect(resizedBy(block, "end", at("09:40"), at("10:27"), RAIL)).toEqual({ start: at("13:00"), end: at("15:45") })
    expect(resizedBy(block, "start", at("16:00"), at("15:08"), RAIL)).toEqual({ start: at("12:15"), end: at("15:00") })
  })

  test("an edge carried by its travel stays on the rail and keeps the block a quarter hour", () => {
    expect(resizedBy(block, "end", at("09:00"), at("12:00"), RAIL)).toEqual({ start: at("13:00"), end: at("17:00") })
    expect(resizedBy(block, "start", at("09:00"), at("12:00"), RAIL)).toEqual({ start: at("14:45"), end: at("15:00") })
  })
})

describe("a day across a shift", () => {
  const madrid = { start: utc("2026-03-28T23:00:00Z"), end: utc("2026-03-29T04:00:00Z"), hours: 5 }

  test("the rail has no row for the hour the clocks skip, so a block carried across the shift lands on a time the clocks show, where it was dropped", () => {
    expect(onTheRail(2 * HOUR_PX, madrid, HOUR_PX)).toBe(utc("2026-03-29T01:00:00Z"))
    expect(movedBy({ start: utc("2026-03-29T00:00:00Z"), end: utc("2026-03-29T00:30:00Z") }, utc("2026-03-29T00:10:00Z"), utc("2026-03-29T01:10:00Z"), madrid)).toEqual({ start: utc("2026-03-29T01:00:00Z"), end: utc("2026-03-29T01:30:00Z") })
  })
})
