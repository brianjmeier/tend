import { describe, expect, test } from "bun:test"

import { freeAgainWords } from "./free-again"

const BUENOS_AIRES = "America/Argentina/Buenos_Aires"

describe("freeAgainWords", () => {
  test("a budget that resets at 00:00 UTC is free again at 21:00 for a person in Buenos Aires", () => {
    expect(freeAgainWords({ until: "2026-10-29T00:00:00.000Z" }, Date.parse("2026-10-28T17:20:00.000Z"), BUENOS_AIRES)).toBe("free again at 21:00")
  })

  test("a reset on another day of the person's clock names the day", () => {
    expect(freeAgainWords({ until: "2026-11-02T05:00:00.000Z" }, Date.parse("2026-10-28T17:20:00.000Z"), BUENOS_AIRES)).toBe("free again Nov 2 at 02:00")
  })

  test("with no time, a probe or a sign-in decides", () => {
    expect(freeAgainWords({ until: null }, 0, BUENOS_AIRES)).toBe("checking until it answers")
    expect(freeAgainWords({ until: null, waitsFor: "sign-in" }, 0, BUENOS_AIRES)).toBe("until you sign in")
  })
})
