import { describe, expect, test } from "bun:test"

import { RAIL_HOUR_PX, railHeightOf, railOffsetOf, railSpanOf, type RailBounds } from "./time-rail"

const HOUR = 60 * 60 * 1000
const utc = (iso: string): number => Date.parse(iso)

/** Europe/Madrid, 23 September 2026: an ordinary day, as Day's boundsOf gives it. */
const ORDINARY: RailBounds = { start: utc("2026-09-22T22:00:00Z"), end: utc("2026-09-23T22:00:00Z"), hours: 24 }
/** The spring-forward day: 02:00 never happens, the day has 23 hours. */
const SHORT: RailBounds = { start: utc("2026-03-28T23:00:00Z"), end: utc("2026-03-29T22:00:00Z"), hours: 23 }
/** The fall-back day: 02:00 happens twice, the day has 25 hours. */
const LONG: RailBounds = { start: utc("2026-10-24T22:00:00Z"), end: utc("2026-10-25T23:00:00Z"), hours: 25 }
/** A working-hours rail, 08:00 – 16:00 on the ordinary day. */
const WORKING: RailBounds = { start: utc("2026-09-23T06:00:00Z"), end: utc("2026-09-23T14:00:00Z"), hours: 8 }

describe("an instant's offset on the rail is its elapsed time from the rail's start", () => {
  test("the start sits at 0, each hour one hour-height further down", () => {
    expect(railOffsetOf(ORDINARY.start, ORDINARY, 64)).toBe(0)
    expect(railOffsetOf(ORDINARY.start + HOUR, ORDINARY, 64)).toBe(64)
    expect(railOffsetOf(ORDINARY.start + 90 * 60 * 1000, ORDINARY, 64)).toBe(96)
  })

  test("the hour-height defaults to the design's 64", () => {
    expect(RAIL_HOUR_PX).toBe(64)
    expect(railOffsetOf(WORKING.start + 2 * HOUR, WORKING)).toBe(128)
  })

  test("a working-hours rail starts at its own first hour, not at midnight", () => {
    expect(railOffsetOf(utc("2026-09-23T06:00:00Z"), WORKING, 64)).toBe(0)
    expect(railOffsetOf(utc("2026-09-23T08:15:00Z"), WORKING, 64)).toBe(144)
  })

  test("the rail is as tall as its hours", () => {
    expect(railHeightOf(WORKING, 64)).toBe(8 * 64)
    expect(railHeightOf(SHORT, 64)).toBe(23 * 64)
    expect(railHeightOf(LONG, 64)).toBe(25 * 64)
  })
})

describe("a day across a DST shift keeps elapsed time, so the rail never needs a zone", () => {
  test("on the 23-hour day the end sits 23 hours down and 08:00 local is 7 elapsed hours from the start, the skipped hour gone", () => {
    expect(railOffsetOf(SHORT.end, SHORT, 64)).toBe(23 * 64)
    expect(railOffsetOf(utc("2026-03-29T06:00:00Z"), SHORT, 64)).toBe(7 * 64)
  })

  test("on the 25-hour day the second 02:00 sits one hour below the first", () => {
    const firstTwo = utc("2026-10-25T00:00:00Z")
    const secondTwo = utc("2026-10-25T01:00:00Z")
    expect(railOffsetOf(firstTwo, LONG, 64)).toBe(2 * 64)
    expect(railOffsetOf(secondTwo, LONG, 64)).toBe(3 * 64)
    expect(railOffsetOf(LONG.end, LONG, 64)).toBe(25 * 64)
  })

  test("a one-hour block that crosses the fold is one hour tall", () => {
    expect(railSpanOf({ start: utc("2026-10-25T00:30:00Z"), end: utc("2026-10-25T01:30:00Z") }, LONG, 64)).toEqual({ top: 160, height: 64 })
  })
})

describe("what falls outside the rail is clamped to its edges", () => {
  test("an instant before the start sits at 0; one after the end sits at the foot", () => {
    expect(railOffsetOf(WORKING.start - HOUR, WORKING, 64)).toBe(0)
    expect(railOffsetOf(WORKING.end + HOUR, WORKING, 64)).toBe(8 * 64)
  })

  test("a span inside the rail is its top and its height", () => {
    expect(railSpanOf({ start: WORKING.start + HOUR, end: WORKING.start + 3 * HOUR }, WORKING, 64)).toEqual({ top: 64, height: 128 })
  })

  test("a span that begins before the rail is cut at the top, one that runs past it at the foot", () => {
    expect(railSpanOf({ start: WORKING.start - HOUR, end: WORKING.start + HOUR }, WORKING, 64)).toEqual({ top: 0, height: 64 })
    expect(railSpanOf({ start: WORKING.end - HOUR, end: WORKING.end + 2 * HOUR }, WORKING, 64)).toEqual({ top: 7 * 64, height: 64 })
  })

  test("a span wholly outside the rail has no height", () => {
    expect(railSpanOf({ start: WORKING.end + HOUR, end: WORKING.end + 2 * HOUR }, WORKING, 64)).toEqual({ top: 8 * 64, height: 0 })
    expect(railSpanOf({ start: WORKING.start - 2 * HOUR, end: WORKING.start - HOUR }, WORKING, 64)).toEqual({ top: 0, height: 0 })
  })

  test("a span whose end precedes its start has no height", () => {
    expect(railSpanOf({ start: WORKING.start + 2 * HOUR, end: WORKING.start + HOUR }, WORKING, 64)).toEqual({ top: 128, height: 0 })
  })
})
