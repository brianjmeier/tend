/**
 * The AFK rail is the state: `off · on`. Flipping it on stamps a window
 * `{ from, startedBy: "press" }` and logs `AFK on`; Back is the one way off,
 * ending the window with `to` and logging `back`. Both are undoable.
 * Every time in a window is an instant.
 */

import { describe, expect, test } from "bun:test"

import { back, decodeWindow, doubledFrom, encodeWindow, isAfkOn, turnAfkOn, turnAfkOnFromMeeting } from "./afk"
import { occurrenceKeyOf } from "./calendar/occurrence"
import { decodeState, EMPTY_STATE, encodeState } from "./memory"
import { planningClockOf } from "./time"
import { stepOf, steppedState } from "./undo"

const at = (time: string): number => Date.parse(`2026-09-21T${time}:00-03:00`)
const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })

describe("flipping the rail on", () => {
  const on = turnAfkOn(EMPTY_STATE, clock, at("12:00"))

  test("stamps a window from the press, started by it, and logs AFK on", () => {
    expect(on.afk).toEqual([{ from: at("12:00"), startedBy: "press" }])
    expect(on.log).toEqual([{ at: at("12:00"), what: "AFK on", refers: { kind: "none", id: "" } }])
    expect(isAfkOn(on.afk)).toBe(true)
    expect(doubledFrom(on.afk)).toBe(at("12:00"))
  })

  test("is one undo entry: ⌘Z turns AFK off and redo restores the window", () => {
    expect(on.undo.entries).toHaveLength(1)
    const undone = steppedState(on, stepOf(on.undo, "undo"), at("12:05"))
    expect(isAfkOn(undone.afk)).toBe(false)
    expect(steppedState(undone, stepOf(undone.undo, "redo"), at("12:06")).afk).toEqual(on.afk)
  })

  test("while on, flipping it on again is refused with when it started", () => {
    expect(() => turnAfkOn(on, clock, at("12:30"))).toThrow("AFK is already on since 12:00. Only Back ends it.")
  })

  test("an ad hoc AFK period can have a name and still has no planned end", () => {
    const named = turnAfkOn(EMPTY_STATE, clock, at("12:00"), "Huddle with Jake")
    expect(named.afk).toEqual([{ from: at("12:00"), startedBy: "press", name: "Huddle with Jake" }])
    expect(decodeState(JSON.parse(JSON.stringify(encodeState(named)))).afk).toEqual(named.afk)
    expect(back(named, at("12:42")).afk).toEqual([{ from: at("12:00"), to: at("12:42"), startedBy: "press", name: "Huddle with Jake" }])
  })

  test("a meeting opens an undoable AFK window with its full occurrence key until Back", () => {
    const occurrence = occurrenceKeyOf({ uid: "m".repeat(220), originalStart: at("12:00") })
    const on = turnAfkOnFromMeeting(EMPTY_STATE, clock, at("12:00"), occurrence, "Product sync", true)
    expect(on.afk).toEqual([{ from: at("12:00"), startedBy: "meeting, unrefused", occurrence, calendarStale: true, name: "Product sync" }])
    expect(decodeState(encodeState(on)).afk).toEqual(on.afk)
    expect(back(on, at("13:42")).afk[0]).toMatchObject({ to: at("13:42"), occurrence })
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

  test("is another undo entry: ⌘Z reopens AFK and redo ends it again", () => {
    expect(backed.undo.entries).toHaveLength(2)
    const undone = steppedState(backed, stepOf(backed.undo, "undo"), at("13:35"))
    expect(isAfkOn(undone.afk)).toBe(true)
    expect(steppedState(undone, stepOf(undone.undo, "redo"), at("13:36")).afk).toEqual(backed.afk)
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
    const occurrence = occurrenceKeyOf({ uid: "evt-1", originalStart: at("12:00") })
    const window = { from: at("12:00"), to: at("13:34"), startedBy: "meeting, unrefused" as const, occurrence, calendarStale: true }
    expect(encodeWindow(window)).toEqual({ from: "2026-09-21T15:00:00.000Z", to: "2026-09-21T16:34:00.000Z", startedBy: "meeting, unrefused", occurrence, calendarStale: true })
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
