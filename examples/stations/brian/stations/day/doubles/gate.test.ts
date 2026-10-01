import { expect, test } from "bun:test"

import { DOUBLE_STANDING_DECISIONS } from "./brief"
import { doubleMandateOf } from "./dispatch"
import { assistantCheckerInstructionsOf, checkerInstructionsOf, NAMES_BRIAN, namesBrian } from "./gate"

const doors = { dayId: "day", workersId: "workers" }

test("nothing a double or a checker is handed names Brian or says where anyone is", () => {
  for (const words of [checkerInstructionsOf("workers", "worker-one"), assistantCheckerInstructionsOf("workers"), NAMES_BRIAN, doubleMandateOf(doors, "worker-one"), ...DOUBLE_STANDING_DECISIONS]) {
    expect(words).not.toMatch(/Brian|\baway\b|\bAFK\b|in a meeting/i)
  }
})

test("an `if` still refuses worker-bound words that name him, and says why without his name", () => {
  expect(namesBrian("Brian says keep the old decoder.")).toBe(true)
  expect(namesBrian("Keep the old decoder.")).toBe(false)
  expect(NAMES_BRIAN).toContain("third person")
})
