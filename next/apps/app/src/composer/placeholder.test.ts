import { expect, test } from "bun:test"

import { placeholderOf } from "./placeholder"

test("one placeholder rule: Message…, or Answer, or steer… while the Tendy needs you", () => {
  expect(placeholderOf({ needsYou: false })).toBe("Message…")
  expect(placeholderOf({ needsYou: true })).toBe("Answer, or steer…")
})
