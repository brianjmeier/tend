import { describe, expect, test } from "bun:test"

import { ageOf } from "./age"

const NOW = Date.parse("2026-09-11T12:00:00Z")
const ago = (hours: number): string => new Date(NOW - hours * 3_600_000).toISOString()

describe("the row's age (ledger 18 a; PR design ruling 11)", () => {
  test("minutes under an hour, hours under a day", () => {
    expect(ageOf(ago(0), NOW)).toBe("0m")
    expect(ageOf(ago(0.75), NOW)).toBe("45m")
    expect(ageOf(ago(1), NOW)).toBe("1h")
    expect(ageOf(ago(23), NOW)).toBe("23h")
  })

  test("days from 24h — `1d`, never `31h` — rounding to the nearest day and never below one", () => {
    expect(ageOf(ago(24), NOW)).toBe("1d")
    expect(ageOf(ago(31), NOW)).toBe("1d")
    expect(ageOf(ago(36), NOW)).toBe("2d")
    expect(ageOf(ago(72), NOW)).toBe("3d")
    expect(ageOf(ago(8 * 24), NOW)).toBe("8d")
  })

  test("no clock prints nothing; a future clock prints 0m", () => {
    expect(ageOf(undefined, NOW)).toBe("")
    expect(ageOf(null, NOW)).toBe("")
    expect(ageOf("not a date", NOW)).toBe("")
    expect(ageOf(new Date(NOW + 60_000).toISOString(), NOW)).toBe("0m")
  })
})
