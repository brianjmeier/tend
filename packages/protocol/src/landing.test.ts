import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { ModelId, ProgramName } from "./ids"
import { landing, landingWords, modelChoiceWords, PROGRAMS_OWN_CHOICE, untilWords, USAGE_LIMIT_DETAIL, usageLimitNote, usageLimitWords, type Landing } from "./landing"

const choice = (program: string, model: string | null) => ({ program: ProgramName.spelled(program), model: model === null ? null : ModelId.spelled(model) })
const NOW = "2026-10-28T13:00:00Z"
const LA = "America/Los_Angeles"

describe("where a model choice landed", () => {
  test("Landing.until tells an at-time from \"checking until it answers\" and \"until you sign in\"; an at-time renders on the person's clock", () => {
    expect(untilWords({ kind: "checking" }, NOW, LA)).toBe("checking until it answers")
    expect(untilWords({ kind: "signIn" }, NOW, LA)).toBe("until you sign in")
    expect(untilWords({ kind: "at", at: "2026-10-28T14:10:00Z" }, NOW, "UTC")).toBe("free again at 14:10")
    expect(untilWords({ kind: "at", at: "2026-10-28T14:10:00Z" }, NOW, LA)).toBe("free again at 07:10")
    expect(untilWords({ kind: "at", at: "2026-10-29T14:10:00Z" }, NOW, "Asia/Tokyo")).toBe("free again Oct 29 at 23:10")
    expect(untilWords({ kind: "at", at: "2026-10-29T06:30:00Z" }, NOW, LA)).toBe("free again at 23:30")
    expect(untilWords({ kind: "at", at: "2026-10-29T08:30:00Z" }, NOW, LA)).toBe("free again Oct 29 at 01:30")
    expect([{ kind: "checking" }, { kind: "signIn" }, { kind: "at", at: "2026-10-28T14:10:00Z" }].map((until) => decodeWith(landing, { requested: choice("pi", "kimi-k3"), landed: choice("pi", "kimi-k3"), reason: "asAsked", until }).kind)).toEqual([
      "decoded",
      "decoded",
      "decoded",
    ])
    expect(decodeWith(landing, { requested: choice("pi", "kimi-k3"), landed: choice("pi", "kimi-k3"), reason: "asAsked", until: { kind: "at", at: "half past two" } }).kind).toBe("refused")
  })

  test("one wording names where it landed, what it asked for and why", () => {
    const moved: Landing = { requested: choice("claude-code", "opus"), landed: choice("pi", "deepseek-v4.1-flash"), reason: "budgetSpent", until: { kind: "at", at: "2026-10-28T14:10:00Z" } }
    expect(landingWords(moved, NOW, "UTC")).toBe("on pi deepseek-v4.1-flash because claude-code opus has spent its usage limit, free again at 14:10")
    expect(landingWords({ ...moved, reason: "asAsked", landed: moved.requested }, NOW, "UTC")).toBe("on claude-code opus")
  })

  test("a choice that names no model is the program's own choice, in its words and in the record; no model name stands in for it", () => {
    const own = choice("pi", null)
    expect([PROGRAMS_OWN_CHOICE, modelChoiceWords(own, "Pi", [])]).toEqual(["the program's own choice", "Pi (the program's own choice)"])
    const moved: Landing = { requested: choice("claude-code", null), landed: own, reason: "rateLimited", until: { kind: "checking" } }
    expect(landingWords(moved, NOW, "UTC")).toBe("on pi (the program's own choice) because claude-code (the program's own choice) is rate limited, checking until it answers")
    expect(decodeWith(landing, moved)).toEqual({ kind: "decoded", value: moved })
    expect(decodeWith(landing, { ...moved, landed: { program: "pi" } }).kind).toBe("refused")
  })
})

describe("a usage limit's note", () => {
  test("A usage limit's note names the account, the provider's reason and what Tend did, on the person's clock", () => {
    expect(USAGE_LIMIT_DETAIL).toBe("usageLimit")
    const held = decodeWith(usageLimitNote, { account: "work", limit: "five-hour usage limit", reason: "You've hit your limit", then: { kind: "held", until: { kind: "at", at: "2026-10-28T14:10:00Z" } } })
    if (held.kind === "refused") throw new Error(held.why)
    expect(usageLimitWords(held.value, NOW, LA)).toBe("work hit its five-hour usage limit (You've hit your limit); held, free again at 07:10.")
    expect(usageLimitWords({ account: "work", limit: "spend limit", reason: null, then: { kind: "moved", to: "pi on second" } }, NOW, LA)).toBe("work hit its spend limit; moved to pi on second.")
  })
})
