import { expect, test } from "bun:test"

import { placeholderOf } from "./placeholder"

test("one placeholder rule: Message…, Answer, or steer…, Steer <child>…", () => {
  expect(placeholderOf({ needsYou: false })).toBe("Message…")
  expect(placeholderOf({ needsYou: true })).toBe("Answer, or steer…")
  expect(placeholderOf({ needsYou: true, child: "rank worker" })).toBe("Steer rank worker…")
})
