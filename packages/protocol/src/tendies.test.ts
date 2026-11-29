import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { NAME_AT_MOST, nameRefusal, roleInfo, tidiedName } from "./tendies"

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
})

describe("a role's listing, read from this build and from an older one", () => {
  test("a listing says the colours its role wears and whether Start a Tendy offers it first; one from a build that numbered a slot instead wears the colours that build drew, and offers no role first", () => {
    const now = { id: "planner", name: "Planner", palette: "role-4", offeredFirst: true, pickable: true, worksIn: "folder" }
    const older = [0, 1, 6, 7].map((slot) => ({ id: "planner", name: "Planner", slot, pickable: true, worksIn: "folder" }))
    expect([now, ...older].map((one) => decodeWith(roleInfo, one))).toEqual([
      { kind: "decoded", value: now },
      ...["home", "role-1", "role-6", "role-1"].map((palette) => ({ kind: "decoded", value: { id: "planner", name: "Planner", palette, offeredFirst: false, pickable: true, worksIn: "folder" } })),
    ] as never)
  })
})
