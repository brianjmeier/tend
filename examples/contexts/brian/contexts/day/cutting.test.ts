import { describe, expect, test } from "bun:test"

import { cutByDrag, cutByPlus, emptyTimeAt, hasLength, NO_SPAN, onTheRail, underThePointer } from "./cutting"

const utc = (iso: string): number => Date.parse(iso)
/** Monday 21 September 2026 in Buenos Aires, three hours behind UTC. */
const at = (time: string): number => Date.parse(`2026-09-21T${time}:00-03:00`)
const RAIL = { start: at("09:00"), end: at("17:00"), hours: 8 }
const HOUR_PX = 64
const BLOCKS = [{ start: at("09:00"), end: at("11:30") }, { start: at("13:00"), end: at("15:00") }]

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
