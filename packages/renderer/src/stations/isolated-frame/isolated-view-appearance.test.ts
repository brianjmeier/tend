import { expect, test } from "bun:test"

import { appearanceFromMessage } from "./isolated-view-appearance"

test("a load or update names the appearance the frame paints in", () => {
  expect(appearanceFromMessage({ kind: "load", appearance: "dark" })).toBe("dark")
  expect(appearanceFromMessage({ kind: "update", appearance: "light" })).toBe("light")
})

test("a message without a known appearance is refused rather than guessed", () => {
  expect(appearanceFromMessage({ kind: "update" })).toBeNull()
  expect(appearanceFromMessage({ kind: "update", appearance: "sepia" })).toBeNull()
})
