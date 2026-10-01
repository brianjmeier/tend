import { expect, test } from "bun:test"

import { DOUBLE_STANDING_DECISIONS } from "./brief"
import { doubleMandateOf } from "./dispatch"
import { fixBriefLineOf, frictionBriefLineOf } from "../lib/friction"
import { assistantCheckerInstructionsOf, checkerInstructionsOf, decodeReviewVerdict, NAMES_BRIAN, namesBrian } from "./gate"

const doors = { dayId: "day", workersId: "workers" }

test("nothing a double or a checker is handed names Brian or says where anyone is", () => {
  for (const words of [checkerInstructionsOf("workers", "worker-one"), assistantCheckerInstructionsOf("workers"), NAMES_BRIAN, doubleMandateOf(doors, "worker-one"), ...DOUBLE_STANDING_DECISIONS]) {
    expect(words).not.toMatch(/Brian|\baway\b|\bAFK\b|in a meeting/i)
  }
})

test("DAY-06: a checker may add one sentence of friction beside its verdict, its judgment, which never changes the verdict; any other extra field is not the fixed shape", () => {
  expect(checkerInstructionsOf("workers", "worker-one")).toContain('you may add "friction"')
  expect(decodeReviewVerdict({ review: "r1", verdict: "allow", reason: "It follows the Goal.", friction: "The double asked the same question three times." }, "r1"))
    .toEqual({ verdict: "allow", reason: "It follows the Goal.", friction: "The double asked the same question three times." })
  expect(decodeReviewVerdict({ review: "r1", verdict: "refuse", reason: "Out of scope." }, "r1")).toEqual({ verdict: "refuse", reason: "Out of scope." })
  expect(() => decodeReviewVerdict({ review: "r1", verdict: "allow", reason: "Fine.", friction: "" }, "r1")).toThrow("not the fixed shape")
  expect(() => decodeReviewVerdict({ review: "r1", verdict: "allow", reason: "Fine.", note: "x" }, "r1")).toThrow("not the fixed shape")
  for (const words of [frictionBriefLineOf("day"), fixBriefLineOf("workers")]) expect(words).not.toMatch(/Brian|\baway\b|\bAFK\b|in a meeting/i)
})

test("an `if` still refuses worker-bound words that name him, and says why without his name", () => {
  expect(namesBrian("Brian says keep the old decoder.")).toBe(true)
  expect(namesBrian("Keep the old decoder.")).toBe(false)
  expect(NAMES_BRIAN).toContain("third person")
})
