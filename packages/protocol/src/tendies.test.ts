import { describe, expect, test } from "bun:test"

import { NAME_AT_MOST, nameRefusal, tidiedName } from "./tendies"

describe("the rules a Tendy's name keeps, wherever it comes from", () => {
  test("a name is tidied: its ends trimmed and every run of blanks one space", () => {
    expect(tidiedName("  checkout \n  speed\t")).toBe("checkout speed")
  })

  test("an empty name, one longer than the limit and one another Tendy holds are refused in words; any other passes", () => {
    expect([
      nameRefusal("", "willow", null),
      nameRefusal("a".repeat(NAME_AT_MOST + 1), "willow", null),
      nameRefusal("shelf", "willow", { name: "shelf", ended: false }),
      nameRefusal("shelf", "willow", { name: "shelf", ended: true }),
      nameRefusal("a".repeat(NAME_AT_MOST), "willow", null),
    ]).toEqual([
      "A name cannot be empty: type the name willow should go by.",
      `A name is at most ${NAME_AT_MOST} characters, and this one has ${NAME_AT_MOST + 1}: type a shorter one.`,
      "shelf is taken by shelf: type a name no other Tendy here goes by.",
      "shelf is taken by shelf, which has ended: type a name no other Tendy here goes by.",
      null,
    ])
  })

  test("Tendy, in any case, is refused as a name: it is the word for what every Tendy is", () => {
    expect([nameRefusal("Tendy", "willow", null), nameRefusal("tENDY", "willow", null), nameRefusal("Tendy Rose", "willow", null)]).toEqual([
      "Tendy is the word for what every Tendy is, not a name: type the name willow should go by.",
      "tENDY is the word for what every Tendy is, not a name: type the name willow should go by.",
      null,
    ])
  })
})
