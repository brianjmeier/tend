import { describe, expect, test } from "bun:test"

import { isLocalTime, planningClockOf } from "./time"

const HOUR = 60 * 60 * 1000
const utc = (iso: string): number => Date.parse(iso)

describe("the planning day is the local date in Day's zone", () => {
  const buenosAires = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })

  test("a 21:00 Wrap up in Buenos Aires is filed under today, though UTC has already turned", () => {
    const wrapUp = utc("2026-09-24T00:00:00Z")
    expect(buenosAires.dayOf(wrapUp)).toBe("2026-09-23")
  })

  test("the day turns at local midnight, not at UTC midnight", () => {
    expect(buenosAires.dayOf(utc("2026-09-24T02:59:59Z"))).toBe("2026-09-23")
    expect(buenosAires.dayOf(utc("2026-09-24T03:00:00Z"))).toBe("2026-09-24")
  })

  test("east of UTC the local date runs ahead of UTC's", () => {
    const tokyo = planningClockOf({ zone: "Asia/Tokyo" })
    expect(tokyo.dayOf(utc("2026-09-23T15:30:00Z"))).toBe("2026-09-24")
  })
})

describe("a local time converts to the instant that is that time on that day", () => {
  test("21:00 on the 23rd in Buenos Aires is midnight UTC on the 24th", () => {
    const at = planningClockOf({ zone: "America/Argentina/Buenos_Aires" }).instantAt("2026-09-23", "21:00")
    expect(at).toEqual({ kind: "at", at: utc("2026-09-24T00:00:00Z") })
  })

  test("08:00 is the same local time either side of a DST shift, and a different UTC number", () => {
    const madrid = planningClockOf({ zone: "Europe/Madrid" })
    expect(madrid.instantAt("2026-03-28", "08:00")).toEqual({ kind: "at", at: utc("2026-03-28T07:00:00Z") })
    expect(madrid.instantAt("2026-03-29", "08:00")).toEqual({ kind: "at", at: utc("2026-03-29T06:00:00Z") })
  })

  test("a time the clocks skip is refused with the reason, never moved", () => {
    const gap = planningClockOf({ zone: "Europe/Madrid" }).instantAt("2026-03-29", "02:30")
    expect(gap).toEqual({ kind: "gap", reason: "02:30 does not happen on 2026-03-29 in Europe/Madrid: the clocks go forward 60 minutes." })
  })

  test("a time the clocks repeat is its first occurrence", () => {
    const fold = planningClockOf({ zone: "Europe/Madrid" }).instantAt("2026-10-25", "02:30")
    expect(fold).toEqual({ kind: "at", at: utc("2026-10-25T00:30:00Z") })
  })

  test("a malformed day or time is refused", () => {
    const clock = planningClockOf({ zone: "Europe/Madrid" })
    expect(() => clock.instantAt("23/09/2026", "08:00")).toThrow("A planning day is YYYY-MM-DD — got \"23/09/2026\".")
    expect(() => clock.instantAt("2026-09-23", "8am")).toThrow("A local time is HH:MM — got \"8am\".")
  })
})

describe("a timer set in local terms fires at the instant that time is on that day", () => {
  const madrid = planningClockOf({ zone: "Europe/Madrid" })

  test("17:00 on an ordinary day is the instant that is 17:00 there", () => {
    expect(madrid.timerAt("2026-09-23", "17:00")).toBe(utc("2026-09-23T15:00:00Z"))
  })

  test("a timer in the hour the clocks skip shifts forward by the gap, as a calendar's compatible rule does: 02:30 fires at 03:30", () => {
    expect(madrid.timerAt("2026-03-29", "02:30")).toBe(utc("2026-03-29T01:30:00Z"))
    expect(madrid.timeOf(madrid.timerAt("2026-03-29", "02:30"))).toBe("03:30")
  })

  test("a timer in the hour the clocks repeat fires at its first occurrence", () => {
    expect(madrid.timerAt("2026-10-25", "02:30")).toBe(utc("2026-10-25T00:30:00Z"))
  })
})

describe("a local time is HH:MM", () => {
  test("two digits, a colon, two digits, within the day", () => {
    expect(isLocalTime("17:00")).toBe(true)
    expect(isLocalTime("00:00")).toBe(true)
    expect(isLocalTime("5pm")).toBe(false)
    expect(isLocalTime("24:00")).toBe(false)
    expect(isLocalTime(1700)).toBe(false)
  })
})

describe("a day across a DST shift has 23 or 25 hours", () => {
  const madrid = planningClockOf({ zone: "Europe/Madrid" })

  test("an ordinary day has 24", () => {
    expect(madrid.boundsOf("2026-09-23")).toEqual({ start: utc("2026-09-22T22:00:00Z"), end: utc("2026-09-23T22:00:00Z"), hours: 24 })
  })

  test("the spring-forward day has 23", () => {
    expect(madrid.boundsOf("2026-03-29")).toEqual({ start: utc("2026-03-28T23:00:00Z"), end: utc("2026-03-29T22:00:00Z"), hours: 23 })
  })

  test("the fall-back day has 25", () => {
    expect(madrid.boundsOf("2026-10-25")).toEqual({ start: utc("2026-10-24T22:00:00Z"), end: utc("2026-10-25T23:00:00Z"), hours: 25 })
  })

  test("a day whose midnight the clocks skip starts at the shift", () => {
    const santiago = planningClockOf({ zone: "America/Santiago" })
    expect(santiago.boundsOf("2026-09-06")).toEqual({ start: utc("2026-09-06T04:00:00Z"), end: utc("2026-09-07T03:00:00Z"), hours: 23 })
    expect(santiago.dayOf(utc("2026-09-06T04:00:00Z") - 1)).toBe("2026-09-05")
  })

  test("every instant inside the bounds is the day, and the end is the next", () => {
    const { start, end } = madrid.boundsOf("2026-10-25")
    expect(madrid.dayOf(start)).toBe("2026-10-25")
    expect(madrid.dayOf(end - 1)).toBe("2026-10-25")
    expect(madrid.dayOf(end)).toBe("2026-10-26")
    expect((end - start) / HOUR).toBe(25)
  })
})

describe("the zone is an IANA name", () => {
  test("an offset is refused: it is wrong twice a year", () => {
    expect(() => planningClockOf({ zone: "+03:00" })).toThrow("Day's zone must be an IANA name like America/Argentina/Buenos_Aires — got \"+03:00\".")
  })

  test("a name no zone database knows is refused", () => {
    expect(() => planningClockOf({ zone: "Mars/Olympus_Mons" })).toThrow("Day's zone must be an IANA name like America/Argentina/Buenos_Aires — got \"Mars/Olympus_Mons\".")
  })

  test("the clock names the zone it keeps", () => {
    expect(planningClockOf({ zone: "Europe/Madrid" }).zone).toBe("Europe/Madrid")
  })
})

describe("the clock writes the words the page prints, in Day's zone", () => {
  const buenosAires = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })

  test("an instant's wall time, HH:MM", () => {
    expect(buenosAires.timeOf(utc("2026-09-21T13:12:00Z"))).toBe("10:12")
    expect(buenosAires.timeOf(utc("2026-09-22T02:05:00Z"))).toBe("23:05")
  })

  test("an instant's date as the crumb writes it: weekday, day, month", () => {
    expect(buenosAires.dateOf(utc("2026-09-21T13:12:00Z"))).toBe("Mon 21 Sep")
    expect(buenosAires.dateOf(utc("2026-09-24T02:00:00Z"))).toBe("Wed 23 Sep")
  })
})
