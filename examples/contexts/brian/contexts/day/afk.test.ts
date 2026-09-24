/**
 * The AFK rail is the state: `off · on`. Flipping it on stamps a window
 * `{ from, startedBy: "press" }` and logs `doubled`; Back is the one way off,
 * ending the window with `to` and logging `back`. Neither is an entry in the
 * edit history. Every time in a window is an instant.
 */

import { describe, expect, test } from "bun:test"

import { back, decodeWindow, doubledFrom, encodeWindow, isAfkOn, turnAfkOn } from "./afk"
import { decodeState, EMPTY_STATE, encodeState } from "./memory"
import { planningClockOf } from "./time"

const at = (time: string): number => Date.parse(`2026-09-21T${time}:00-03:00`)
const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })

describe("flipping the rail on", () => {
  const on = turnAfkOn(EMPTY_STATE, clock, at("12:00"))

  test("stamps a window from the press, started by it, and logs doubled", () => {
    expect(on.afk).toEqual([{ from: at("12:00"), startedBy: "press" }])
    expect(on.log).toEqual([{ at: at("12:00"), what: "doubled", refers: { kind: "none", id: "" } }])
    expect(isAfkOn(on.afk)).toBe(true)
    expect(doubledFrom(on.afk)).toBe(at("12:00"))
  })

  test("is not an entry in the edit history", () => {
    expect(on.undo).toEqual(EMPTY_STATE.undo)
  })

  test("while on, flipping it on again is refused with when it started", () => {
    expect(() => turnAfkOn(on, clock, at("12:30"))).toThrow("AFK is already on: doubled from 12:00. Only Back ends it.")
  })
})

describe("Back is the one way off", () => {
  const on = turnAfkOn(EMPTY_STATE, clock, at("12:00"))
  const backed = back(on, at("13:34"))

  test("it ends the open window and logs back", () => {
    expect(backed.afk).toEqual([{ from: at("12:00"), to: at("13:34"), startedBy: "press" }])
    expect(backed.log.at(-1)).toEqual({ at: at("13:34"), what: "back", refers: { kind: "none", id: "" } })
    expect(isAfkOn(backed.afk)).toBe(false)
  })

  test("is not an entry in the edit history", () => {
    expect(backed.undo).toEqual(EMPTY_STATE.undo)
  })

  test("with AFK off there is nothing to come back from", () => {
    expect(() => back(EMPTY_STATE, at("13:34"))).toThrow("AFK is off: there is nothing to come back from.")
    expect(() => back(backed, at("14:00"))).toThrow("AFK is off: there is nothing to come back from.")
  })

  test("a second press on opens a second window beside the first", () => {
    const again = turnAfkOn(backed, clock, at("15:00"))
    expect(again.afk).toEqual([{ from: at("12:00"), to: at("13:34"), startedBy: "press" }, { from: at("15:00"), startedBy: "press" }])
    expect(doubledFrom(again.afk)).toBe(at("15:00"))
  })
})

describe("a window on disk", () => {
  test("is written as UTC instants and read back the same, its optional fields kept only when present", () => {
    const window = { from: at("12:00"), to: at("13:34"), startedBy: "meeting, unrefused" as const, occurrence: "evt-1", calendarStale: true }
    expect(encodeWindow(window)).toEqual({ from: "2026-09-21T15:00:00.000Z", to: "2026-09-21T16:34:00.000Z", startedBy: "meeting, unrefused", occurrence: "evt-1", calendarStale: true })
    expect(decodeWindow(JSON.parse(JSON.stringify(encodeWindow(window))))).toEqual(window)
    expect(encodeWindow({ from: at("12:00"), startedBy: "press" })).toEqual({ from: "2026-09-21T15:00:00.000Z", startedBy: "press" })
  })

  test("a window with a wall-clock time, an unknown starter, or an end before its start is refused", () => {
    const reason = "An AFK window in day.json is not one: it starts at a UTC instant, ends no earlier if it ended, and names what started it."
    expect(() => decodeWindow({ from: "12:00", startedBy: "press" })).toThrow(reason)
    expect(() => decodeWindow({ from: "2026-09-21T15:00:00.000Z", startedBy: "auto" })).toThrow(reason)
    expect(() => decodeWindow({ from: "2026-09-21T15:00:00.000Z", to: "2026-09-21T14:00:00.000Z", startedBy: "press" })).toThrow(reason)
  })

  test("the store keeps its windows, and a store written before AFK holds none", () => {
    const on = turnAfkOn(EMPTY_STATE, clock, at("12:00"))
    expect(decodeState(JSON.parse(JSON.stringify(encodeState(on)))).afk).toEqual(on.afk)
    const { afk: _, ...older } = encodeState(EMPTY_STATE)
    expect(decodeState(older).afk).toEqual([])
  })
})
