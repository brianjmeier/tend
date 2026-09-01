import { expect, test } from "bun:test"

import { createRateWindow } from "./rate-window"

test("rejected attempts do not extend a source's cooldown", () => {
  let now = 0
  const attempts = createRateWindow({
    limit: 2,
    windowMs: 100,
    now: () => now,
  })

  expect(attempts.consume("source-a")).toBe(false)
  expect(attempts.consume("source-a")).toBe(false)
  now = 50
  for (let rejected = 0; rejected < 1_000; rejected += 1) {
    expect(attempts.consume("source-a")).toBe(true)
  }

  now = 100
  expect(attempts.consume("source-a")).toBe(false)
  expect(attempts.consume("source-b")).toBe(false)
})
