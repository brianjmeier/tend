import { describe, expect, test } from "bun:test"

import type { CredentialAvailability } from "../../../../packages/tend/src/program-accounts"
import { freeAt, markEndOf, RATE_LIMIT_HOLD_MS } from "./agent-availability"

const BUDGET_AT_MIDNIGHT_UTC: readonly CredentialAvailability[] = [{ kind: "scheduled", window: "budget", at: "00:00", zone: "UTC" }]
const BUDGET_AT_NINE_IN_BUENOS_AIRES: readonly CredentialAvailability[] = [{ kind: "scheduled", window: "budget", at: "21:00", zone: "America/Argentina/Buenos_Aires" }]

const at = (iso: string): number => Date.parse(iso)

describe("markEndOf", () => {
  test("a budget 429 at 14:20 in Buenos Aires on a tag scheduled at 00:00 UTC is free at 00:00 UTC", () => {
    expect(markEndOf({ window: "budget" }, at("2026-10-28T17:20:00.000Z"), BUDGET_AT_MIDNIGHT_UTC, false)).toBe("2026-10-29T00:00:00.000Z")
    expect(markEndOf({ window: "budget" }, at("2026-10-28T17:20:00.000Z"), BUDGET_AT_NINE_IN_BUENOS_AIRES, false)).toBe("2026-10-29T00:00:00.000Z")
  })

  test("a plain 429 is free five minutes later, whatever the schedule says", () => {
    const now = at("2026-10-28T17:20:00.000Z")
    expect(markEndOf({ window: "rate_limited" }, now, BUDGET_AT_MIDNIGHT_UTC, false)).toBe(new Date(now + RATE_LIMIT_HOLD_MS).toISOString())
    expect(markEndOf({ window: "rate_limited" }, now, [], false)).toBe("2026-10-28T17:25:00.000Z")
  })

  test("a plain 429 on a credential a probe watches waits for the probe", () => {
    expect(markEndOf({ window: "rate_limited" }, at("2026-10-28T17:20:00.000Z"), [], true)).toBeNull()
  })

  test("a budget 429 just after the scheduled reset is a short hold, not the next day", () => {
    expect(markEndOf({ window: "budget" }, at("2026-10-29T00:03:00.000Z"), BUDGET_AT_MIDNIGHT_UTC, false)).toBe("2026-10-29T00:08:00.000Z")
    expect(markEndOf({ window: "budget" }, at("2026-10-29T00:11:00.000Z"), BUDGET_AT_MIDNIGHT_UTC, false)).toBe("2026-10-30T00:00:00.000Z")
  })

  test("a reset the provider reported wins over the declared schedule", () => {
    expect(markEndOf({ window: "budget", resetsAt: "2026-10-28T19:00:00.000Z" }, at("2026-10-28T17:20:00.000Z"), BUDGET_AT_MIDNIGHT_UTC, false)).toBe("2026-10-28T19:00:00.000Z")
  })

  test("a schedule frees only the window it names", () => {
    expect(markEndOf({ window: "five_hour" }, at("2026-10-28T12:00:00.000Z"), BUDGET_AT_MIDNIGHT_UTC, false)).toBe("2026-10-28T17:00:00.000Z")
  })

  test("signed out is free only when it signs in", () => {
    expect(markEndOf({ window: "signed_out" }, at("2026-10-28T17:20:00.000Z"), BUDGET_AT_MIDNIGHT_UTC, false)).toBeNull()
  })

  test("without a reset or a schedule, today's hold stands", () => {
    const now = at("2026-09-30T12:00:00.000Z")
    expect(markEndOf({ window: "usage" }, now, [], true)).toBeNull()
    expect(markEndOf({ window: "five_hour" }, now, [], true)).toBeNull()
    expect(markEndOf({ window: "seven_day_opus" }, now, [], false)).toBe("2026-10-07T12:00:00.000Z")
    expect(markEndOf({ window: "7_day" }, now, [], false)).toBe("2026-10-07T12:00:00.000Z")
    expect(markEndOf({ window: "90_minute" }, now, [], false)).toBe("2026-09-30T13:30:00.000Z")
    expect(markEndOf({ window: "primary" }, now, [], false)).toBe("2026-09-30T17:00:00.000Z")
    expect(markEndOf({ window: "budget" }, now, [], false)).toBe("2026-09-30T17:00:00.000Z")
  })
})

describe("freeAt", () => {
  const work = { program: "claude-code", account: "work" }
  const now = at("2026-10-28T12:00:00.000Z")

  test("a credential with a weekly and a five-hour mark is free at the later one", () => {
    const marks = [
      { ...work, until: "2026-10-28T14:00:00.000Z" },
      { ...work, until: "2026-11-02T02:00:00.000Z" },
      { program: "claude-code", account: "personal", until: "2026-12-01T00:00:00.000Z" },
    ]
    expect(freeAt(work, { at: now, marks })).toBe(at("2026-11-02T02:00:00.000Z"))
  })

  test("a credential with no mark is free now, and one waiting on a probe or a sign-in has no time", () => {
    expect(freeAt(work, { at: now, marks: [] })).toBe(now)
    expect(freeAt(work, { at: now, marks: [{ ...work, until: "2026-10-28T14:00:00.000Z" }, work] })).toBeNull()
  })
})
