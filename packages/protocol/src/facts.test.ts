import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { fact, limitKindWords, limitShown, warningWords } from "./facts"

describe("a program's facts and the limit a Tendy is served with", () => {
  test("a fact is an id, a label and a value, each required", () => {
    expect(decodeWith(fact, { id: "context", label: "context", value: "4%" }).kind).toBe("decoded")
    expect(decodeWith(fact, { label: "context", value: "4%" }).kind).toBe("refused")
  })

  test("the kind of a limit is the provider's own when it said one, else its window's, else the window's name as a limit", () => {
    expect(limitKindWords("five_hour", "You've hit your individual spend limit")).toBe("individual spend limit")
    expect(limitKindWords("five_hour", null)).toBe("five-hour window")
    expect(limitKindWords("seven_day", null)).toBe("weekly limit")
    expect(limitKindWords("budget", "Budget has been exceeded")).toBe("budget")
    expect(limitKindWords("rate_limited", null)).toBe("rate limit")
    expect(limitKindWords("model_missing", null)).toBe("model-missing limit")
  })

  test("a warning reads its window as a limit and its share used as a whole percent", () => {
    expect(warningWords("seven_day", 0.816)).toBe("seven-day limit 82% used")
    expect(warningWords("5_hour", 0.5)).toBe("5-hour limit 50% used")
  })

  test("a spent limit carries the account, the kind, when it frees, the reason and what Tend did; a warning its window and share", () => {
    const spent = { kind: "spent", account: "work", limit: "five-hour window", frees: null, reason: null, then: { kind: "moved", to: "pi on second" } }
    expect(decodeWith(limitShown, spent).kind).toBe("decoded")
    expect(decodeWith(limitShown, { kind: "warning", window: "seven_day", utilization: 0.82 }).kind).toBe("decoded")
    expect(decodeWith(limitShown, { kind: "warning", window: "seven_day" }).kind).toBe("refused")
  })
})
