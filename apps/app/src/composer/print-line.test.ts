import { describe, expect, test } from "bun:test"

import type { Fact, LimitShown } from "../../../../packages/protocol/src/index"
import { CONTEXT_NEAR, NO_PRINT_LINE, printLineOf, USAGE_NEAR, type Teller } from "./print-line"

const NOW = Date.parse("2026-11-19T10:00:00.000Z")
const CLOCK = { timeZone: "UTC", locale: "en-GB" }
const MOSS: Teller = { name: "Moss", program: "Claude Code", account: "team-seat", fallbacks: true }

const context = (percent: number, used: number | null, size: number | null): Fact => ({ id: "context", label: "context", value: `${percent}%`, gauge: { used, size, percent } })

const PI_FACTS: readonly Fact[] = [
  context(4, 41_200, 1_000_000),
  { id: "cost", label: "cost", value: "$0.12", gauge: null },
  { id: "cache", label: "cache", value: "40%", gauge: null },
  { id: "outputRate", label: "Pace", value: "48 tok/s", gauge: null },
  { id: "lsp", label: "lsp", value: "2 servers", gauge: null },
]

const warning = (utilization: number): LimitShown => ({ kind: "warning", window: "seven_day", utilization, resets: "2026-11-22T09:00:00.000Z" })

const spent = (then: Extract<LimitShown, { kind: "spent" }>["then"]): LimitShown => ({ kind: "spent", account: "team-seat", limit: "five_hour", frees: "2026-11-19T16:30:00.000Z", reason: null, then })

const ringsOf = (facts: readonly Fact[], limit: LimitShown | null) => printLineOf(facts, limit, MOSS, NOW, CLOCK).rings

describe("the print line under the box", () => {
  test("cost and pace print as their values, other chips as '<label> <value>', in the program's order; the context becomes a ring", () => {
    expect(printLineOf(PI_FACTS, null, MOSS, NOW, CLOCK).facts).toEqual(["$0.12", "cache 40%", "48 tok/s", "lsp 2 servers"])
  })

  test("a context the program gives no numbers for stays a fact", () => {
    expect(printLineOf([{ id: "context", label: "context", value: "busy", gauge: null }], null, MOSS, NOW, CLOCK)).toEqual({ facts: ["context busy"], rings: [] })
  })

  test("the model a program ran on is not printed here: the route press names it", () => {
    const model = { id: "model", label: "model", value: "claude-opus-9", gauge: null }
    expect([printLineOf([model, { id: "cost", label: "cost", value: "$0.04", gauge: null }], null, MOSS, NOW, CLOCK).facts, printLineOf([model], null, MOSS, NOW, CLOCK)]).toEqual([["$0.04"], NO_PRINT_LINE])
  })

  test("nothing said and no limit is an empty line", () => {
    expect(printLineOf([], null, MOSS, NOW, CLOCK)).toEqual(NO_PRINT_LINE)
  })
})

describe("the context ring", () => {
  test("below the threshold it is calm and says how much the Tendy keeps in mind, with the tokens below", () => {
    expect(ringsOf([context(4, 8_100, 200_000)], null)).toEqual([{ kind: "context", share: 0.04, tone: "calm", says: "Moss has used 4% of what it can keep in mind.", detail: "8.1k of 200k tokens" }])
  })

  test(`from ${CONTEXT_NEAR * 100}% it turns amber and says the oldest parts will go`, () => {
    expect(ringsOf([context(89, 178_000, 200_000)], null)[0]?.tone).toBe("calm")
    expect(ringsOf([context(93, 186_000, 200_000)], null)).toEqual([{ kind: "context", share: 0.93, tone: "near", says: "Moss's memory of this conversation is nearly full. Soon it will let go of the oldest parts.", detail: "186k of 200k tokens" }])
  })

  test("a percent with no token counts says the percent below", () => {
    expect(ringsOf([context(12, null, null)], null)[0]?.detail).toBe("12% of its context")
  })
})

describe("the usage ring", () => {
  test("there is none when the program reports no usage", () => {
    expect(ringsOf(PI_FACTS, null).map((ring) => ring.kind)).toEqual(["context"])
  })

  test(`below ${USAGE_NEAR * 100}% it is calm; from it amber, saying it is getting low and when it refills on the viewer's clock`, () => {
    expect(ringsOf([], warning(0.41))).toEqual([{ kind: "usage", share: 0.41, tone: "calm", says: "Claude Code's weekly allowance is 41% used. It refills at 22 Nov 9:00.", detail: "team-seat" }])
    expect(ringsOf([], warning(0.8))[0]?.tone).toBe("near")
    expect(ringsOf([], warning(0.82))[0]?.says).toBe("Claude Code's weekly allowance is 82% used, so it's getting low. It refills at 22 Nov 9:00.")
  })

  test("spent with a fallback to move to is not red", () => {
    expect(ringsOf([], spent({ kind: "moved", to: "Pi" }))).toEqual([{ kind: "usage", share: 1, tone: "near", says: "Claude Code's five-hour allowance is used up, so this conversation moved to Pi.", detail: "team-seat" }])
  })

  test("spent with no fallback left is red and says when it comes back", () => {
    expect(ringsOf([], spent({ kind: "held", until: { kind: "at", at: "2026-11-19T16:30:00.000Z" } }))).toEqual([
      { kind: "usage", share: 1, tone: "out", says: "Every allowance is used up, so nothing can run. Claude Code's comes back at 16:30.", detail: "team-seat, and every fallback after it" },
    ])
    expect(printLineOf([], spent({ kind: "held", until: { kind: "checking" } }), { ...MOSS, fallbacks: false }, NOW, CLOCK).rings[0]?.detail).toBe("team-seat")
  })
})
