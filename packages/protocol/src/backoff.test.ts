import { describe, expect, test } from "bun:test"

import { cappedExponentialDelay, ladderDelay, REOPEN_LADDER_MS } from "./backoff"

describe("backoff", () => {
  test("capped exponential growth holds at the cap and never overflows", () => {
    expect([0, 1, 2, 3, 4].map((attempt) => cappedExponentialDelay(attempt, 100, 2, 1_000))).toEqual([100, 200, 400, 800, 1_000])
    expect(cappedExponentialDelay(5_000, 100, 2, 30_000)).toBe(30_000)
    expect(cappedExponentialDelay(-3, 100, 2, 30_000)).toBe(100)
  })

  test("a ladder holds at its last rung", () => {
    expect(ladderDelay(REOPEN_LADDER_MS, 0)).toBe(1_000)
    expect(ladderDelay(REOPEN_LADDER_MS, 4)).toBe(16_000)
    expect(ladderDelay(REOPEN_LADDER_MS, 40)).toBe(16_000)
    expect(ladderDelay(REOPEN_LADDER_MS, -1)).toBe(1_000)
  })
})
