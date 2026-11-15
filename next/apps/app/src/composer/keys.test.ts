import { expect, test } from "bun:test"

import { sendsOnEnter } from "./keys"

test("⏎ alone sends; ⇧⏎ is the line break; a composing ⏎ is the IME's; other keys type", () => {
  expect(sendsOnEnter({ key: "Enter", shiftKey: false, composing: false })).toBe(true)
  expect(sendsOnEnter({ key: "Enter", shiftKey: true, composing: false })).toBe(false)
  expect(sendsOnEnter({ key: "Enter", shiftKey: false, composing: true })).toBe(false)
  expect(sendsOnEnter({ key: "a", shiftKey: false, composing: false })).toBe(false)
})
