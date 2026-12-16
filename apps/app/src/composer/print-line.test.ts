import { describe, expect, test } from "bun:test"

import type { LimitShown } from "../../../../packages/protocol/src/index"
import { NO_PRINT_LINE, printLineOf, type LimitMark } from "./print-line"

const belowOf = (mark: LimitMark | null): string | null => (mark?.kind === "spent" ? mark.below : null)

const NOW = "2026-11-19T10:00:00.000Z"
const ZONE = "UTC"

const PI_FACTS = [
  { id: "context", label: "context", value: "41.2k / 1m (4%)", gauge: null },
  { id: "cost", label: "cost", value: "$0.12", gauge: null },
  { id: "cache", label: "cache", value: "40%", gauge: null },
  { id: "outputRate", label: "Pace", value: "48 tok/s", gauge: null },
  { id: "lsp", label: "lsp", value: "2 servers", gauge: null },
]

const spent = (then: Extract<LimitShown, { kind: "spent" }>["then"], frees: string | null, reason: string | null): LimitShown => ({ kind: "spent", account: "work", limit: "five-hour window", frees, reason, then })

describe("the facts print every one of the program's chips as given", () => {
  test("the context reading, the cost, the cache rate, the pace and an extension's status print as '<label> <value>', in the program's order, joined with ' · ' in one fact, and match on none", () => {
    expect(printLineOf([...PI_FACTS], null, NOW, ZONE, "free").facts).toEqual(["context 41.2k / 1m (4%) · cost $0.12 · cache 40% · Pace 48 tok/s · lsp 2 servers"])
  })

  test("Claude Code's two facts print as one", () => {
    expect(printLineOf([{ id: "context", label: "context", value: "12k / 200k (6%)", gauge: null }, { id: "cost", label: "cost", value: "$0.04", gauge: null }], null, NOW, ZONE, "free").facts).toEqual(["context 12k / 200k (6%) · cost $0.04"])
  })

  test("the model a program ran on is not printed here: the route press names it", () => {
    const model = { id: "model", label: "model", value: "claude-opus-9", gauge: null }
    expect([printLineOf([model, { id: "cost", label: "cost", value: "$0.04", gauge: null }], null, NOW, ZONE, "free").facts, printLineOf([model], null, NOW, ZONE, "free")]).toEqual([["cost $0.04"], NO_PRINT_LINE])
  })

  test("nothing said and no limit is an empty line", () => {
    expect(printLineOf([], null, NOW, ZONE, "free")).toEqual(NO_PRINT_LINE)
    expect(NO_PRINT_LINE).toEqual({ facts: [], mark: null })
  })
})

describe("the usage limit on the line", () => {
  test("the chip names the account, the kind and when it frees; the line below names the provider's reason and the move", () => {
    const mark = printLineOf([], spent({ kind: "moved", to: "pi acme/large" }, "2026-11-19T11:20:00.000Z", "You've hit your individual spend limit"), NOW, ZONE, "free").mark
    expect(mark).toEqual({
      kind: "spent",
      words: "work · five-hour window · free again at 11:20",
      below: "You've hit your individual spend limit · moved to pi acme/large",
      title: "work hit its five-hour window (You've hit your individual spend limit); moved to pi acme/large.",
    })
  })

  test("a limit Tend holds the Tendy on says it is held until it frees, or that no end is known, with no time, when its end is unknown", () => {
    const held = printLineOf([], spent({ kind: "held", until: { kind: "at", at: "2026-11-19T11:20:00.000Z" } }, "2026-11-19T11:20:00.000Z", null), NOW, ZONE, "free").mark
    const checking = printLineOf([], spent({ kind: "held", until: { kind: "checking" } }, null, null), NOW, ZONE, "free").mark
    expect([held?.words, belowOf(held), checking?.words, belowOf(checking)]).toEqual(["work · five-hour window · free again at 11:20", "held, free again at 11:20", "work · five-hour window", "held, no end known"])
  })

  test("while the conversation shows it waits for an agent, the limit keeps its account, kind and reason and leaves the time to that line", () => {
    const mark = printLineOf([], spent({ kind: "held", until: { kind: "at", at: "2026-11-19T11:20:00.000Z" } }, "2026-11-19T11:20:00.000Z", "You've hit your individual spend limit"), NOW, ZONE, "held").mark
    expect([mark?.words, belowOf(mark)]).toEqual(["work · five-hour window", "You've hit your individual spend limit"])
  })

  test("a reset on another day names the day, on the viewer's clock", () => {
    const later = spent({ kind: "moved", to: "codex" }, "2026-11-20T21:00:00.000Z", null)
    expect([printLineOf([], later, NOW, ZONE, "free").mark?.words, printLineOf([], later, NOW, "Asia/Tokyo", "free").mark?.words, printLineOf([], spent({ kind: "moved", to: "codex" }, "2026-11-19T21:00:00.000Z", null), NOW, "Asia/Tokyo", "free").mark?.words]).toEqual([
      "work · five-hour window · free again Nov 20 at 21:00",
      "work · five-hour window · free again Nov 21 at 06:00",
      "work · five-hour window · free again Nov 20 at 06:00",
    ])
  })

  test("a warning reads its window and its share used, quietly, with no line below", () => {
    expect(printLineOf([...PI_FACTS], { kind: "warning", window: "seven_day", utilization: 0.82, resets: null }, NOW, ZONE, "free").mark).toEqual({ kind: "warning", words: "seven-day limit 82% used" })
  })
})
