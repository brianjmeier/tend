import { describe, expect, test } from "bun:test"

import { decodeState, EMPTY_STATE, encodeState, hasRunOn, ranOn, type State } from "./memory"
import { planningClockOf } from "./time"

const utc = (iso: string): number => Date.parse(iso)

const STATE: State = {
  blocks: [{ id: "b1", title: "Close the loop", start: utc("2026-09-23T17:00:00Z"), end: utc("2026-09-23T18:30:00Z") }],
  log: [{ at: utc("2026-09-23T12:05:00Z"), what: "north agreed" }],
  ran: { "wrap-up": "2026-09-22" },
}

describe("nothing in the store is a wall-clock string", () => {
  test("blocks and log lines are written as UTC instants and read back as the same instants", () => {
    const written = encodeState(STATE)
    expect(written).toEqual({
      blocks: [{ id: "b1", title: "Close the loop", start: "2026-09-23T17:00:00.000Z", end: "2026-09-23T18:30:00.000Z" }],
      log: [{ at: "2026-09-23T12:05:00.000Z", what: "north agreed" }],
      ran: { "wrap-up": "2026-09-22" },
    })
    expect(decodeState(JSON.parse(JSON.stringify(written)))).toEqual(STATE)
  })

  test("a block edge written as a wall-clock time is refused", () => {
    const file = { ...encodeState(STATE), blocks: [{ id: "b1", title: "Close the loop", start: "14:00", end: "2026-09-23T18:30:00.000Z" }] }
    expect(() => decodeState(file)).toThrow("A block in day.json is not one: its edges must be UTC instants and its end after its start.")
  })

  test("a local date-time without its zone is refused", () => {
    const file = { ...encodeState(STATE), log: [{ at: "2026-09-23T09:05:00", what: "north agreed" }] }
    expect(() => decodeState(file)).toThrow("A log line in day.json is not one: it must carry a UTC instant and what happened.")
  })

  test("a block that ends before it starts is refused", () => {
    const file = { ...encodeState(STATE), blocks: [{ id: "b1", title: "Close the loop", start: "2026-09-23T18:30:00.000Z", end: "2026-09-23T17:00:00.000Z" }] }
    expect(() => decodeState(file)).toThrow("A block in day.json is not one")
  })

  test("a once-a-day mark keys a planning day, never a time", () => {
    const file = { ...encodeState(STATE), ran: { "wrap-up": "2026-09-23T21:00:00.000Z" } }
    expect(() => decodeState(file)).toThrow("The once-a-day marks in day.json must each name a planning day, YYYY-MM-DD.")
  })

  test("a store that has never been written reads as an empty day", () => {
    expect(decodeState(encodeState(EMPTY_STATE))).toEqual(EMPTY_STATE)
  })
})

describe("every once-a-day rule keys on the planning day", () => {
  const buenosAires = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })

  test("a 21:00 Wrap up in Buenos Aires is filed under today, and a restart at 23:30 does not run it again", () => {
    const wrapUp = utc("2026-09-24T00:00:00Z")
    const after = ranOn(EMPTY_STATE, "wrap-up", buenosAires.dayOf(wrapUp))
    expect(after.ran).toEqual({ "wrap-up": "2026-09-23" })
    expect(hasRunOn(after, "wrap-up", buenosAires.dayOf(utc("2026-09-24T02:30:00Z")))).toBe(true)
  })

  test("tomorrow's Wrap up has not run, and another rule's mark says nothing about it", () => {
    const after = ranOn(EMPTY_STATE, "wrap-up", "2026-09-23")
    expect(hasRunOn(after, "wrap-up", buenosAires.dayOf(utc("2026-09-25T00:00:00Z")))).toBe(false)
    expect(hasRunOn(after, "report", "2026-09-23")).toBe(false)
  })
})
