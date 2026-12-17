import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { fact, limitKindWords, limitShown, tokensOf, warningWords } from "./facts"

describe("a program's facts and the limit a Tendy is served with", () => {
  test("a fact is an id, a label and a value, each required", () => {
    expect(decodeWith(fact, { id: "cost", label: "cost", value: "$0.12", gauge: null }).kind).toBe("decoded")
    expect([{ label: "context", value: "4%", gauge: null }, { id: "context", label: "context", value: "4%" }].map((one) => decodeWith(fact, one).kind)).toEqual(["refused", "refused"])
  })

  test("a fact that fills a share carries the whole percent, and what is used of what size when the program says them", () => {
    const context = (gauge: unknown) => decodeWith(fact, { id: "context", label: "context", value: "41.2k / 1M (4%)", gauge }).kind
    expect([context({ used: 41200, size: 1000000, percent: 4 }), context({ used: null, size: null, percent: 30 }), context({ used: 41200, size: 1000000 }), context({ used: 1.5, size: null, percent: 4 })]).toEqual(["decoded", "decoded", "refused", "refused"])
  })

  test("a count of tokens reads whole below a thousand, in tenths of k or M below a hundred, and whole k or M from there", () => {
    expect([tokensOf(950), tokensOf(29_097), tokensOf(150_400), tokensOf(1_000_000), tokensOf(1_540_000)]).toEqual(["950", "29.1k", "150k", "1M", "1.5M"])
  })

  test("a count that rounds to a thousand k reads in M", () => {
    expect([tokensOf(999_499), tokensOf(999_500), tokensOf(1_000_000)]).toEqual(["999k", "1M", "1M"])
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

  test("a spent limit carries the account, the kind, when it frees, the reason and what Tend did; a warning its window, share and when it resets", () => {
    const spent = { kind: "spent", account: "work", limit: "five-hour window", frees: null, reason: null, then: { kind: "moved", to: "pi on second" } }
    expect(decodeWith(limitShown, spent).kind).toBe("decoded")
    expect([{ kind: "warning", window: "seven_day", utilization: 0.82, resets: "2026-10-30T11:20:00.000Z" }, { kind: "warning", window: "seven_day", utilization: 0.82, resets: null }].map((one) => decodeWith(limitShown, one).kind)).toEqual(["decoded", "decoded"])
    expect([{ kind: "warning", window: "seven_day" }, { kind: "warning", window: "seven_day", utilization: 0.82 }].map((one) => decodeWith(limitShown, one).kind)).toEqual(["refused", "refused"])
  })
})
