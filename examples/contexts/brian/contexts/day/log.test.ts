import { describe, expect, test } from "bun:test"

import { decodeLogLine, encodeLogLine, lineOf, logPageOf, NO_REFERENCE, refersTo, refersToNorth } from "./log"
import { planningClockOf } from "./time"

const utc = (iso: string): number => Date.parse(iso)

const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })
/** Monday 21 September 2026, 15:00 in Buenos Aires. */
const NOW = utc("2026-09-21T18:00:00Z")

const LOG = [
  lineOf(utc("2026-09-18T13:00:00Z"), "block cut · Friday's block · 10:00 – 11:00", refersTo("b-fri")),
  lineOf(utc("2026-09-21T13:34:00Z"), "done · Bring the Day station to life", refersTo("b-day")),
  lineOf(utc("2026-09-21T12:05:00Z"), "north agreed · Tend · One working station flow, end to end.", refersToNorth({ kind: "project", id: "p-tend" })),
  lineOf(utc("2026-09-20T02:30:00Z"), "block moved · Late Saturday · 23:00 – 23:30"),
  lineOf(utc("2026-09-21T02:59:00Z"), "Wrap up skipped tonight"),
]

describe("the log, one planning day at a time", () => {
  test("today's page holds today's lines in Day's zone, oldest first; the plate counts them", () => {
    const page = logPageOf(LOG, clock, "", NOW)
    expect(page.day).toBe("2026-09-21")
    expect(page.lines.map((line) => line.what)).toEqual(["north agreed · Tend · One working station flow, end to end.", "done · Bring the Day station to life"])
    expect(page.today).toBe(2)
  })

  test("the days behind today are one press away, in Day's zone: the nearest earlier day that holds lines, and back towards today", () => {
    expect(logPageOf(LOG, clock, "", NOW)).toMatchObject({ earlier: "2026-09-20", later: "" })
    const sunday = logPageOf(LOG, clock, "2026-09-20", NOW)
    expect(sunday.lines.map((line) => line.what)).toEqual(["Wrap up skipped tonight"])
    expect(sunday).toMatchObject({ earlier: "2026-09-19", later: "2026-09-21", today: 2 })
    expect(logPageOf(LOG, clock, "2026-09-19", NOW).lines.map((line) => line.what)).toEqual(["block moved · Late Saturday · 23:00 – 23:30"])
    expect(logPageOf(LOG, clock, "2026-09-18", NOW)).toMatchObject({ earlier: "", later: "2026-09-19" })
  })

  test("a day that holds nothing reads empty, and a day asked past today reads today", () => {
    expect(logPageOf(LOG, clock, "2026-09-17", NOW)).toMatchObject({ day: "2026-09-17", lines: [], earlier: "", later: "2026-09-18" })
    expect(logPageOf(LOG, clock, "2026-09-25", NOW).day).toBe("2026-09-21")
  })
})

describe("what a line refers to", () => {
  test("is written with the line and read back the same", () => {
    const line = lineOf(utc("2026-09-21T13:34:00Z"), "done · Close the loop", refersTo("b-loop"))
    expect(encodeLogLine(line)).toEqual({ at: "2026-09-21T13:34:00.000Z", what: "done · Close the loop", refers: { kind: "block", id: "b-loop" } })
    expect(decodeLogLine(JSON.parse(JSON.stringify(encodeLogLine(line))))).toEqual(line)
  })

  test("a line written before lines named what they refer to reads as referring to nothing", () => {
    expect(decodeLogLine({ at: "2026-09-21T13:34:00.000Z", what: "north agreed" })).toEqual({ at: utc("2026-09-21T13:34:00Z"), what: "north agreed", refers: NO_REFERENCE })
  })

  test("a reference that is not one is refused", () => {
    expect(() => decodeLogLine({ at: "2026-09-21T13:34:00.000Z", what: "north agreed", refers: { kind: "ticket", id: "x" } })).toThrow("A log line in day.json refers to something that is not a block or a north.")
  })
})
