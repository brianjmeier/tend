import { describe, expect, test } from "bun:test"

import { outputRateOf, providerReplyOf } from "./provider-output-rate"

const reply = (outputTokens: number, windowMs: number) => ({
  outputTokens,
  responseStartedAt: 1_700_000_000_000,
  endedAt: 1_700_000_000_000 + windowMs,
})

describe("the provider's output rate", () => {
  test("is output tokens over the window from response start to reply end", () => {
    expect(outputRateOf(reply(480, 10_000))).toBe(48)
    expect(outputRateOf(reply(50, 1_000))).toBe(50)
    expect(outputRateOf(reply(1_234, 2_500))).toBeCloseTo(493.6)
  })

  test("says nothing for a reply under 50 output tokens or under a second", () => {
    expect(outputRateOf(reply(49, 60_000))).toBeNull()
    expect(outputRateOf(reply(5_000, 999))).toBeNull()
    expect(outputRateOf(reply(0, 0))).toBeNull()
  })

  test("reads only a whole, well-ordered fact", () => {
    expect(providerReplyOf(reply(480, 10_000))).toEqual(reply(480, 10_000))
    expect(providerReplyOf({ ...reply(480, 10_000), extra: 1 })).toBeNull()
    expect(providerReplyOf({ outputTokens: 480, responseStartedAt: 10 })).toBeNull()
    expect(providerReplyOf({ outputTokens: 4.5, responseStartedAt: 0, endedAt: 1 })).toBeNull()
    expect(providerReplyOf({ outputTokens: 480, responseStartedAt: 20, endedAt: 10 })).toBeNull()
    expect(providerReplyOf({ outputTokens: "480", responseStartedAt: 0, endedAt: 10 })).toBeNull()
    expect(providerReplyOf(null)).toBeNull()
    expect(providerReplyOf([480, 0, 10])).toBeNull()
  })
})
